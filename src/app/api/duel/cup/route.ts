import { HttpError } from "@/lib/http-error";
import { playtest } from "@/lib/playtest/instance";
import { duel } from "@/lib/duel/instance";
import { playerRoute } from "@/lib/games/http";
import { isUuid } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/duel/cup — the World Cup: field, seeds, bracket, and your own match. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player }) => {
    if (!(await playtest.hasAccess(player))) throw new HttpError("The games are for approved play testers.", 403);
    return duel.cup(player.id);
  });
}
