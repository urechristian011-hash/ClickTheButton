import { eq } from "drizzle-orm";
import { db } from "@/db";
import { adminMessages, players } from "@/db/schema";
import { requireAdmin } from "@/lib/admin";
import { isUuid } from "@/lib/leaderboard";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_MESSAGE_LENGTH = 500;

/**
 * POST /api/admin/message — an admin sends an in-app message to a player,
 * looked up by username. The recipient sees it the next time their client
 * polls the inbox (src/app/api/messages/route.ts).
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const payload = (body ?? {}) as {
    playerId?: unknown;
    secret?: unknown;
    username?: unknown;
    message?: unknown;
  };

  if (!isUuid(payload.playerId) || !isUuid(payload.secret)) {
    return Response.json({ error: "Unknown player." }, { status: 401 });
  }

  const username = typeof payload.username === "string" ? payload.username.trim() : "";
  const message = typeof payload.message === "string" ? payload.message.trim() : "";

  if (!username) {
    return Response.json({ error: "Enter a username to message." }, { status: 400 });
  }
  if (!message) {
    return Response.json({ error: "Write a message first." }, { status: 400 });
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return Response.json(
      { error: `Keep it under ${MAX_MESSAGE_LENGTH} characters.` },
      { status: 400 },
    );
  }

  try {
    const admin = await requireAdmin(payload.playerId, payload.secret);
    if (!admin.ok) {
      return Response.json({ error: admin.error }, { status: admin.status });
    }

    const target = await withDbRetry(() =>
      db
        .select({ id: players.id })
        .from(players)
        .where(eq(players.nameKey, username.toLowerCase()))
        .limit(1),
    );

    const recipient = target[0];
    if (!recipient) {
      return Response.json({ error: "No player with that username." }, { status: 404 });
    }

    await withDbRetry(() =>
      db.insert(adminMessages).values({
        recipientId: recipient.id,
        fromName: admin.name,
        body: message,
      }),
    );

    return Response.json({ ok: true });
  } catch (error) {
    console.error("admin message failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
