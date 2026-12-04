// Needs a database: DATABASE_URL=postgres://… npx tsx tests/fame/fame.db.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { createFame } from "@/lib/fame/service";
import type { FameDb } from "@/lib/fame/service";
import { BOOSTS, boostForRank, boostsFrom, checkFretScore, fretCap, fretSpeedMult } from "@/lib/fame/rules";
import { FRET_MAX } from "@/lib/fame/caps";

const fame = createFame(db as unknown as FameDb);
const fails = async (p: Promise<unknown>, re: RegExp) => { try { await p; } catch (e) { assert(re.test((e as Error).message), `expected ${re}, got ${(e as Error).message}`); return; } assert.fail("should have thrown"); };
const boostOf = async (id: string) => Number((await db.execute<{ b: number }>(sql`select coalesce((select bonus from fame_boost where player_id=${id}),0) as b`)).rows[0].b);
const mk = async (name: string) => { const id = randomUUID(); await db.execute(sql`insert into players (id,name,name_key,secret,clicks,emoji) values (${id},${name},${name.toLowerCase()},${randomUUID()},0,'🙂')`); return id; };
const setNet = (id: string, n: number) => db.execute(sql`update players set casino_net=${n} where id=${id}`);
const rewind = (id: string) => db.execute(sql`update fame_fret set last_submit_at = now() - interval '2 minutes' where player_id=${id}`);

async function main() {
  // ---- pure rules
  assert.deepEqual([...BOOSTS], [3, 2, 1]);
  assert.deepEqual([1, 2, 3, 4, 0].map(boostForRank), [3, 2, 1, 0, 0]);
  const m = boostsFrom([["a", "b", "c", "d"], ["b", "e", "a"]]);
  assert.equal(m.get("a"), 3); assert.equal(m.get("b"), 3, "1st on one board beats 2nd on the other (no stacking)");
  assert.equal(m.get("c"), 1); assert.equal(m.get("e"), 2); assert.equal(m.has("d"), false);
  const cap = fretCap("bonfire", "easy");
  assert(cap > 10000);
  // harder difficulties and faster speeds raise the ceiling
  assert.equal(fretSpeedMult(1.5), 1); assert.equal(fretSpeedMult(2.5), 1.5); assert.equal(fretSpeedMult(1), 0.75);
  assert.equal(cap, Math.ceil(FRET_MAX["bonfire:easy"] * 1.5));
  assert.equal(fretCap("bonfire", "expert"), Math.ceil(FRET_MAX["bonfire:expert"] * 3 * 1.5));
  assert(!checkFretScore({ song: "bonfire", diff: "expert", score: fretCap("bonfire", "expert") + 1, stars: 3 }).ok);
  assert(checkFretScore({ song: "bonfire", diff: "expert", score: cap + 1, stars: 3 }).ok === (cap + 1 <= fretCap("bonfire", "expert")));
  assert(checkFretScore({ song: "bonfire", diff: "easy", score: 5000, stars: 3 }).ok);
  for (const bad of [{ song: "nope", diff: "easy", score: 5, stars: 3 }, { song: "bonfire", diff: "easy", score: cap + 1, stars: 3 }, { song: "bonfire", diff: "easy", score: 0, stars: 3 },
    { song: "bonfire", diff: "easy", score: 100, stars: 0 }, { song: "bonfire", diff: "easy", score: "9", stars: 3 }, { song: "__proto__", diff: "x", score: 9, stars: 3 }, null]) {
    assert(!checkFretScore(bad).ok, JSON.stringify(bad));
  }

  // ---- database
  assert(await ensureSchema());
  await db.execute(sql`truncate fame_fret, fame_banned, fame_boost, fame_state, players cascade`);
  const [a, b, c, d, e] = [await mk("Ann"), await mk("Bob"), await mk("Cy"), await mk("Di"), await mk("Ed")];

  // fret scores: reports are validated, rate limited, and only a better score replaces the old one
  await fails(fame.submitFret(a, { song: "bonfire", diff: "easy", score: cap + 5, stars: 5 }), /higher than the song allows/);
  let r = await fame.submitFret(a, { song: "bonfire", diff: "easy", score: 9000, stars: 3 });
  assert(r.accepted && r.best);
  r = await fame.submitFret(a, { song: "bonfire", diff: "easy", score: 99000, stars: 5 });
  assert(!r.accepted, "a second report within 40 s is ignored");
  await rewind(a);
  r = await fame.submitFret(a, { song: "bonfire", diff: "easy", score: 7000, stars: 3 });
  assert(r.accepted && !r.best && r.score === 9000, "a worse run never lowers your best");
  await rewind(a);
  r = await fame.submitFret(a, { song: "neon", diff: "hard", score: 40000, stars: 4 });
  assert(r.accepted && r.best);
  for (const [id, s] of [[b, 30000], [c, 20000], [d, 10000], [e, 5000]] as const) await fame.submitFret(id, { song: "neon", diff: "medium", score: s, stars: 3 });

  // casino: only players who are net winners are listed
  await setNet(b, 900); await setNet(e, 5000); await setNet(d, 100); await setNet(c, -50);
  await fame.refresh(0);
  let board = await fame.board(a);
  assert.deepEqual(board.fret.map((x) => x.name), ["Ann", "Bob", "Cy", "Di", "Ed"]);
  assert.deepEqual(board.casino.map((x) => x.name), ["Ed", "Bob", "Di"], "losers (Cy) are not on the casino board");
  assert.deepEqual(board.fret.map((x) => x.boost), [3, 2, 1, 0, 0]);
  // Ann: 1st on fret -> +3. Bob: 2nd fret / 2nd casino -> +2. Cy: 3rd fret -> +1. Ed: 1st casino -> +3. Di: 3rd casino -> +1.
  assert.deepEqual([await boostOf(a), await boostOf(b), await boostOf(c), await boostOf(d), await boostOf(e)], [3, 2, 1, 1, 3]);
  assert.equal(board.you?.boost, 3); assert.equal(board.you?.fretBest, 40000);

  // taking the lead moves the boost (and cleans up the old holder)
  await rewind(e);
  await fame.submitFret(e, { song: "dragon", diff: "easy", score: 50000, stars: 4 });
  board = await fame.board(null);
  assert.equal(board.fret[0].name, "Ed");
  // fret order is now Ed, Ann, Bob; casino order Ed, Bob, Di  ->  Ann 2nd (+2), Bob best of 3rd/2nd (+2), Di +1, Ed +3, Cy none
  assert.deepEqual([await boostOf(a), await boostOf(b), await boostOf(c), await boostOf(d), await boostOf(e)], [2, 2, 0, 1, 3]);
  assert.equal(board.you, null);

  // refresh is throttled, so polling clients can call it freely
  assert.equal(await fame.refresh(60_000), false);

  // an admin can take a cheater off both boards, and the boost passes down
  await fame.ban(e, true);
  board = await fame.board(null);
  assert(!board.fret.some((x) => x.name === "Ed") && !board.casino.some((x) => x.name === "Ed"));
  assert.equal(await boostOf(e), 0);
  assert.equal(await boostOf(a), 3, "Ann is 1st again");
  await fame.ban(e, false);
  board = await fame.board(null);
  assert.equal(board.fret[0].name, "Ed");

  // casino_net column is bigint and survives big numbers
  await setNet(a, 5_000_000_000);
  board = await fame.board(null);
  assert.equal(board.casino[0].value, 5_000_000_000);
  console.log("fame: all assertions passed");
}
main().catch((err) => { console.error(err); process.exitCode = 1; }).finally(() => pool.end());
