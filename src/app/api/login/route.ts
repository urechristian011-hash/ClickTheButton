import { eq } from "drizzle-orm";
import { db } from "@/db";
import { players } from "@/db/schema";
import { verifyPassword } from "@/lib/auth";
import { startSession, type SessionDb } from "@/lib/session";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/login — verify name + password, returns a session token for clicking. */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const payload = (body ?? {}) as { name?: unknown; password?: unknown };
  const name =
    typeof payload.name === "string"
      ? Array.from(payload.name)
          .filter((c) => c >= " " && c !== String.fromCharCode(127))
          .join("")
          .replace(/\s+/g, " ")
          .trim()
      : "";
  const password = typeof payload.password === "string" ? payload.password : "";

  if (!name || !password) {
    return Response.json({ error: "Name and password required." }, { status: 400 });
  }

  try {
    const found = await withDbRetry(() =>
      db
        .select({
          id: players.id,
          name: players.name,
          emoji: players.emoji,
          secret: players.secret,
          clicks: players.clicks,
          passwordHash: players.passwordHash,
        })
        .from(players)
        .where(eq(players.nameKey, name.toLowerCase()))
        .limit(1),
    );

    const player = found[0];

    if (!player || !player.passwordHash || !verifyPassword(password, player.passwordHash)) {
      return Response.json({ error: "Wrong name or password." }, { status: 401 });
    }

    // one device per account: a new secret signs every other device out
    const secret = await withDbRetry(() => startSession(db as unknown as SessionDb, player.id));
    return Response.json(
      {
        id: player.id,
        secret,
        name: player.name,
        emoji: player.emoji,
        clicks: player.clicks,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("login failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
