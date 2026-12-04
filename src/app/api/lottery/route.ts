import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { isUuid } from "@/lib/leaderboard";
import { lottery } from "@/lib/lottery/instance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/lottery[?playerId=…] — the pot, the next draw and who won before. Public: anyone can see it. */
export async function GET(request: Request) {
  const playerId = new URL(request.url).searchParams.get("playerId");
  try {
    const status = await withDbRetry(() => lottery.status(isUuid(playerId) ? playerId : null));
    return Response.json(status, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("lottery status failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
