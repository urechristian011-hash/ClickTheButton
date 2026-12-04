import { casino } from "@/lib/casino/instance";
import { casinoRoute } from "@/lib/casino/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/casino/lobby — the table list plus where you are sitting. */
export async function POST(request: Request) {
  return casinoRoute(request, ({ player }) => casino.lobby(player.id));
}
