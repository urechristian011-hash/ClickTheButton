import { playerRoute } from "@/lib/games/http";
import { playtest } from "@/lib/playtest/instance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/playtest/status — where your play-test application stands, and whether the games are open to you. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player }) => {
    const status = await playtest.status(player.id);
    return { status, access: await playtest.hasAccess(player) };
  });
}
