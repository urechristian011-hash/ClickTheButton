import { db } from "@/db";
import { polls } from "@/db/schema";
import { requireAdmin } from "@/lib/admin";
import { isUuid } from "@/lib/leaderboard";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import {
  MAX_POLL_OPTIONS,
  MAX_POLL_OPTION_LENGTH,
  MAX_POLL_QUESTION_LENGTH,
  MIN_POLL_OPTIONS,
} from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/admin/poll — an admin creates a poll visible to every player. */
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
    question?: unknown;
    options?: unknown;
  };

  if (!isUuid(payload.playerId) || !isUuid(payload.secret)) {
    return Response.json({ error: "Unknown player." }, { status: 401 });
  }

  const question = typeof payload.question === "string" ? payload.question.trim() : "";
  if (!question) {
    return Response.json({ error: "Write a question first." }, { status: 400 });
  }
  if (question.length > MAX_POLL_QUESTION_LENGTH) {
    return Response.json(
      { error: `Keep the question under ${MAX_POLL_QUESTION_LENGTH} characters.` },
      { status: 400 },
    );
  }

  const rawOptions = Array.isArray(payload.options) ? payload.options : [];
  const options = rawOptions
    .map((option) => (typeof option === "string" ? option.trim() : ""))
    .filter((option) => option.length > 0)
    .slice(0, MAX_POLL_OPTIONS);

  if (options.length < MIN_POLL_OPTIONS) {
    return Response.json({ error: `Give at least ${MIN_POLL_OPTIONS} options.` }, { status: 400 });
  }
  if (options.some((option) => option.length > MAX_POLL_OPTION_LENGTH)) {
    return Response.json(
      { error: `Keep each option under ${MAX_POLL_OPTION_LENGTH} characters.` },
      { status: 400 },
    );
  }

  try {
    const admin = await requireAdmin(payload.playerId as string, payload.secret as string);
    if (!admin.ok) {
      return Response.json({ error: admin.error }, { status: admin.status });
    }

    const inserted = await withDbRetry(() =>
      db
        .insert(polls)
        .values({ question, options, createdBy: admin.name })
        .returning({ id: polls.id }),
    );

    return Response.json({ ok: true, id: inserted[0]?.id });
  } catch (error) {
    console.error("poll create failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
