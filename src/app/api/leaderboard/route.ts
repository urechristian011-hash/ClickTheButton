import { describeDbError, statusForDbError } from "@/lib/db-retry";
import { getLeaderboard } from "@/lib/leaderboard";
import { lottery } from "@/lib/lottery/instance";
import { debt } from "@/lib/debt/instance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The weekly draw runs lazily; this nudges it along (at most every 30 s per server) so winners are
// picked soon after the draw time even if nobody has the lottery tab open.
let lastDrawCheck = 0;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const playerId = searchParams.get("playerId");
  const page = Number(searchParams.get("page") ?? 1);

  if (Date.now() - lastDrawCheck > 30_000) {
    lastDrawCheck = Date.now();
    void lottery.runDueDraws().catch(() => undefined);
    void debt.runDueDraws().catch(() => undefined);
  }

  try {
    const payload = await getLeaderboard(playerId, page);
    return Response.json(payload, {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    console.error("leaderboard failed", error);
    return Response.json(
      { error: describeDbError(error) },
      { status: statusForDbError(error) },
    );
  }
}
