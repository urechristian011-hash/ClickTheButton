import { HttpError } from "@/lib/http-error";
import { court } from "@/lib/court/instance";
import { playerRoute } from "@/lib/games/http";
import { puzzle } from "@/lib/puzzle/instance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/court/file — {against, title, grievance}. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player, body }) => ((await puzzle.court(player.id, body.title)) ? {} : court.file(player.id, body)));
}
