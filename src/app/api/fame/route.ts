import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { fame } from "@/lib/fame/instance";
import { isUuid } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/fame — the Wall of Fame boards (public). Pass ?playerId= to also get your own standing. */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("playerId");
  try {
    const data = await withDbRetry(() => fame.board(isUuid(id) ? id : null));
    return Response.json(data, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("fame failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
