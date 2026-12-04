import { casino } from "@/lib/casino/instance";
import { casinoRoute } from "@/lib/casino/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/casino/room — heartbeat + current view of your table. */
export async function POST(request: Request) {
  return casinoRoute(request, async ({ player }) => (await casino.poll(player.id, undefined)) ?? { room: null });
}
