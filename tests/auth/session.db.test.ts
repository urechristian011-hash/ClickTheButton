// Needs a database: DATABASE_URL=postgres://… npx tsx tests/auth/session.db.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { verifyPlayer } from "@/lib/player";
import { PASSWORD_TRIES, PASSWORD_WINDOW_MS, changePassword, resetPasswordFailures, sessionValid, startSession, type SessionDb } from "@/lib/session";

const d = db as unknown as SessionDb;
const fails = async (p: Promise<unknown>, status: number, re: RegExp) =>
  p.then(() => assert.fail("should have been refused"), (e: { status?: number; message: string }) => { assert.equal(e.status, status, e.message); assert.match(e.message, re); });
const hash = async (id: string) => String((await db.execute<{ h: string }>(sql`select password_hash as h from players where id=${id}`)).rows[0].h);

async function main() {
  assert(await ensureSchema());
  await db.execute(sql`truncate players cascade`);
  const id = randomUUID(), other = randomUUID();
  const s0 = randomUUID();
  await db.execute(sql`insert into players (id,name,name_key,secret,password_hash,clicks) values (${id},'Ann','ann',${s0},${hashPassword("oldpass1")},0), (${other},'Bob','bob',${randomUUID()},${hashPassword("bobpass1")},0)`);

  // ---- one device at a time: every login replaces the secret, so the previous device is refused
  assert(await sessionValid(d, id, s0));
  const phone = await startSession(d, id);
  assert.notEqual(phone, s0);
  assert.equal(await sessionValid(d, id, s0), false, "the first device is signed out by the second login");
  assert.equal((await verifyPlayer(id, s0)).ok, false);
  assert.equal((await verifyPlayer(id, phone)).ok, true);
  const laptop = await startSession(d, id);
  assert.equal((await verifyPlayer(id, phone)).ok, false, "and the phone loses the account when the laptop logs in");
  assert.equal((await verifyPlayer(id, laptop)).ok, true);
  assert.equal((await verifyPlayer(other, laptop)).ok, false, "a secret never works for another account");
  assert.equal(await sessionValid(d, id, ""), false);

  // ---- changing the password
  const before = await hash(id);
  const changed = await changePassword(d, { playerId: id, secret: laptop, currentPassword: "oldpass1", newPassword: "newpass22" });
  assert.notEqual(changed.secret, laptop);
  assert(verifyPassword("newpass22", await hash(id))); assert(!verifyPassword("oldpass1", await hash(id)));
  assert.notEqual(await hash(id), before);
  assert.equal((await verifyPlayer(id, laptop)).ok, false, "other devices are signed out by a password change");
  assert.equal((await verifyPlayer(id, changed.secret)).ok, true, "this device stays signed in with its new secret");
  assert(!(await hash(id)).includes("newpass22"), "only a salted hash is stored");

  // refusals change nothing
  await fails(changePassword(d, { playerId: id, secret: laptop, currentPassword: "newpass22", newPassword: "another1" }), 401, /signed out/);
  const cur = changed.secret;
  await fails(changePassword(d, { playerId: id, secret: cur, currentPassword: "wrong-pass", newPassword: "another1" }), 403, /current password is wrong/);
  await fails(changePassword(d, { playerId: id, secret: cur, currentPassword: "", newPassword: "another1" }), 403, /wrong/);
  await fails(changePassword(d, { playerId: id, secret: cur, currentPassword: 12345, newPassword: "another1" }), 403, /wrong/);
  await fails(changePassword(d, { playerId: id, secret: cur, currentPassword: "newpass22", newPassword: "short" }), 400, /at least 6/);
  await fails(changePassword(d, { playerId: id, secret: cur, currentPassword: "newpass22", newPassword: "x".repeat(101) }), 400, /at most 100/);
  await fails(changePassword(d, { playerId: id, secret: cur, currentPassword: "newpass22", newPassword: undefined }), 400, /at least 6/);
  await fails(changePassword(d, { playerId: id, secret: cur, currentPassword: "newpass22", newPassword: "newpass22" }), 400, /different/);
  assert(verifyPassword("newpass22", await hash(id)), "still the same password after all the refusals");
  assert.equal((await verifyPlayer(id, cur)).ok, true, "and still signed in");
  // somebody else's secret and an unknown account are refused too
  await fails(changePassword(d, { playerId: other, secret: cur, currentPassword: "bobpass1", newPassword: "hacked123" }), 401, /signed out/);
  await fails(changePassword(d, { playerId: randomUUID(), secret: cur, currentPassword: "x", newPassword: "hacked123" }), 401, /signed out/);
  assert(verifyPassword("bobpass1", await hash(other)));

  // ---- guessing the current password is limited, then allowed again after the window
  resetPasswordFailures();
  let clock = 1_000_000;
  for (let i = 0; i < PASSWORD_TRIES; i++) await fails(changePassword(d, { playerId: id, secret: cur, currentPassword: "nope" + i, newPassword: "another1" }, () => clock), 403, /wrong/);
  await fails(changePassword(d, { playerId: id, secret: cur, currentPassword: "newpass22", newPassword: "another1" }, () => clock), 429, /Too many/);
  clock += PASSWORD_WINDOW_MS + 1;
  const ok = await changePassword(d, { playerId: id, secret: cur, currentPassword: "newpass22", newPassword: "another1" }, () => clock);
  assert((await verifyPlayer(id, ok.secret)).ok);
  // a correct password clears the count
  for (let i = 0; i < PASSWORD_TRIES - 1; i++) await fails(changePassword(d, { playerId: id, secret: ok.secret, currentPassword: "bad" + i, newPassword: "zzzzzz1" }, () => clock), 403, /wrong/);
  const ok2 = await changePassword(d, { playerId: id, secret: ok.secret, currentPassword: "another1", newPassword: "third-pass" }, () => clock);
  await fails(changePassword(d, { playerId: id, secret: ok2.secret, currentPassword: "bad", newPassword: "zzzzzz1" }, () => clock), 403, /wrong/);

  // ---- two devices racing to change the password: only one wins, the other is signed out
  resetPasswordFailures();
  const race = await Promise.allSettled([
    changePassword(d, { playerId: id, secret: ok2.secret, currentPassword: "third-pass", newPassword: "raceone11" }),
    changePassword(d, { playerId: id, secret: ok2.secret, currentPassword: "third-pass", newPassword: "racetwo22" }),
  ]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  console.log("session: all assertions passed");
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => pool.end());
