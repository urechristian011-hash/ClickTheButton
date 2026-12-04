import { wall } from "@/lib/wall/instance";
import { wallRoute } from "@/lib/wall/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/wall/paint — buy, take over or recolour a batch of squares. */
export async function POST(request: Request) {
  return wallRoute(request, ({ player, body }) => wall.paint(player.id, body.cells, body.color));
}
