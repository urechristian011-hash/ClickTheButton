import { HttpError } from "@/lib/http-error";
import { playtest } from "@/lib/playtest/instance";
import { duel } from "@/lib/duel/instance";
import { playerRoute } from "@/lib/games/http";
import { isUuid } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/duel/cup/register — {leave?:true} signs up for (or pulls out of) the cup before it starts. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player, body }) => {
    if (!(await playtest.hasAccess(player))) throw new HttpError("The games are for approved play testers.", 403);
    return body.leave === true ? duel.unregister(player.id) : duel.register(player.id);
  });
}
