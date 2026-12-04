import ClickerApp from "@/components/ClickerApp";
import { getLeaderboard } from "@/lib/leaderboard";
import { LEADERBOARD_PAGE_SIZE, type LeaderboardPayload } from "@/lib/types";

export const dynamic = "force-dynamic";

const EMPTY: LeaderboardPayload = {
  entries: [],
  totalClicks: 0,
  totalPlayers: 0,
  you: null,
  updatedAt: 0,
  page: 1,
  pageSize: LEADERBOARD_PAGE_SIZE,
  totalPages: 1,
};

export default async function Home() {
  let initial = EMPTY;

  try {
    initial = await getLeaderboard(null);
  } catch (error) {
    // The client polls /api/leaderboard, so an empty first paint is fine.
    console.error("initial leaderboard failed", error);
  }

  return (
    <main className="min-h-dvh">
      <ClickerApp initial={initial} />
    </main>
  );
}
