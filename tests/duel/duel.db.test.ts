// Needs a database: DATABASE_URL=postgres://… npx tsx tests/duel/duel.db.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { createDuel } from "@/lib/duel/service";
import type { DuelDb } from "@/lib/duel/service";
import { AUTO_ACCEPT_MS, CUP_START_MS, SCORE_GAP_MS, bracketSize, checkDuelScore, seedOrder } from "@/lib/duel/rules";

let now = CUP_START_MS - 5 * 86_400_000;
const duel = createDuel(db as unknown as DuelDb, { clock: () => now });
const fails = async (p: Promise<unknown>, re: RegExp) => { try { await p; } catch (e) { assert(re.test((e as Error).message), `expected ${re}, got ${(e as Error).message}`); return; } assert.fail("should have thrown"); };
const mk = async (name: string) => { const id = randomUUID(); await db.execute(sql`insert into players (id,name,name_key,secret,clicks,emoji) values (${id},${name},${name.toLowerCase()},${randomUUID()},0,'🙂')`); return id; };

async function main() {
  // ---- pure rules
  assert.equal(CUP_START_MS, Date.parse("2026-12-17T16:30:00-07:00"), "4:30 PM Mountain");
  assert.deepEqual(seedOrder(2), [1, 2]);
  assert.deepEqual(seedOrder(4), [1, 4, 2, 3]);
  assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  assert.deepEqual([1, 2, 3, 4, 5, 8, 9, 33].map(bracketSize), [2, 2, 4, 4, 8, 8, 16, 64]);
  const best = checkDuelScore({ roundsLost: 0, hp: 200, secs: 10 });
  assert(best.ok && best.score === 1000 + 1000 + 500 + 560);
  const low = checkDuelScore({ roundsLost: 1, hp: 0, secs: 300 });
  assert(low.ok && low.score === 1000);
  for (const bad of [null, {}, { roundsLost: 2, hp: 10, secs: 60 }, { roundsLost: 0, hp: 201, secs: 60 }, { roundsLost: 0, hp: 50, secs: 3 }, { roundsLost: 0, hp: 50, secs: 9999 }, { roundsLost: 0, hp: "x", secs: 60 }, { roundsLost: 0, hp: -1, secs: 60 }]) {
    assert(!checkDuelScore(bad).ok, JSON.stringify(bad));
  }

  // ---- database
  assert(await ensureSchema());
  await db.execute(sql`truncate duel_matches, duel_entrants, duel_scores, players cascade`);
  await db.execute(sql`update duel_cup set status='open', started_at=null, champion_id=null`);
  const names = ["Ann", "Bob", "Cy", "Di", "Ed", "Flo"];
  const ids: string[] = [];
  for (const n of names) ids.push(await mk(n));
  const [a, b, c, d, e, f] = ids;

  // scores: recomputed on the server, rate limited, only a better score replaces the best
  let r = await duel.submitScore(a, { roundsLost: 0, hp: 100, secs: 60 });
  assert(r.accepted && r.newBest && r.score === 1000 + 500 + 500 + 360, String(r.score));
  now += 1000;
  r = await duel.submitScore(a, { roundsLost: 0, hp: 200, secs: 20 });
  assert(!r.accepted, "a second report inside the gap is ignored");
  now += SCORE_GAP_MS;
  r = await duel.submitScore(a, { roundsLost: 1, hp: 10, secs: 140 });
  assert(r.accepted && !r.newBest && r.best === 2360);
  await fails(duel.submitScore(a, { roundsLost: 0, hp: 500, secs: 60 }), /Bad score/);
  now += SCORE_GAP_MS;
  // seeds-to-be: Bob 3000, Cy 1500, Ed 2000; Ann 2360; Di and Flo never played
  await duel.submitScore(b, { roundsLost: 0, hp: 190, secs: 12 });
  await duel.submitScore(c, { roundsLost: 1, hp: 100, secs: 100 });
  await duel.submitScore(e, { roundsLost: 0, hp: 100, secs: 140 });
  const board = await duel.board(a);
  assert.deepEqual(board.top.map((x) => x.name), ["Bob", "Ann", "Ed", "Cy"]);
  assert.equal(board.you.rank, 2);
  assert(board.top[1].you);

  // registration is open before the start
  const before = await duel.cup(a);
  assert.equal(before.status, "open"); assert.equal(before.startsAt, CUP_START_MS); assert.equal(before.entrants, 0);
  await duel.register(f); await duel.register(d); await duel.register(e); await duel.register(c); await duel.register(b); await duel.register(a);
  await duel.register(a); // idempotent
  await duel.unregister(f); now += 1000; await duel.register(f);
  const open = await duel.cup(a);
  assert.equal(open.entrants, 6);
  assert.deepEqual(open.field.map((x) => x.name), ["Bob", "Ann", "Ed", "Cy", "Di", "Flo"], "provisional field is in seed order; ties by who signed up first");
  assert(open.you.registered && open.you.seed === null);
  await fails(duel.report(a, 1, b), /isn't your match/);

  // a score after the start time does not change the seeds already set
  now = CUP_START_MS - 1;
  assert.equal((await duel.cup(a)).status, "open");
  now = CUP_START_MS;
  const run = await duel.cup(a);
  assert.equal(run.status, "running");
  await fails(duel.register(randomUUID()), /closed/);
  const seeds = Object.fromEntries(run.rounds[0].matches.flatMap((m) => [m.a, m.b]).filter(Boolean).map((s) => [s!.name, s!.seed]));
  assert.deepEqual(seeds, { Bob: 1, Ann: 2, Ed: 3, Cy: 4, Di: 5, Flo: 6 });
  assert.equal(run.rounds.length, 3);
  assert.deepEqual(run.rounds.map((x) => x.name), ["Quarterfinals", "Semifinals", "Final"]);
  // 6 players in a bracket of 8: seeds 1 and 2 get byes
  const q = run.rounds[0].matches;
  assert.equal(q.length, 4);
  assert(q[0].bye && q[0].a?.name === "Bob" && q[0].b === null, "seed 1 has a bye");
  assert(q[1].a?.name === "Cy" && q[1].b?.name === "Di", "4 v 5");
  assert(q[2].bye && q[2].a?.name === "Ann", "seed 2 has a bye");
  assert(q[3].a?.name === "Ed" && q[3].b?.name === "Flo", "3 v 6");
  assert.equal(run.rounds[1].matches[0].a?.name, "Bob", "bye winner already advanced");
  assert.equal(run.rounds[1].matches[1].a?.name, "Ann");
  assert.equal(run.rounds[1].matches[0].status, "waiting");
  // a score submitted now does not touch seeds
  now += SCORE_GAP_MS * 2;
  await duel.submitScore(f, { roundsLost: 0, hp: 200, secs: 10 });
  assert.equal((await duel.cup(f)).you.seed, 6);

  // reporting: a stranger can't, a non-player can't win
  const m4v5 = q[1], m3v6 = q[3];
  await fails(duel.report(a, m4v5.id, c), /isn't your match/);
  await fails(duel.report(c, m4v5.id, a), /one of the two/);
  assert.equal((await duel.cup(c)).you.matchId, m4v5.id);
  assert(!!(await duel.cup(c)).rounds[0].matches[1].room && !(await duel.cup(a)).rounds[0].matches[1].room, "room only for the two players");
  let rep = await duel.report(c, m4v5.id, c);
  assert.equal(rep.status, "waiting");
  rep = await duel.report(d, m4v5.id, d);
  assert.equal(rep.status, "disputed");
  assert.equal((await duel.report(c, m4v5.id, c)).status, "disputed", "a disputed match stays disputed");
  // admin decides
  await fails(duel.resolve(m4v5.id, a), /one of the two/);
  await duel.resolve(m4v5.id, d);
  let v = await duel.cup(a);
  assert.equal(v.rounds[0].matches[1].winnerId, d);
  assert.equal(v.rounds[1].matches[0].b?.name, "Di", "Di moves on to meet Bob");
  assert.equal(v.rounds[1].matches[0].status, "ready");
  await fails(duel.resolve(m4v5.id, c), /isn't open/);

  // both agree
  await duel.report(e, m3v6.id, e);
  assert.equal((await duel.report(f, m3v6.id, e)).status, "done");
  v = await duel.cup(a);
  assert.equal(v.rounds[1].matches[1].a?.name, "Ann");
  assert.equal(v.rounds[1].matches[1].b?.name, "Ed");

  // one player reports, the other never shows: the single report stands after the wait
  const semi2 = v.rounds[1].matches[1];
  await duel.report(a, semi2.id, a);
  now += AUTO_ACCEPT_MS - 1000;
  assert.equal((await duel.cup(a)).rounds[1].matches[1].status, "ready", "not yet");
  now += 2000;
  v = await duel.cup(a);
  assert.equal(v.rounds[1].matches[1].winnerId, a);
  const semi1 = v.rounds[1].matches[0];
  await duel.report(b, semi1.id, b); await duel.report(d, semi1.id, b);
  v = await duel.cup(a);
  const final = v.rounds[2].matches[0];
  assert.equal(final.a?.name, "Bob"); assert.equal(final.b?.name, "Ann");
  assert.equal(v.status, "running");
  await duel.report(a, final.id, a); await duel.report(b, final.id, a);
  v = await duel.cup(a);
  assert.equal(v.status, "done");
  assert.equal(v.champion?.name, "Ann"); assert(v.champion?.you);
  const msg = await db.execute<{ n: string }>(sql`select count(*)::text as n from admin_messages where recipient_id = ${a} and from_name = 'Dusk Duel World Cup'`);
  assert.equal(msg.rows[0].n, "1", "champion gets a message once");

  // edge cases: nobody / one entrant
  for (const n of [0, 1, 2]) {
    await db.execute(sql`truncate duel_matches, duel_entrants cascade`);
    await db.execute(sql`update duel_cup set status='open', started_at=null, champion_id=null`);
    now = CUP_START_MS - 1000;
    for (let i = 0; i < n; i++) await duel.register(ids[i]);
    now = CUP_START_MS + 1000;
    const x = await duel.cup(ids[0]);
    assert.equal(x.status, n === 2 ? "running" : "done", `${n} entrants`);
    assert.equal(x.champion?.name ?? null, n === 1 ? "Ann" : null);
    if (n === 2) { assert.equal(x.rounds.length, 1); assert.equal(x.rounds[0].name, "Final"); assert.equal(x.rounds[0].matches[0].status, "ready"); }
  }

  // 33 entrants -> bracket of 64 with 31 byes, no match with two empty sides
  await db.execute(sql`truncate duel_matches, duel_entrants cascade`);
  await db.execute(sql`update duel_cup set status='open', started_at=null, champion_id=null`);
  now = CUP_START_MS - 1000;
  const many: string[] = [];
  for (let i = 0; i < 33; i++) { const id = await mk("P" + i); many.push(id); await duel.register(id); }
  now = CUP_START_MS + 1;
  const big = await duel.cup(many[0]);
  assert.equal(big.rounds.length, 6);
  const r1 = big.rounds[0].matches;
  assert.equal(r1.length, 32);
  assert.equal(r1.filter((m) => m.bye).length, 31);
  assert.equal(r1.filter((m) => m.status === "ready").length, 1);
  assert.equal(big.rounds[1].matches.filter((m) => m.status === "ready").length, 15);

  console.log("duel: all good");
}
main().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
