import { casino } from "@/lib/casino/instance";
import { casinoRoute } from "@/lib/casino/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/casino/leave — stand up and cash out. */
export async function POST(request: Request) {
  return casinoRoute(request, ({ player }) => casino.leave(player.id));
}
