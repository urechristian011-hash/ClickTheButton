import { playerRoute } from "@/lib/games/http";
import { transfers } from "@/lib/transfers/instance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/transfers/history — your recent gifts and what's left of today's sending limit. */
export async function POST(request: Request) {
  return playerRoute(request, ({ player }) => transfers.history(player.id));
}
