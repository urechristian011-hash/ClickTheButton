import { casino } from "@/lib/casino/instance";
import { isGameId } from "@/lib/casino/registry";
import { CasinoError } from "@/lib/casino/service";
import { casinoRoute } from "@/lib/casino/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/casino/join — sit down at a table (or a specific room). */
export async function POST(request: Request) {
  return casinoRoute(request, ({ player, body }) => {
    const game = body.game;
    if (!isGameId(game)) throw new CasinoError("Unknown game.");
    const buyIn = typeof body.buyIn === "number" ? body.buyIn : undefined;
    const roomId = typeof body.roomId === "string" ? body.roomId : undefined;
    return casino.join({ id: player.id, name: player.name, emoji: player.emoji }, game, { buyIn, roomId });
  });
}
