import { playerRoute } from "@/lib/games/http";
import { playtest } from "@/lib/playtest/instance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/playtest/apply — submit (or resubmit) the application. An admin has to approve it. */
export async function POST(request: Request) {
  return playerRoute(request, ({ player, body }) => playtest.apply(player.id, body.answers));
}
