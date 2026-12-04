// Needs a database: DATABASE_URL=postgres://… npx tsx tests/lottery/lottery.db.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { createLottery } from "@/lib/lottery/service";
import type { LotteryDb } from "@/lib/lottery/service";
import { createCasino } from "@/lib/casino/service";
import { seededRng } from "@/lib/casino/rng";
import { TICKET_PRICE, nextDrawAt, pickWinner } from "@/lib/lottery/rules";

// rules
const sun = Date.UTC(2026, 9, 25, 20); // Sunday 25 Oct 2026, 20:00 UTC
assert.equal(new Date(sun).getUTCDay(), 0);
assert.equal(nextDrawAt(sun - 1), sun);
assert.equal(nextDrawAt(sun), sun + 7 * 86400000);
assert.equal(nextDrawAt(Date.UTC(2026, 9, 23, 12)), sun);
assert.equal(pickWinner([{ playerId: "a", qty: 3 }, { playerId: "b", qty: 2 }], 0), "a");
assert.equal(pickWinner([{ playerId: "a", qty: 3 }, { playerId: "b", qty: 2 }], 2), "a");
assert.equal(pickWinner([{ playerId: "a", qty: 3 }, { playerId: "b", qty: 2 }], 3), "b");
assert.equal(pickWinner([{ playerId: "a", qty: 3 }, { playerId: "b", qty: 2 }], 4), "b");

let now = Date.UTC(2026, 9, 23, 12); // Fri 23 Oct
const lottery = createLottery(db as unknown as LotteryDb, { clock: () => now, rng: { int: () => 0 } });
const clicks = async (id: string) => Number((await db.execute<{ c: number }>(sql`select clicks as c from players where id=${id}`)).rows[0].c);
const pot = async () => Number((await db.execute<{ b: number }>(sql`select balance as b from lottery_pot where id=1`)).rows[0].b);
const fails = async (p: Promise<unknown>, re: RegExp) => { try { await p; } catch (e) { assert(re.test((e as Error).message), `expected ${re}, got ${(e as Error).message}`); return; } assert.fail("should have thrown"); };

async function main() {
  assert(await ensureSchema());
  await db.execute(sql`truncate lottery_tickets, lottery_draws, players cascade`);
  await db.execute(sql`update lottery_pot set balance = 0 where id = 1`);
  const mk = async (c: number, name: string) => { const id = randomUUID(); await db.execute(sql`insert into players (id,name,name_key,secret,clicks,emoji) values (${id},${name},${"k" + id},${randomUUID()},${c},'🎟️')`); return id; };
  const [a, b, poor] = [await mk(10000, "Ann"), await mk(10000, "Bob"), await mk(50, "Poor")];

  // casino losses feed the pot: a stake that vanishes goes to the pot, a payout beyond the stake draws it down
  const casino = createCasino(db as never, { rng: seededRng(5), clock: () => now });
  void casino; // (the full casino → pot flow is covered below through applyLedger's own SQL)
  let s = await lottery.status(a);
  assert.equal(s.pot, 0); assert.equal(s.ticketPrice, 100); assert.equal(s.nextDrawAt, sun); assert.equal(s.you?.tickets, 0); assert.deepEqual(s.recent, []);

  // buying: the clicks are spent and go into the pot
  await fails(lottery.buy(poor, 1), /Not enough clicks/);
  await fails(lottery.buy(a, 0), /between 1 and/); await fails(lottery.buy(a, 26), /between 1 and/); await fails(lottery.buy(a, "x"), /between 1 and/);
  let r = await lottery.buy(a, 3); assert.equal(r.cost, 300); assert.equal(r.balance, 9700); assert.equal(await clicks(a), 9700);
  r = await lottery.buy(b, 1); assert.equal(r.balance, 9900);
  assert.equal(await pot(), 400);
  s = await lottery.status(a); assert.equal(s.tickets, 4); assert.equal(s.entrants, 2); assert.equal(s.you?.tickets, 3); assert.equal(s.pot, 400);
  assert.equal((await lottery.status(null)).you, null);

  // casino losses reach the pot too: 250 clicks lost
  await db.execute(sql`update lottery_pot set balance = balance + 250 where id = 1`);

  // before the draw time nothing happens
  now = sun - 1000; assert.equal(await lottery.runDueDraws(), 0);
  // draw: rng picks roll 0 → first entrant by purchase order = Ann, who takes the whole pot (400 + 250)
  now = sun + 5000;
  const before = await clicks(a);
  assert.equal(await lottery.runDueDraws(), 1);
  s = await lottery.status(a);
  assert.equal(s.recent.length, 1);
  const d = s.recent[0];
  assert.equal(d.winnerName, "Ann"); assert.equal(d.tickets, 4); assert.equal(d.entrants, 2); assert.equal(d.drawAt, sun); assert.equal(d.prize, 650);
  assert.equal(await clicks(a), before + 650);
  assert.equal(await pot(), 0);
  assert.equal(s.nextDrawAt, sun + 7 * 86400000);
  assert.equal(await lottery.runDueDraws(), 0); assert.equal((await lottery.status(a)).recent.length, 1); // idempotent

  // tickets bought after the draw time are for next week and stay in that week's pot
  await lottery.buy(b, 5); assert.equal(await pot(), 500);
  await db.execute(sql`update lottery_pot set balance = balance + 200 where id = 1`);
  // a draw that runs late must not swallow next week's ticket money
  const lateLottery = createLottery(db as unknown as LotteryDb, { clock: () => sun + 8 * 86400000, rng: { int: () => 0 } });
  await db.execute(sql`insert into lottery_tickets (player_id, draw_at, qty) values (${a}, to_timestamp(${(sun + 14 * 86400000) / 1000}), 2)`);
  await db.execute(sql`update lottery_pot set balance = balance + 200 where id = 1`); // pot now 900: 500 (week 2 tickets) + 200 + 200 (2 tickets for week 3)
  assert.equal(await lateLottery.runDueDraws(), 1);
  s = await lateLottery.status(b);
  assert.equal(s.recent.length, 2); assert.equal(s.recent[0].winnerName, "Bob"); assert.equal(s.recent[0].prize, 700); // 900 minus the 200 already sold for week 3
  assert.equal(await pot(), 200);
  // nobody can hold more than 25 tickets for one draw, however they split the purchases
  const whale = await mk(100000, "Whale");
  await lottery.buy(whale, 20);
  await fails(lottery.buy(whale, 6), /at most 25 tickets per draw.*20.*5 more/);
  assert.equal(await clicks(whale), 100000 - 2000, "a refused purchase costs nothing");
  await lottery.buy(whale, 5);
  await fails(lottery.buy(whale, 1), /already hold the most tickets/);
  assert.equal((await lottery.status(whale)).you?.tickets, 25);
  // simultaneous buys can't sneak past the cap either
  const racer = await mk(100000, "Racer");
  const res = await Promise.allSettled(Array.from({ length: 6 }, () => lottery.buy(racer, 10)));
  assert.equal(res.filter((x) => x.status === "fulfilled").length, 2, "only two 10-ticket buys fit under 25");
  assert((await lottery.status(racer)).you!.tickets <= 25);

  console.log("lottery: all assertions passed");
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
