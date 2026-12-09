import { db } from "@/db";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { HttpError } from "@/lib/http-error";
import { isUuid } from "@/lib/leaderboard";
import { changePassword, type SessionDb } from "@/lib/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/password — change the password. Signs every other device out and returns this device's new secret. */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const p = (body ?? {}) as { playerId?: unknown; secret?: unknown; currentPassword?: unknown; newPassword?: unknown };
  if (!isUuid(p.playerId) || typeof p.secret !== "string" || !p.secret) {
    return Response.json({ error: "You were signed out. Log in again." }, { status: 401 });
  }
  const playerId = p.playerId as string;
  try {
    const result = await withDbRetry(() =>
      changePassword(db as unknown as SessionDb, { playerId, secret: p.secret as string, currentPassword: p.currentPassword, newPassword: p.newPassword }),
    );
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
    console.error("password change failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
