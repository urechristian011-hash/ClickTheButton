import { wall } from "@/lib/wall/instance";
import { wallRoute } from "@/lib/wall/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/wall — the canvas (whole, or just what changed since `since`). */
export async function POST(request: Request) {
  return wallRoute(request, async ({ player, body }) => ({ wall: await wall.view(player.id, body.since) }));
}
