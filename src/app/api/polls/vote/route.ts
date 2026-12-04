import { eq } from "drizzle-orm";
import { db } from "@/db";
import { polls, pollVotes } from "@/db/schema";
import { isUuid } from "@/lib/leaderboard";
import { verifyPlayer } from "@/lib/player";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/polls/vote — cast a vote, or change a previous one. */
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
    pollId?: unknown;
    optionIndex?: unknown;
  };

  if (!isUuid(payload.playerId) || !isUuid(payload.secret) || !isUuid(payload.pollId)) {
    return Response.json({ error: "Unknown player or poll." }, { status: 401 });
  }

  const optionIndex = Number(payload.optionIndex);
  if (!Number.isInteger(optionIndex) || optionIndex < 0) {
    return Response.json({ error: "Pick an option." }, { status: 400 });
  }

  try {
    const verified = await verifyPlayer(payload.playerId, payload.secret);
    if (!verified.ok) {
      return Response.json({ error: verified.error }, { status: verified.status });
    }

    const pollRows = await withDbRetry(() =>
      db
        .select({ options: polls.options })
        .from(polls)
        .where(eq(polls.id, payload.pollId as string))
        .limit(1),
    );
    const poll = pollRows[0];
    if (!poll) {
      return Response.json({ error: "That poll no longer exists." }, { status: 404 });
    }
    if (optionIndex >= poll.options.length) {
      return Response.json({ error: "Invalid option." }, { status: 400 });
    }

    await withDbRetry(() =>
      db
        .insert(pollVotes)
        .values({
          pollId: payload.pollId as string,
          playerId: verified.player.id,
          optionIndex,
        })
        .onConflictDoUpdate({
          target: [pollVotes.pollId, pollVotes.playerId],
          set: { optionIndex, votedAt: new Date() },
        }),
    );

    return Response.json({ ok: true });
  } catch (error) {
    console.error("poll vote failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
