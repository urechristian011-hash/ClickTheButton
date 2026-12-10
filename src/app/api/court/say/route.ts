import { isUuid } from "@/lib/leaderboard";
import { HttpError } from "@/lib/http-error";
import { court } from "@/lib/court/instance";
import { playerRoute } from "@/lib/games/http";
import { isAdminEmoji } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/court/say — {caseId, text}: argue your side; the judge answers. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player, body }) => {
    if (!isUuid(body.caseId)) throw new HttpError("Pick a case.", 400);
    return court.say(player.id, body.caseId, body.text);
  });
}
