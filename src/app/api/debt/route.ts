import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { debt } from "@/lib/debt/instance";
import { isUuid } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/debt — the Debt Lottery's state (public). Pass ?playerId= to also get your own standing. */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("playerId");
  try {
    const status = await withDbRetry(() => debt.status(isUuid(id) ? id : null));
    return Response.json(status, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("debt status failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
