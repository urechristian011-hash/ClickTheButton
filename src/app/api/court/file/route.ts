import { HttpError } from "@/lib/http-error";
import { court } from "@/lib/court/instance";
import { playerRoute } from "@/lib/games/http";
import { isAdminEmoji } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/court/file — {against, title, grievance}. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player, body }) => court.file(player.id, body));
}
