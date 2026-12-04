import { casino } from "@/lib/casino/instance";
import { casinoRoute } from "@/lib/casino/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/casino/act — make a move at your table. */
export async function POST(request: Request) {
  return casinoRoute(request, async ({ player, body }) => {
    const action = body.action && typeof body.action === "object" ? body.action : {};
    return (await casino.act(player.id, action)) ?? { room: null };
  });
}
