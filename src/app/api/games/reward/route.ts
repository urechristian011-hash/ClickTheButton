import { HttpError } from "@/lib/http-error";
import { playtest } from "@/lib/playtest/instance";
import { gameRewards } from "@/lib/games/instance";
import { playerRoute } from "@/lib/games/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/games/reward — a game reports a win or kill; the server decides whether and how much to pay. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player, body }) => {
    if (!(await playtest.hasAccess(player))) throw new HttpError("The games are for approved play testers.", 403);
    return gameRewards.claim(player.id, body.game, body.event);
  });
}
