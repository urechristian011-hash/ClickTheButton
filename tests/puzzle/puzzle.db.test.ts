// Needs a database: DATABASE_URL=postgres://… npx tsx tests/puzzle/puzzle.db.test.ts
// Uses made-up test words only; the real ones live in the database of the live site.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { createPuzzle } from "@/lib/puzzle/service";
import type { PuzzleDb } from "@/lib/puzzle/service";

let now = Date.parse("2026-12-16T12:00:00Z");
const puzzle = createPuzzle(db as unknown as PuzzleDb, { ttlMs: 0, clock: () => now });
const setCfg = async (k: string, v: string) => { await db.execute(sql`insert into puzzle_config (k, v) values (${k}, ${v}) on conflict (k) do update set v = excluded.v`); };
const mk = async (name: string, created: string, emoji = "🙂", clicks = 100) => { const id = randomUUID(); await db.execute(sql`insert into players (id,name,name_key,secret,clicks,emoji,created_at) values (${id},${name},${name.toLowerCase()},${randomUUID()},${clicks},${emoji},${created}::timestamptz)`); return id; };
const clicksOf = async (id: string) => Number((await db.execute<{ c: string }>(sql`select clicks::text as c from players where id=${id}`)).rows[0].c);
const msgs = async (id: string, from: string) => (await db.execute<{ body: string }>(sql`select body from admin_messages where recipient_id=${id} and from_name=${from} order by created_at, id`)).rows.map((r) => r.body);
const fails = async (p: Promise<unknown>, re: RegExp) => { try { await p; } catch (e) { assert(re.test((e as Error).message), `expected ${re}, got ${(e as Error).message}`); return; } assert.fail("should have thrown"); };

const CFG: Record<string, string> = {
  title_text: "1 2 3", title_at: "7", square: "3,4", square_text: "a b c", poem: "line one\nline two", morse: "-.-.", duel_text: "DAY X",
  court_word: "sesame", riddle: "Riddle me this.", roulette_note: "// note", roulette_streak: "3", vault_key: "test-vault-key", reward_clicks: "250",
  devlog_extra: JSON.stringify([{ date: "2026-01-01", kind: "news", text: "Hello." }, { date: "bad", text: "x" }, { text: 5 }]),
};

async function main() {
  // this test empties puzzle_config: never let it run against a real database
  if (!/@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DATABASE_URL ?? "")) throw new Error("Refusing to run against a non-local database.");
  await ensureSchema();
  await db.execute(sql`delete from puzzle_config`);
  const first = await mk(`First${randomUUID().slice(0, 6)}`, "1990-01-01T00:00:00Z");
  const admin = await mk(`Boss${randomUUID().slice(0, 6)}`, "1989-01-01T00:00:00Z", "😎");
  const ann = await mk(`Ann${randomUUID().slice(0, 6)}`, "2026-12-01T00:00:00Z");
  const bob = await mk(`Bob${randomUUID().slice(0, 6)}`, "2026-12-02T00:00:00Z");
  const firstName = (await db.execute<{ name: string }>(sql`select name from players where id=${first}`)).rows[0].name;

  // ---- off by default: nothing leaks, nothing happens
  assert.deepEqual(await puzzle.clue("poem"), {});
  assert.equal(await puzzle.court(ann, "sesame"), false);
  assert.equal(await puzzle.rouletteRound(ann, 1), null);
  assert.equal(await puzzle.vaultKeyOk("test-vault-key"), false);
  assert.equal(await puzzle.vault(ann, "test-vault-key"), null);
  for (const [k, v] of Object.entries(CFG)) await setCfg(k, v);
  assert.deepEqual(await puzzle.clue("poem"), {}, "still off without enabled=1");
  await setCfg("enabled", "1");

  // ---- clues come from the database, one at a time, and only the known ones
  assert.deepEqual(await puzzle.clue("title"), { text: "1 2 3", at: 7 });
  assert.deepEqual(await puzzle.clue("square"), { col: 3, row: 4, text: "a b c" });
  assert.deepEqual(await puzzle.clue("poem"), { text: "line one\nline two" });
  assert.deepEqual(await puzzle.clue("morse"), { text: "-.-." });
  assert.deepEqual(await puzzle.clue("duel"), { text: "DAY X" });
  assert.deepEqual(await puzzle.clue("devlog"), { entries: [{ date: "2026-01-01", kind: "news", text: "Hello." }] }, "bad entries are dropped");
  for (const k of ["riddle", "vault_key", "court_word", "roulette_note", "enabled", "", null, 5, "__proto__"]) assert.deepEqual(await puzzle.clue(k), {}, `secret ${String(k)} is never served`);

  // ---- stage 4: the court word
  assert.equal(await puzzle.court(ann, "open"), false, "other titles go to the real court");
  assert.equal(await puzzle.court(ann, "  SeSaMe "), true);
  let box = await msgs(ann, "Big Button Court");
  assert.equal(box.length, 1); assert(box[0].includes("Riddle me this.") && box[0].includes("SeSaMe"));
  for (let i = 0; i < 8; i++) await puzzle.court(ann, "sesame");
  assert.equal((await msgs(ann, "Big Button Court")).length, 5, "at most 5 dismissal notes");

  // ---- stage 5: the roulette streak (needs stage 4, consecutive rounds)
  assert.equal(await puzzle.rouletteRound(bob, 10), null);
  assert.equal(await puzzle.rouletteRound(bob, 11), null);
  assert.equal(await puzzle.rouletteRound(bob, 12), null);
  assert.equal(await puzzle.rouletteRound(bob, 13), null, "no stage 4: nothing counts");
  assert.equal(await puzzle.rouletteRound(ann, 20), null);
  assert.equal(await puzzle.rouletteRound(ann, 20), null, "same round twice counts once");
  assert.equal(await puzzle.rouletteRound(ann, 21), null);
  assert.equal(await puzzle.rouletteRound(ann, 23), null, "a skipped round resets the streak");
  assert.equal(await puzzle.rouletteRound(ann, 24), null);
  assert.equal(await puzzle.rouletteRound(ann, 25), "// note");
  assert.equal(await puzzle.rouletteRound(ann, 25), "// note", "same round, same answer");
  assert.equal(await puzzle.vault(bob, "test-vault-key"), null, "no stage 5, no vault");

  // ---- stage 9: the vault address
  assert.equal(await puzzle.vaultKeyOk("TEST-VAULT-KEY"), true);
  assert.equal(await puzzle.vaultKeyOk("test-vault"), false);
  assert.equal(await puzzle.vault(ann, "wrong"), null);
  const v = await puzzle.vault(ann, "test-vault-key");
  assert(v && v.done === false && v.list === null);
  assert.equal(v!.ledger.length >= 1 && v!.ledger[0].name, firstName, "earliest account first");
  assert(!v!.ledger.some((r) => r.name.startsWith("Boss")), "admins are not in the ledger");

  // ---- stage 10: who clicked first
  await fails(puzzle.answer(bob, firstName), /does not remember/); // bob never reached the vault
  await fails(puzzle.answer(ann, "nobody"), /does not remember/);
  const before = await clicksOf(ann);
  const ok = await puzzle.answer(ann, firstName.toUpperCase());
  assert.equal(ok.reward, 250); assert(ok.list.includes((await db.execute<{ name: string }>(sql`select name from players where id=${ann}`)).rows[0].name));
  assert.equal(await clicksOf(ann), before + 250);
  assert.equal((await puzzle.answer(ann, firstName)).reward, 0, "paid once");
  assert.equal(await clicksOf(ann), before + 250);
  assert((await msgs(ann, "The Big Button")).length === 1);
  const again = await puzzle.vault(ann, "test-vault-key");
  assert(again!.done && again!.list!.length >= 1);

  // ---- rate limit on answers
  const cy = await mk(`Cy${randomUUID().slice(0, 6)}`, "2026-12-03T00:00:00Z");
  await puzzle.court(cy, "sesame");
  for (const r of [30, 31, 32]) await puzzle.rouletteRound(cy, r);
  await puzzle.vault(cy, "test-vault-key");
  for (let i = 0; i < 5; i++) await fails(puzzle.answer(cy, "nope"), /does not remember/);
  await fails(puzzle.answer(cy, firstName), /Slow down/);
  now += 61_000;
  assert.equal((await puzzle.answer(cy, firstName)).ok, true);

  // ---- reward is clamped
  await setCfg("reward_clicks", "999999999");
  const di = await mk(`Di${randomUUID().slice(0, 6)}`, "2026-12-04T00:00:00Z");
  await puzzle.court(di, "sesame");
  for (const r of [40, 41, 42]) await puzzle.rouletteRound(di, r);
  await puzzle.vault(di, "test-vault-key");
  assert.equal((await puzzle.answer(di, firstName)).reward, 5000);

  // cleanup
  await db.execute(sql`delete from puzzle_config`);
  await db.execute(sql`delete from puzzle_progress where player_id in (${ann}::uuid, ${bob}::uuid, ${cy}::uuid, ${di}::uuid, ${first}::uuid)`);
  await db.execute(sql`delete from admin_messages where recipient_id in (${ann}, ${bob}, ${cy}, ${di})`);
  await db.execute(sql`delete from players where id in (${first}::uuid, ${admin}::uuid, ${ann}::uuid, ${bob}::uuid, ${cy}::uuid, ${di}::uuid)`);
  console.log("puzzle: all good");
}
main().then(() => pool.end()).catch(async (e) => { console.error(e); await pool.end().catch(() => {}); process.exit(1); });
