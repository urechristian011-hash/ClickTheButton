import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, hashPassword, verifyPassword } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";

/**
 * One device per account. The browser holds a `secret` that every request carries. Logging in, changing the password
 * or signing up writes a brand-new secret, so any other device still holding the old one is refused (401) on its next
 * request and goes back to the login screen.
 */
type Row = Record<string, unknown>;
export type SessionDb = { execute: (query: ReturnType<typeof sql>) => Promise<{ rows: Row[] }> };

/** Failed current-password guesses allowed per account in a window (best effort: counted per server instance). */
export const PASSWORD_TRIES = 5;
export const PASSWORD_WINDOW_MS = 15 * 60_000;
const failures = new Map<string, number[]>();

/** Replace the account's secret with a fresh one and return it: this device is now the only one signed in. */
export async function startSession(db: SessionDb, playerId: string): Promise<string> {
  const secret = randomUUID();
  await db.execute(sql`update players set secret = ${secret} where id = ${playerId}::uuid`);
  return secret;
}

/** Is this still the device that holds the account? */
export async function sessionValid(db: SessionDb, playerId: string, secret: string): Promise<boolean> {
  const res = await db.execute(sql`select 1 from players where id = ${playerId}::uuid and secret = ${secret} limit 1`);
  return res.rows.length > 0;
}

export type ChangePasswordInput = { playerId: string; secret: string; currentPassword: unknown; newPassword: unknown };

/**
 * Change an account's password. Needs the device's secret *and* the current password. Every other device is signed
 * out (the secret changes) and the caller gets the new secret for this one.
 */
export async function changePassword(db: SessionDb, input: ChangePasswordInput, now: () => number = Date.now): Promise<{ secret: string }> {
  const { playerId, secret } = input;
  const found = await db.execute(sql`select password_hash as h from players where id = ${playerId}::uuid and secret = ${secret} limit 1`);
  if (!found.rows.length) throw new HttpError("You were signed out. Log in again.", 401);

  const recent = (failures.get(playerId) ?? []).filter((t) => now() - t < PASSWORD_WINDOW_MS);
  if (recent.length >= PASSWORD_TRIES) {
    failures.set(playerId, recent);
    throw new HttpError("Too many wrong passwords. Try again in a few minutes.", 429);
  }

  const current = typeof input.currentPassword === "string" ? input.currentPassword : "";
  const stored = String(found.rows[0].h ?? "");
  if (!current || !stored || !verifyPassword(current, stored)) {
    failures.set(playerId, [...recent, now()]);
    throw new HttpError("Your current password is wrong.", 403);
  }
  failures.delete(playerId);

  const next = typeof input.newPassword === "string" ? input.newPassword : "";
  if (next.length < MIN_PASSWORD_LENGTH) throw new HttpError(`The new password needs at least ${MIN_PASSWORD_LENGTH} characters.`, 400);
  if (next.length > MAX_PASSWORD_LENGTH) throw new HttpError(`The new password can be at most ${MAX_PASSWORD_LENGTH} characters.`, 400);
  if (next === current) throw new HttpError("Pick a password that is different from the current one.", 400);

  const fresh = randomUUID();
  const done = await db.execute(sql`update players set password_hash = ${hashPassword(next)}, secret = ${fresh}
    where id = ${playerId}::uuid and secret = ${secret} returning id`);
  if (!done.rows.length) throw new HttpError("You were signed out. Log in again.", 401); // another device logged in meanwhile
  return { secret: fresh };
}

/** For tests: forget remembered wrong guesses. */
export function resetPasswordFailures(): void {
  failures.clear();
}
