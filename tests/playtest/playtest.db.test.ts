import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { HttpError } from "@/lib/http-error";
import { QUESTIONS, validateAnswers } from "@/lib/playtest/rules";
import { createPlaytest } from "@/lib/playtest/service";
import type { Executor } from "@/lib/playtest/service";

const good = (): Record<string, string> => {
  const a: Record<string, string> = {};
  for (const q of QUESTIONS) a[q.id] = q.kind === "choice" ? q.options[0] : "I love testing new games.";
  return a;
};

// --- validation
assert(validateAnswers(good()).ok);
assert(!validateAnswers(null).ok);
assert(!validateAnswers({ ...good(), frequency: "whenever" }).ok, "unknown option rejected");
assert(!validateAnswers({ ...good(), why: "" }).ok, "required text rejected");
assert(!validateAnswers({ ...good(), notes: "x".repeat(501) }).ok, "too long rejected");
const stripped = validateAnswers({ ...good(), notes: "  ", extra: "<script>" });
assert(stripped.ok && !("extra" in stripped.answers) && !("notes" in stripped.answers), "unknown / blank fields dropped");

const pt = createPlaytest(db as unknown as Executor);
const mk = async (emoji = "🔥") => {
  const id = randomUUID();
  const name = `pt-${id.slice(0, 6)}`;
  await db.execute(sql`insert into players (id,name,name_key,secret,emoji,clicks) values (${id},${name},${name},${randomUUID()},${emoji},50)`);
  return { id, name, emoji };
};
const rejects = async (fn: () => Promise<unknown>, status: number) => {
  try { await fn(); } catch (e) { assert(e instanceof HttpError && e.status === status, `expected ${status}, got ${String(e)}`); return; }
  assert.fail("expected a rejection");
};

async function main() {
  assert(await ensureSchema(), "ensureSchema");
  const p = await mk();
  assert.equal(await pt.status(p.id), "none");
  assert.equal(await pt.hasAccess(p), false, "no access before applying");

  await rejects(() => pt.apply(p.id, { ...good(), why: "" }), 400);
  assert.equal(await pt.status(p.id), "none");

  await pt.apply(p.id, good());
  assert.equal(await pt.status(p.id), "pending");
  assert.equal(await pt.hasAccess(p), false, "pending is not access");
  await pt.apply(p.id, { ...good(), why: "Edited answer here." });          // resubmitting replaces it
  const listed = (await pt.list()).filter((a) => a.playerId === p.id);
  assert.equal(listed.length, 1); assert.equal(listed[0].answers.why, "Edited answer here.");

  await pt.decide(listed[0].id, "deny", "Boss");
  assert.equal(await pt.status(p.id), "denied");
  assert.equal(await pt.hasAccess(p), false);
  await pt.apply(p.id, good());                                              // denied players can reapply
  assert.equal(await pt.status(p.id), "pending");

  await pt.decide(listed[0].id, "approve", "Boss");
  assert.equal(await pt.status(p.id), "approved");
  assert.equal(await pt.hasAccess(p), true, "approved gets access");
  await rejects(() => pt.apply(p.id, good()), 409);                         // can't knock yourself back to pending
  assert.equal(await pt.status(p.id), "approved");

  await pt.decide(listed[0].id, "deny", "Boss");                            // revoke
  assert.equal(await pt.hasAccess(p), false);

  await rejects(() => pt.decide(listed[0].id, "explode", "Boss"), 400);
  await rejects(() => pt.decide(randomUUID(), "approve", "Boss"), 404);

  const admin = await mk("😎");
  assert.equal(await pt.hasAccess(admin), true, "admins always have access");

  console.log("playtest: all assertions passed");
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
