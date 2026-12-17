import { casino } from "@/lib/casino/instance";
import { casinoRoute } from "@/lib/casino/http";
import { puzzle } from "@/lib/puzzle/instance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/casino/room — heartbeat + current view of your table. */
export async function POST(request: Request) {
  return casinoRoute(request, async ({ player }) => {
    const res = (await casino.poll(player.id, undefined)) as Record<string, any> | null;
    if (!res) return { room: null };
    const round = res.view?.zeroRound;
    if (res.view && "zeroRound" in res.view) delete res.view.zeroRound;
    if (typeof round === "number") {
      const hint = await puzzle.rouletteRound(player.id, round).catch(() => null);
      if (hint) res.view.note = hint;
    }
    return res;
  });
}
