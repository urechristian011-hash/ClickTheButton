import { playerRoute } from "@/lib/games/http";
import { DebtError } from "@/lib/debt/service";
import { debt } from "@/lib/debt/instance";
import { HttpError } from "@/lib/http-error";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/debt/chore — a finished chore pays a little of your click debt off. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player, body }) => {
    void body;
    try {
      return await debt.chore(player.id, body.chore);
    } catch (error) {
      if (error instanceof DebtError) throw new HttpError(error.message, error.status);
      throw error;
    }
  });
}
