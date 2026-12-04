import { requireAdmin } from "@/lib/admin";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { HttpError } from "@/lib/http-error";
import { isUuid } from "@/lib/leaderboard";
import { playtest } from "@/lib/playtest/instance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/admin/playtest — admins list applications and approve or deny them. */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    const raw = await request.json();
    body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!isUuid(body.playerId) || !isUuid(body.secret)) return Response.json({ error: "Unknown player." }, { status: 401 });
  try {
    const admin = await requireAdmin(body.playerId, body.secret);
    if (!admin.ok) return Response.json({ error: admin.error }, { status: admin.status });
    const result = await withDbRetry(async () => {
      if (body.action === "approve" || body.action === "deny") {
        if (!isUuid(body.applicationId)) throw new HttpError("Unknown application.", 400);
        await playtest.decide(body.applicationId, body.action, admin.name);
      }
      return { applications: await playtest.list() };
    });
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
    console.error("admin playtest failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
