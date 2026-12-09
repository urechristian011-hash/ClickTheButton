import { HttpError } from "@/lib/http-error";
import { playtest } from "@/lib/playtest/instance";
import { duel } from "@/lib/duel/instance";
import { playerRoute } from "@/lib/games/http";
import { isUuid } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/duel/score — Dusk Duel reports a won match vs the bot; returns the recomputed score and the board. Also the board itself with {board:true}. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player, body }) => {
    if (!(await playtest.hasAccess(player))) throw new HttpError("The games are for approved play testers.", 403);
    if (body.board === true) return duel.board(player.id);
    const res = await duel.submitScore(player.id, body);
    return { ...res, board: await duel.board(player.id) };
  });
}
