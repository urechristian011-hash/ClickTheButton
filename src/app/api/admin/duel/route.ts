import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { requireAdmin } from "@/lib/admin";
import { HttpError } from "@/lib/http-error";
import { duel } from "@/lib/duel/instance";
import { isUuid } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/admin/duel — an admin decides a disputed World Cup match: {matchId, winnerId}. */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!isUuid(body.playerId) || !isUuid(body.secret)) return Response.json({ error: "Unknown player." }, { status: 401 });
  const matchId = Number(body.matchId);
  if (!Number.isInteger(matchId) || matchId < 1 || !isUuid(body.winnerId)) return Response.json({ error: "Pick a match and a winner." }, { status: 400 });
  try {
    const admin = await requireAdmin(body.playerId, body.secret);
    if (!admin.ok) return Response.json({ error: admin.error }, { status: admin.status });
    await withDbRetry(() => duel.resolve(matchId, body.winnerId as string));
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
    console.error("duel admin failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
