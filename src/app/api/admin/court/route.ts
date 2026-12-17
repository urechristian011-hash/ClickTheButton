import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { requireAdmin } from "@/lib/admin";
import { HttpError } from "@/lib/http-error";
import { court } from "@/lib/court/instance";
import { isUuid } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/admin/court — an admin approves a grievance with a fee ({caseId, approve:true, fee, maxAward?, note?}) or rejects it ({approve:false, note?}). */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!isUuid(body.playerId) || !isUuid(body.secret)) return Response.json({ error: "Unknown player." }, { status: 401 });
  if (!isUuid(body.caseId)) return Response.json({ error: "Pick a case." }, { status: 400 });
  try {
    const admin = await requireAdmin(body.playerId, body.secret);
    if (!admin.ok) return Response.json({ error: admin.error }, { status: admin.status });
    await withDbRetry(() => court.decide(body.caseId as string, { approve: body.approve === true, fee: body.fee, note: body.note, maxAward: body.maxAward }));
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
    console.error("court admin failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
