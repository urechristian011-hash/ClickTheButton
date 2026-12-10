import { isUuid } from "@/lib/leaderboard";
import { HttpError } from "@/lib/http-error";
import { court } from "@/lib/court/instance";
import { playerRoute } from "@/lib/games/http";
import { isAdminEmoji } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/court/rest — {caseId}: you have nothing more to say. When both sides rest, the judge rules. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player, body }) => {
    if (!isUuid(body.caseId)) throw new HttpError("Pick a case.", 400);
    return court.rest(player.id, body.caseId);
  });
}
