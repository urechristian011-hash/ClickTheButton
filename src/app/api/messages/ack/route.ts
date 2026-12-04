import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { adminMessages, players } from "@/db/schema";
import { isUuid } from "@/lib/leaderboard";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/messages/ack — mark specific inbox message ids as read. */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const payload = (body ?? {}) as { playerId?: unknown; secret?: unknown; ids?: unknown };
  if (!isUuid(payload.playerId) || !isUuid(payload.secret)) {
    return Response.json({ error: "Unknown player." }, { status: 401 });
  }

  const ids = Array.isArray(payload.ids)
    ? payload.ids.filter((id): id is string => isUuid(id))
    : [];

  if (ids.length === 0) {
    return Response.json({ ok: true });
  }

  try {
    const verified = await withDbRetry(() =>
      db.execute<{ ok: boolean }>(sql`
        select true as ok from ${players}
        where id = ${payload.playerId} and secret = ${payload.secret}
        limit 1
      `),
    );
    if (!verified.rows[0]) {
      return Response.json({ error: "Unknown player." }, { status: 401 });
    }

    await withDbRetry(() =>
      db
        .update(adminMessages)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(adminMessages.recipientId, payload.playerId as string),
            inArray(adminMessages.id, ids),
          ),
        ),
    );

    return Response.json({ ok: true });
  } catch (error) {
    console.error("inbox ack failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
