import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { requireAdmin } from "@/lib/admin";
import { fame } from "@/lib/fame/instance";
import { isUuid } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/admin/fame — an admin removes (or restores) a player on the Wall of Fame, e.g. a cheated score. */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!isUuid(body.playerId) || !isUuid(body.secret)) return Response.json({ error: "Unknown player." }, { status: 401 });
  if (!isUuid(body.target)) return Response.json({ error: "Pick a player." }, { status: 400 });
  try {
    const admin = await requireAdmin(body.playerId, body.secret);
    if (!admin.ok) return Response.json({ error: admin.error }, { status: admin.status });
    await withDbRetry(() => fame.ban(body.target as string, body.banned !== false));
    return Response.json({ ok: true });
  } catch (error) {
    console.error("fame admin failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
