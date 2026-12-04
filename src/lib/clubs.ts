import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { clubMembers } from "@/db/schema";
import { withDbRetry } from "@/lib/db-retry";
import { isUuid } from "@/lib/leaderboard";
import type { ClubSummary } from "@/lib/types";

export const CLUB_BOARD_SIZE = 25;

export async function getClubLeaderboard(
  playerId?: string | null,
): Promise<{ clubs: ClubSummary[]; yourClub: ClubSummary | null }> {
  return withDbRetry(() => loadClubLeaderboard(playerId));
}

async function loadClubLeaderboard(playerId?: string | null) {
  // Every club, ranked by combined clicks across its current members.
  // Computed live on every request (never a stored running total), so it's
  // always exact and can't drift out of sync with the players table.
  const rows = await db.execute<{
    id: string;
    name: string;
    is_public: boolean;
    member_count: string | number;
    combined_clicks: string | number | null;
  }>(sql`
    select c.id, c.name, c.is_public,
           count(m.player_id) as member_count,
           coalesce(sum(p.clicks), 0) as combined_clicks
    from clubs c
    left join club_members m on m.club_id = c.id
    left join players p on p.id = m.player_id
    group by c.id, c.name, c.is_public
    order by combined_clicks desc, c.created_at asc
  `);

  const ranked: ClubSummary[] = rows.rows.map((row, index) => ({
    id: row.id,
    name: row.name,
    isPublic: row.is_public,
    memberCount: Number(row.member_count),
    combinedClicks: Number(row.combined_clicks ?? 0),
    rank: index + 1,
  }));

  const top = ranked.slice(0, CLUB_BOARD_SIZE);

  let yourClub: ClubSummary | null = null;
  if (isUuid(playerId)) {
    const membership = await db
      .select({ clubId: clubMembers.clubId })
      .from(clubMembers)
      .where(eq(clubMembers.playerId, playerId))
      .limit(1);
    const clubId = membership[0]?.clubId;
    if (clubId) {
      yourClub = ranked.find((entry) => entry.id === clubId) ?? null;
    }
  }

  return { clubs: top, yourClub };
}
