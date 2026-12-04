import { playerRoute } from "@/lib/games/http";
import { transfers } from "@/lib/transfers/instance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/transfers/send — give clicks to another player. */
export async function POST(request: Request) {
  return playerRoute(request, ({ player, body }) => transfers.send(player.id, body));
}
