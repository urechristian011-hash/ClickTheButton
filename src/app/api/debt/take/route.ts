import { playerRoute } from "@/lib/games/http";
import { DebtError } from "@/lib/debt/service";
import { debt } from "@/lib/debt/instance";
import { HttpError } from "@/lib/http-error";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/debt/take — take 100 clicks now and go in the hat for the next draw. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player, body }) => {
    try {
      return await debt.take(player.id, body.quantity);
    } catch (error) {
      if (error instanceof DebtError) throw new HttpError(error.message, error.status);
      throw error;
    }
  });
}
