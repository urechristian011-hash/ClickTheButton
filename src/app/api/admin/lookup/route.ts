import { sql } from "drizzle-orm";
import { db } from "@/db";
import { players } from "@/db/schema";
import { requireAdmin } from "@/lib/admin";
import { isUuid } from "@/lib/leaderboard";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/admin/lookup — an admin (emoji is 😎 / 🕶️, set only by editing
 * the database directly) looks up another player's all-time stats by
 * username: lifetime total clicks, lifetime average clicks/sec while
 * actively clicking, and the highest clicks/sec ever recorded for that
 * account. All three are cumulative counters on the player row that only
 * ever grow — they are never reset by logging out, re-logging in, or a new
 * session, so they're permanent, all-time records.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const payload = (body ?? {}) as { playerId?: unknown; secret?: unknown; username?: unknown };

  if (!isUuid(payload.playerId) || !isUuid(payload.secret)) {
    return Response.json({ error: "Unknown player." }, { status: 401 });
  }

  const username = typeof payload.username === "string" ? payload.username.trim() : "";
  if (!username) {
    return Response.json({ error: "Enter a username to search for." }, { status: 400 });
  }

  try {
    const admin = await requireAdmin(payload.playerId, payload.secret);
    if (!admin.ok) {
      return Response.json({ error: admin.error }, { status: admin.status });
    }

    const found = await withDbRetry(() =>
      db.execute<{
        name: string;
        emoji: string;
        clicks: number | string;
        highest_cps: number | string;
        active_seconds: number | string;
      }>(sql`
        select name, emoji, clicks, highest_cps, active_seconds
        from ${players}
        where name_key = ${username.toLowerCase()}
        limit 1
      `),
    );

    const target = found.rows[0];
    if (!target) {
      return Response.json({ error: "No player with that username." }, { status: 404 });
    }

    const totalClicks = Number(target.clicks);
    const activeSeconds = Number(target.active_seconds);
    const highestCps = Number(target.highest_cps);
    const averageCps = activeSeconds >= 1 ? totalClicks / activeSeconds : 0;

    return Response.json(
      {
        name: target.name,
        emoji: target.emoji,
        totalClicks,
        averageCps,
        highestCps,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("admin lookup failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
