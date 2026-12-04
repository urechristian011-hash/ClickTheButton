import { playerRoute } from "@/lib/games/http";
import { LotteryError } from "@/lib/lottery/service";
import { lottery } from "@/lib/lottery/instance";
import { HttpError } from "@/lib/http-error";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/lottery/buy — spend 100 clicks per ticket on the next weekly draw. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player, body }) => {
    try {
      return await lottery.buy(player.id, body.quantity);
    } catch (error) {
      if (error instanceof LotteryError) throw new HttpError(error.message, error.status);
      throw error;
    }
  });
}
