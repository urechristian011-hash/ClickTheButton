import { sql } from "drizzle-orm";
import { db } from "@/db";
import { players } from "@/db/schema";
import { withDbRetry } from "@/lib/db-retry";
import { isAdminEmoji } from "@/lib/types";

export type AdminCheckResult =
  | { ok: true; name: string }
  | { ok: false; status: number; error: string };

/**
 * Confirms `playerId` + `secret` belong to a real, currently logged-in
 * account whose emoji is one of ADMIN_EMOJIS *right now* — re-checked
 * against the database on every call, so changing the emoji back in the
 * database revokes admin access immediately, even if a browser has an
 * older emoji cached locally.
 */
export async function requireAdmin(playerId: string, secret: string): Promise<AdminCheckResult> {
  const rows = await withDbRetry(() =>
    db.execute<{ name: string; emoji: string; secret_ok: boolean }>(sql`
      select name, emoji, (secret = ${secret}) as secret_ok
      from ${players}
      where id = ${playerId}
      limit 1
    `),
  );

  const row = rows.rows[0];
  if (!row || !row.secret_ok) {
    return { ok: false, status: 401, error: "Unknown player." };
  }
  if (!isAdminEmoji(row.emoji)) {
    return { ok: false, status: 403, error: "Not authorized." };
  }
  return { ok: true, name: row.name };
}
