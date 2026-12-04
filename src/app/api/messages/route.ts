import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { adminMessages, players } from "@/db/schema";
import { isUuid } from "@/lib/leaderboard";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/messages — a logged-in player fetches their unread admin
 * messages, oldest first. Messages stay unread (and keep being returned)
 * until the client acks them via /api/messages/ack, so a dropped connection
 * can't silently lose a message.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const payload = (body ?? {}) as { playerId?: unknown; secret?: unknown };
  if (!isUuid(payload.playerId) || !isUuid(payload.secret)) {
    return Response.json({ error: "Unknown player." }, { status: 401 });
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

    const rows = await withDbRetry(() =>
      db
        .select({
          id: adminMessages.id,
          fromName: adminMessages.fromName,
          body: adminMessages.body,
          createdAt: adminMessages.createdAt,
        })
        .from(adminMessages)
        .where(
          and(
            eq(adminMessages.recipientId, payload.playerId as string),
            isNull(adminMessages.readAt),
          ),
        )
        .orderBy(asc(adminMessages.createdAt))
        .limit(20),
    );

    return Response.json(
      {
        messages: rows.map((row) => ({
          id: row.id,
          fromName: row.fromName,
          body: row.body,
          createdAt: row.createdAt.getTime(),
        })),
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("inbox fetch failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
