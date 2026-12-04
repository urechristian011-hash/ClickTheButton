import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { adminMessages } from "@/db/schema";
import { isUuid } from "@/lib/leaderboard";
import { verifyPlayer } from "@/lib/player";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HISTORY_LIMIT = 50;

/**
 * POST /api/messages/history — every admin message sent to this player
 * (read and unread), newest first. Unlike /api/messages (unread-only, used
 * for the toast popup), this powers the Messages tab's full history view.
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
    const verified = await verifyPlayer(payload.playerId, payload.secret);
    if (!verified.ok) {
      return Response.json({ error: verified.error }, { status: verified.status });
    }

    const rows = await withDbRetry(() =>
      db
        .select({
          id: adminMessages.id,
          fromName: adminMessages.fromName,
          body: adminMessages.body,
          createdAt: adminMessages.createdAt,
          readAt: adminMessages.readAt,
        })
        .from(adminMessages)
        .where(eq(adminMessages.recipientId, verified.player.id))
        .orderBy(desc(adminMessages.createdAt))
        .limit(HISTORY_LIMIT),
    );

    return Response.json(
      {
        messages: rows.map((row) => ({
          id: row.id,
          fromName: row.fromName,
          body: row.body,
          createdAt: row.createdAt.getTime(),
          read: row.readAt !== null,
        })),
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("message history fetch failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
