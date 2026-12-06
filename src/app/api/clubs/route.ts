import { sql } from "drizzle-orm";
import { isClean } from "@/lib/moderation/filter";
import { db } from "@/db";
import { clubMembers, clubs } from "@/db/schema";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { cleanClubName, verifyPlayer } from "@/lib/player";
import { isUuid } from "@/lib/leaderboard";
import { getClubLeaderboard } from "@/lib/clubs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/clubs — the club leaderboard: every club (public and private),
 * ranked by combined clicks across its current members. Pass ?playerId= to
 * also get that player's own club (`yourClub`) even when it's outside the
 * top of the board, mirroring how /api/leaderboard's `you` field works.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const playerId = searchParams.get("playerId");

  try {
    const { clubs: clubsOut, yourClub } = await getClubLeaderboard(playerId);
    return Response.json(
      { clubs: clubsOut, yourClub, updatedAt: Date.now() },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("club leaderboard failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}

/** POST /api/clubs — create a new club. The creator becomes its owner and first member. */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const payload = (body ?? {}) as {
    playerId?: unknown;
    secret?: unknown;
    name?: unknown;
    isPublic?: unknown;
  };

  if (!isUuid(payload.playerId) || !isUuid(payload.secret)) {
    return Response.json({ error: "Unknown player." }, { status: 401 });
  }

  const name = cleanClubName(payload.name);
  if (!name) {
    return Response.json({ error: "Pick a club name first." }, { status: 400 });
  }
  if (!isClean(name)) {
    return Response.json({ error: "That club name isn't allowed here. Please pick a different one." }, { status: 400 });
  }
  const isPublic = payload.isPublic !== false;

  try {
    const verified = await verifyPlayer(payload.playerId, payload.secret);
    if (!verified.ok) {
      return Response.json({ error: verified.error }, { status: verified.status });
    }

    const existingMembership = await withDbRetry(() =>
      db
        .select({ clubId: clubMembers.clubId })
        .from(clubMembers)
        .where(sql`${clubMembers.playerId} = ${verified.player.id}`)
        .limit(1),
    );
    if (existingMembership.length > 0) {
      return Response.json(
        { error: "Leave your current club before creating a new one." },
        { status: 409 },
      );
    }

    const nameKey = name.toLowerCase();

    const created = await withDbRetry(() =>
      db.transaction(async (tx) => {
        const inserted = await tx
          .insert(clubs)
          .values({ name, nameKey, ownerId: verified.player.id, isPublic })
          .onConflictDoNothing({ target: clubs.nameKey })
          .returning({ id: clubs.id, name: clubs.name, isPublic: clubs.isPublic });

        const club = inserted[0];
        if (!club) return null;

        await tx.insert(clubMembers).values({ clubId: club.id, playerId: verified.player.id });
        return club;
      }),
    );

    if (!created) {
      return Response.json({ error: `"${name}" is taken. Try another name.` }, { status: 409 });
    }

    return Response.json({ id: created.id, name: created.name, isPublic: created.isPublic });
  } catch (error) {
    console.error("club creation failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
