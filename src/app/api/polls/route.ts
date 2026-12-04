import { desc, inArray } from "drizzle-orm";
import { db } from "@/db";
import { polls, pollVotes } from "@/db/schema";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const POLL_LIMIT = 20;

/**
 * GET /api/polls?playerId=… — every poll, newest first, with vote counts
 * per option and (if playerId is given) which option that player picked.
 * Public read, same pattern as the main leaderboard's "you" lookup.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const playerId = searchParams.get("playerId");

  try {
    const pollRows = await withDbRetry(() =>
      db
        .select({
          id: polls.id,
          question: polls.question,
          options: polls.options,
          createdBy: polls.createdBy,
          createdAt: polls.createdAt,
        })
        .from(polls)
        .orderBy(desc(polls.createdAt))
        .limit(POLL_LIMIT),
    );

    if (pollRows.length === 0) {
      return Response.json({ polls: [] }, { headers: { "cache-control": "no-store" } });
    }

    const pollIds = pollRows.map((row) => row.id);

    const voteRows = await withDbRetry(() =>
      db
        .select({
          pollId: pollVotes.pollId,
          optionIndex: pollVotes.optionIndex,
          playerId: pollVotes.playerId,
        })
        .from(pollVotes)
        .where(inArray(pollVotes.pollId, pollIds)),
    );

    const countsByPoll = new Map<string, Map<number, number>>();
    const yourVoteByPoll = new Map<string, number>();

    for (const vote of voteRows) {
      let counts = countsByPoll.get(vote.pollId);
      if (!counts) {
        counts = new Map();
        countsByPoll.set(vote.pollId, counts);
      }
      counts.set(vote.optionIndex, (counts.get(vote.optionIndex) ?? 0) + 1);

      if (playerId && vote.playerId === playerId) {
        yourVoteByPoll.set(vote.pollId, vote.optionIndex);
      }
    }

    const result = pollRows.map((row) => {
      const counts = countsByPoll.get(row.id);
      const optionsWithVotes = row.options.map((text, index) => ({
        text,
        votes: counts?.get(index) ?? 0,
      }));
      const totalVotes = optionsWithVotes.reduce((sum, option) => sum + option.votes, 0);

      return {
        id: row.id,
        question: row.question,
        options: optionsWithVotes,
        totalVotes,
        createdBy: row.createdBy,
        createdAt: row.createdAt.getTime(),
        yourVote: yourVoteByPoll.get(row.id) ?? null,
      };
    });

    return Response.json({ polls: result }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("polls fetch failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
