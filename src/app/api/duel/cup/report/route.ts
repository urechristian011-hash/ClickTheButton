import { HttpError } from "@/lib/http-error";
import { playtest } from "@/lib/playtest/instance";
import { duel } from "@/lib/duel/instance";
import { playerRoute } from "@/lib/games/http";
import { isUuid } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/duel/cup/report — {matchId, winnerId}: a player says who won. Matching reports settle it. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player, body }) => {
    if (!(await playtest.hasAccess(player))) throw new HttpError("The games are for approved play testers.", 403);
    const matchId = Number(body.matchId);
    if (!Number.isInteger(matchId) || matchId < 1 || !isUuid(body.winnerId)) throw new HttpError("Bad match report.", 400);
    return duel.report(player.id, matchId, body.winnerId);
  });
}
