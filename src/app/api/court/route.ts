import { HttpError } from "@/lib/http-error";
import { court } from "@/lib/court/instance";
import { playerRoute } from "@/lib/games/http";
import { isAdminEmoji } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/court — your cases, the public docket, and (admins) the grievances awaiting approval. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player }) => court.view(player.id, isAdminEmoji(player.emoji)));
}
