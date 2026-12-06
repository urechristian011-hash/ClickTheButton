import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { players } from "@/db/schema";
import { cleanPassword, hashPassword } from "@/lib/auth";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { EMOJI_CHOICES, MAX_NAME_LENGTH } from "@/lib/types";
import { isClean } from "@/lib/moderation/filter";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Normalize a display name: drop control characters (anything below a space
 * and DEL), collapse whitespace, trim, clamp length. Comparison `c >= " "`
 * works because control characters sort before the space character.
 */
function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = Array.from(raw)
    .filter((c) => c >= " " && c !== String.fromCharCode(127))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  if (name.length < 1) return null;
  return name;
}

/** POST /api/players — create a password-protected clicking account. */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const payload = (body ?? {}) as { name?: unknown; emoji?: unknown; password?: unknown };
  const name = cleanName(payload.name);

  if (!name) {
    return Response.json({ error: "Pick a name first." }, { status: 400 });
  }
  if (!isClean(name)) {
    return Response.json({ error: "That name isn't allowed here. Please pick a different one." }, { status: 400 });
  }

  const password = cleanPassword(payload.password);
  if (!password) {
    return Response.json(
      { error: "Password needs to be at least 6 characters." },
      { status: 400 },
    );
  }

  const emoji =
    typeof payload.emoji === "string" &&
    (EMOJI_CHOICES as readonly string[]).includes(payload.emoji)
      ? payload.emoji
      : EMOJI_CHOICES[0];

  const nameKey = name.toLowerCase();
  const secret = randomUUID();
  const passwordHash = hashPassword(password);

  try {
    const inserted = await withDbRetry(() =>
      db
        .insert(players)
        .values({ name, nameKey, secret, emoji, passwordHash })
        .onConflictDoNothing({ target: players.nameKey })
        .returning({
          id: players.id,
          name: players.name,
          emoji: players.emoji,
          clicks: players.clicks,
        }),
    );

    const created = inserted[0];

    if (!created) {
      const existing = await withDbRetry(() =>
        db
          .select({ id: players.id })
          .from(players)
          .where(eq(players.nameKey, nameKey))
          .limit(1),
      );

      if (existing.length > 0) {
        return Response.json(
          { error: `"${name}" is taken. Log in instead?` },
          { status: 409 },
        );
      }

      return Response.json({ error: "Could not create the account right now." }, { status: 500 });
    }

    return Response.json({
      id: created.id,
      secret,
      name: created.name,
      emoji: created.emoji,
      clicks: created.clicks,
    });
  } catch (error) {
    console.error("signup failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
