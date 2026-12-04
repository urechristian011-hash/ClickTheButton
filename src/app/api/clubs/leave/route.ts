import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { clubMembers, clubs } from "@/db/schema";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { verifyPlayer } from "@/lib/player";
import { isUuid } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/clubs/leave — leave your current club. If you were the owner,
 * ownership passes to whoever joined earliest among the remaining members;
 * if you were the last member, the club (and its pending invites, via the
 * FK's on-delete cascade) is deleted.
 */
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

    await withDbRetry(() =>
      db.transaction(async (tx) => {
        const membership = await tx
          .select({ clubId: clubMembers.clubId })
          .from(clubMembers)
          .where(eq(clubMembers.playerId, verified.player.id))
          .limit(1);
        const clubId = membership[0]?.clubId;
        if (!clubId) return; // not in a club — nothing to do

        await tx.delete(clubMembers).where(eq(clubMembers.playerId, verified.player.id));

        const club = await tx
          .select({ ownerId: clubs.ownerId })
          .from(clubs)
          .where(eq(clubs.id, clubId))
          .limit(1);
        if (club[0]?.ownerId !== verified.player.id) return; // wasn't the owner

        const remaining = await tx
          .select({ playerId: clubMembers.playerId })
          .from(clubMembers)
          .where(eq(clubMembers.clubId, clubId))
          .orderBy(asc(clubMembers.joinedAt))
          .limit(1);

        if (remaining[0]) {
          await tx
            .update(clubs)
            .set({ ownerId: remaining[0].playerId })
            .where(eq(clubs.id, clubId));
        } else {
          await tx.delete(clubs).where(eq(clubs.id, clubId));
        }
      }),
    );

    return Response.json({ ok: true });
  } catch (error) {
    console.error("club leave failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
