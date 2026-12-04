import { sql } from "drizzle-orm";
import { db } from "@/db";
import { players } from "@/db/schema";
import { withDbRetry } from "@/lib/db-retry";

export type VerifiedPlayer = { id: string; name: string; emoji: string; clicks: number };

export type PlayerCheckResult =
  | { ok: true; player: VerifiedPlayer }
  | { ok: false; status: number; error: string };

/** Confirms playerId+secret match a real account and returns its current row. */
export async function verifyPlayer(playerId: string, secret: string): Promise<PlayerCheckResult> {
  const rows = await withDbRetry(() =>
    db.execute<{ id: string; name: string; emoji: string; clicks: number; secret_ok: boolean }>(sql`
      select id, name, emoji, clicks, (secret = ${secret}) as secret_ok
      from ${players}
      where id = ${playerId}
      limit 1
    `),
  );

  const row = rows.rows[0];
  if (!row || !row.secret_ok) {
    return { ok: false, status: 401, error: "Unknown player." };
  }
  return {
    ok: true,
    player: { id: row.id, name: row.name, emoji: row.emoji, clicks: Number(row.clicks) },
  };
}

const MAX_CLUB_NAME_LENGTH = 24;

/** Normalize a club name the same way player names are cleaned. */
export function cleanClubName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = Array.from(raw)
    .filter((c) => c >= " " && c !== String.fromCharCode(127))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_CLUB_NAME_LENGTH);
  if (name.length < 1) return null;
  return name;
}
