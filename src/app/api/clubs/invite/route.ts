import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { clubInvites, clubMembers, players } from "@/db/schema";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { verifyPlayer } from "@/lib/player";
import { isUuid } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/clubs/invite — any current member of a club can invite another
 * player by username. Duplicate invites (same club + player) are rejected
 * rather than piling up.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const payload = (body ?? {}) as { playerId?: unknown; secret?: unknown; username?: unknown };
  if (!isUuid(payload.playerId) || !isUuid(payload.secret)) {
    return Response.json({ error: "Unknown player." }, { status: 401 });
  }

  const username = typeof payload.username === "string" ? payload.username.trim() : "";
  if (!username) {
    return Response.json({ error: "Enter a username to invite." }, { status: 400 });
  }

  try {
    const verified = await verifyPlayer(payload.playerId, payload.secret);
    if (!verified.ok) {
      return Response.json({ error: verified.error }, { status: verified.status });
    }

    const membership = await withDbRetry(() =>
      db
        .select({ clubId: clubMembers.clubId })
        .from(clubMembers)
        .where(eq(clubMembers.playerId, verified.player.id))
        .limit(1),
    );
    const clubId = membership[0]?.clubId;
    if (!clubId) {
      return Response.json({ error: "Join or create a club first." }, { status: 400 });
    }

    if (username.toLowerCase() === verified.player.name.toLowerCase()) {
      return Response.json({ error: "You can't invite yourself." }, { status: 400 });
    }

    const target = await withDbRetry(() =>
      db
        .select({ id: players.id })
        .from(players)
        .where(eq(players.nameKey, username.toLowerCase()))
        .limit(1),
    );
    const targetId = target[0]?.id;
    if (!targetId) {
      return Response.json({ error: "No player with that username." }, { status: 404 });
    }

    const alreadyMember = await withDbRetry(() =>
      db
        .select({ clubId: clubMembers.clubId })
        .from(clubMembers)
        .where(eq(clubMembers.playerId, targetId))
        .limit(1),
    );
    if (alreadyMember[0]?.clubId === clubId) {
      return Response.json({ error: `${username} is already in this club.` }, { status: 409 });
    }

    const existingInvite = await withDbRetry(() =>
      db
        .select({ id: clubInvites.id })
        .from(clubInvites)
        .where(and(eq(clubInvites.clubId, clubId), eq(clubInvites.playerId, targetId)))
        .limit(1),
    );
    if (existingInvite[0]) {
      return Response.json({ error: `${username} already has a pending invite.` }, { status: 409 });
    }

    await withDbRetry(() =>
      db.insert(clubInvites).values({
        clubId,
        playerId: targetId,
        invitedBy: verified.player.name,
      }),
    );

    return Response.json({ ok: true });
  } catch (error) {
    console.error("club invite failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
