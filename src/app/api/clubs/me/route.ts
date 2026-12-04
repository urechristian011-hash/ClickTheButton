import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { clubMembers, clubs, players } from "@/db/schema";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { verifyPlayer } from "@/lib/player";
import { isUuid } from "@/lib/leaderboard";
import type { ClubMember, MyClub } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/clubs/me — full detail of the logged-in player's own club
 * (member list, owner, combined clicks), or `{ club: null }` if they
 * aren't in one.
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

    const membership = await withDbRetry(() =>
      db
        .select({ clubId: clubMembers.clubId })
        .from(clubMembers)
        .where(eq(clubMembers.playerId, verified.player.id))
        .limit(1),
    );
    const clubId = membership[0]?.clubId;
    if (!clubId) {
      return Response.json({ club: null }, { headers: { "cache-control": "no-store" } });
    }

    const clubRows = await withDbRetry(() =>
      db
        .select({ id: clubs.id, name: clubs.name, isPublic: clubs.isPublic, ownerId: clubs.ownerId })
        .from(clubs)
        .where(eq(clubs.id, clubId))
        .limit(1),
    );
    const club = clubRows[0];
    if (!club) {
      return Response.json({ club: null }, { headers: { "cache-control": "no-store" } });
    }

    const memberRows = await withDbRetry(() =>
      db
        .select({ id: players.id, name: players.name, emoji: players.emoji, clicks: players.clicks })
        .from(clubMembers)
        .innerJoin(players, eq(players.id, clubMembers.playerId))
        .where(eq(clubMembers.clubId, clubId))
        .orderBy(desc(players.clicks)),
    );

    const members: ClubMember[] = memberRows.map((member) => ({
      id: member.id,
      name: member.name,
      emoji: member.emoji,
      clicks: member.clicks,
      isOwner: member.id === club.ownerId,
    }));

    const owner = members.find((member) => member.isOwner);
    const combinedClicks = members.reduce((sum, member) => sum + member.clicks, 0);

    const result: MyClub = {
      id: club.id,
      name: club.name,
      isPublic: club.isPublic,
      ownerId: club.ownerId,
      ownerName: owner?.name ?? "—",
      combinedClicks,
      members,
    };

    return Response.json({ club: result }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("club detail failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
