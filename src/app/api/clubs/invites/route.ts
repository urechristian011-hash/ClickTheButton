import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { clubInvites, clubs } from "@/db/schema";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { verifyPlayer } from "@/lib/player";
import { isUuid } from "@/lib/leaderboard";
import type { ClubInvite } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/clubs/invites — list pending club invites addressed to you. */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const payload = (body ?? {}) as { playerId?: unknown; secret?: unknown };
  if (!isUuid(payload.playerId) || !isUuid(payload.secret)) {
    return Response.json({ error: "Unknown player." }, { status: 401 });
  }

  try {
    const verified = await verifyPlayer(payload.playerId, payload.secret);
    if (!verified.ok) {
      return Response.json({ error: verified.error }, { status: verified.status });
    }

    const rows = await withDbRetry(() =>
      db
        .select({
          id: clubInvites.id,
          clubId: clubInvites.clubId,
          clubName: clubs.name,
          invitedBy: clubInvites.invitedBy,
          createdAt: clubInvites.createdAt,
        })
        .from(clubInvites)
        .innerJoin(clubs, eq(clubs.id, clubInvites.clubId))
        .where(eq(clubInvites.playerId, verified.player.id))
        .orderBy(asc(clubInvites.createdAt))
        .limit(25),
    );

    const invites: ClubInvite[] = rows.map((row) => ({
      id: row.id,
      clubId: row.clubId,
      clubName: row.clubName,
      invitedBy: row.invitedBy,
      createdAt: row.createdAt.getTime(),
    }));

    return Response.json({ invites }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("club invites fetch failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
