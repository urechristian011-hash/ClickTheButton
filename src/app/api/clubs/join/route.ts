import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { clubInvites, clubMembers, clubs } from "@/db/schema";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { verifyPlayer } from "@/lib/player";
import { isUuid } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/clubs/join — join a club by id. Public clubs can be joined
 * directly; a private club requires a pending invite for this player,
 * which is consumed (deleted) on a successful join.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const payload = (body ?? {}) as { playerId?: unknown; secret?: unknown; clubId?: unknown };

  if (!isUuid(payload.playerId) || !isUuid(payload.secret)) {
    return Response.json({ error: "Unknown player." }, { status: 401 });
  }
  if (!isUuid(payload.clubId)) {
    return Response.json({ error: "Pick a club to join." }, { status: 400 });
  }

  try {
    const verified = await verifyPlayer(payload.playerId, payload.secret);
    if (!verified.ok) {
      return Response.json({ error: verified.error }, { status: verified.status });
    }

    const existingMembership = await withDbRetry(() =>
      db
        .select({ clubId: clubMembers.clubId })
        .from(clubMembers)
        .where(eq(clubMembers.playerId, verified.player.id))
        .limit(1),
    );
    if (existingMembership.length > 0) {
      return Response.json(
        { error: "Leave your current club before joining another." },
        { status: 409 },
      );
    }

    const clubRows = await withDbRetry(() =>
      db
        .select({ id: clubs.id, name: clubs.name, isPublic: clubs.isPublic })
        .from(clubs)
        .where(eq(clubs.id, payload.clubId as string))
        .limit(1),
    );
    const club = clubRows[0];
    if (!club) {
      return Response.json({ error: "That club no longer exists." }, { status: 404 });
    }

    const joined = await withDbRetry(() =>
      db.transaction(async (tx) => {
        if (!club.isPublic) {
          const invite = await tx
            .select({ id: clubInvites.id })
            .from(clubInvites)
            .where(
              and(eq(clubInvites.clubId, club.id), eq(clubInvites.playerId, verified.player.id)),
            )
            .limit(1);
          if (!invite[0]) return false;
          await tx.delete(clubInvites).where(eq(clubInvites.id, invite[0].id));
        }

        await tx
          .insert(clubMembers)
          .values({ clubId: club.id, playerId: verified.player.id })
          .onConflictDoNothing({ target: clubMembers.playerId });
        return true;
      }),
    );

    if (!joined) {
      return Response.json({ error: "This club is invite-only." }, { status: 403 });
    }

    return Response.json({ id: club.id, name: club.name, isPublic: club.isPublic });
  } catch (error) {
    console.error("club join failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
