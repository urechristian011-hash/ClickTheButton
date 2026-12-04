import { desc, sql } from "drizzle-orm";
import { db } from "@/db";
import { players } from "@/db/schema";
import { isSchemaError, withDbRetry } from "@/lib/db-retry";
import { fame } from "@/lib/fame/instance";
import { LEADERBOARD_PAGE_SIZE, type LeaderboardPayload, type YouEntry } from "@/lib/types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export async function getLeaderboard(
  playerId?: string | null,
  page = 1,
): Promise<LeaderboardPayload> {
  const safePage = Number.isInteger(page) && page >= 1 ? Math.min(page, 100_000) : 1;
  return withDbRetry(() => loadLeaderboard(playerId, safePage));
}

async function loadLeaderboard(
  playerId: string | null | undefined,
  page: number,
): Promise<LeaderboardPayload> {
  const offset = (page - 1) * LEADERBOARD_PAGE_SIZE;
  const [rows, totalsResult] = await Promise.all([
    db
      .select({
        id: players.id,
        name: players.name,
        emoji: players.emoji,
        clicks: players.clicks,
      })
      .from(players)
      .orderBy(desc(players.clicks), players.createdAt)
      .limit(LEADERBOARD_PAGE_SIZE)
      .offset(offset),
    db.execute<{ total_clicks: string | number | null; total_players: string | number | null }>(
      sql`select coalesce(sum(${players.clicks}), 0) as total_clicks, count(*) as total_players from ${players}`,
    ),
  ]);

  const totals = totalsResult.rows[0];
  const totalClicks = Number(totals?.total_clicks ?? 0);
  const totalPlayers = Number(totals?.total_players ?? 0);

  const totalPages = Math.max(1, Math.ceil(totalPlayers / LEADERBOARD_PAGE_SIZE));

  const entries = rows.map((row, index) => ({
    ...row,
    rank: offset + index + 1,
  }));

  let you: YouEntry | null = null;

  if (isUuid(playerId)) {
    const onThisPage = entries.find((entry) => entry.id === playerId);
    if (onThisPage) {
      you = onThisPage;
    } else {
      const meResult = await db.execute<{
        id: string;
        name: string;
        emoji: string;
        clicks: number | string;
        rank: number | string;
      }>(sql`
        select p.id,
               p.name,
               p.emoji,
               p.clicks,
               (select count(*) + 1 from ${players} q
                 where q.clicks > p.clicks
                    or (q.clicks = p.clicks and q.created_at < p.created_at)) as rank
        from ${players} p
        where p.id = ${playerId}
        limit 1
      `);
      const me = meResult.rows[0];
      if (me) {
        you = {
          id: me.id,
          name: me.name,
          emoji: me.emoji,
          clicks: Number(me.clicks),
          rank: Number(me.rank),
        };
      }
    }
  }

  if (you) {
    const owned = await db.execute<{ n: number | string }>(
      sql`select count(*)::int as n from pixel_wall where owner_id = ${you.id}`,
    );
    let boost = 0;
    try {
      // keep the top-three boosts current even if nobody has opened the Wall of Fame lately
      await fame.refresh(60_000);
      const b = await db.execute<{ bonus: number | string }>(sql`select bonus from fame_boost where player_id = ${you.id}`);
      boost = Number(b.rows[0]?.bonus ?? 0);
    } catch (error) {
      if (isSchemaError(error)) throw error; // let withDbRetry repair the schema and try again
      console.error("fame boost lookup failed", error);
    }
    you = { ...you, squares: Number(owned.rows[0]?.n ?? 0), boost };
  }

  return {
    entries,
    totalClicks,
    totalPlayers,
    you,
    updatedAt: Date.now(),
    page,
    pageSize: LEADERBOARD_PAGE_SIZE,
    totalPages,
  };
}
