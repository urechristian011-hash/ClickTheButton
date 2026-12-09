import { describeDbError, statusForDbError } from "@/lib/db-retry";
import { db } from "@/db";
import { getLeaderboard, isUuid } from "@/lib/leaderboard";
import { sessionValid, type SessionDb } from "@/lib/session";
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
    // a device that sends its secret is told whether it is still the one signed in to the account
    const secret = request.headers.get("x-player-secret");
    if (isUuid(playerId) && secret) {
      payload.sessionOk = await sessionValid(db as unknown as SessionDb, playerId as string, secret);
    }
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
