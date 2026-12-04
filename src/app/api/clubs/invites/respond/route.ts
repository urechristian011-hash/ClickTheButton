import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { clubInvites, clubMembers, clubs } from "@/db/schema";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { verifyPlayer } from "@/lib/player";
import { isUuid } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/clubs/invites/respond — accept or decline a pending invite.
 * Accepting requires you not currently be in another club (same rule as
 * joining a public club directly).
 */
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
    inviteId?: unknown;
    accept?: unknown;
  };
  if (!isUuid(payload.playerId) || !isUuid(payload.secret)) {
    return Response.json({ error: "Unknown player." }, { status: 401 });
  }
  if (!isUuid(payload.inviteId)) {
    return Response.json({ error: "Unknown invite." }, { status: 400 });
  }
  const accept = payload.accept === true;

  try {
    const verified = await verifyPlayer(payload.playerId, payload.secret);
    if (!verified.ok) {
      return Response.json({ error: verified.error }, { status: verified.status });
    }

    const result = await withDbRetry(() =>
      db.transaction(async (tx) => {
        const invite = await tx
          .select({ id: clubInvites.id, clubId: clubInvites.clubId })
          .from(clubInvites)
          .where(
            and(
              eq(clubInvites.id, payload.inviteId as string),
              eq(clubInvites.playerId, verified.player.id),
            ),
          )
          .limit(1);

        const found = invite[0];
        if (!found) {
          return { status: 404 as const, error: "That invite no longer exists." };
        }

        if (!accept) {
          await tx.delete(clubInvites).where(eq(clubInvites.id, found.id));
          return { status: 200 as const };
        }

        const existingMembership = await tx
          .select({ clubId: clubMembers.clubId })
          .from(clubMembers)
          .where(eq(clubMembers.playerId, verified.player.id))
          .limit(1);
        if (existingMembership.length > 0) {
          return {
            status: 409 as const,
            error: "Leave your current club before joining another.",
          };
        }

        const club = await tx
          .select({ id: clubs.id })
          .from(clubs)
          .where(eq(clubs.id, found.clubId))
          .limit(1);
        if (!club[0]) {
          await tx.delete(clubInvites).where(eq(clubInvites.id, found.id));
          return { status: 404 as const, error: "That club no longer exists." };
        }

        await tx
          .insert(clubMembers)
          .values({ clubId: found.clubId, playerId: verified.player.id })
          .onConflictDoNothing({ target: clubMembers.playerId });
        await tx.delete(clubInvites).where(eq(clubInvites.id, found.id));
        return { status: 200 as const };
      }),
    );

    if (result.status !== 200) {
      return Response.json({ error: result.error }, { status: result.status });
    }
    return Response.json({ ok: true });
  } catch (error) {
    console.error("club invite response failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
