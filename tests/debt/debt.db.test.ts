// Needs a database: DATABASE_URL=postgres://… npx tsx tests/debt/debt.db.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { createDebtLottery } from "@/lib/debt/service";
import type { DebtDb } from "@/lib/debt/service";
import { CHORES, CHORE_GAP_MS, MAX_TAKE, TAKE_AMOUNT } from "@/lib/debt/rules";
import { nextDrawAt } from "@/lib/lottery/rules";

let now = Date.UTC(2026, 11, 2, 12); // a Wednesday
let pick = 0;
const debt = createDebtLottery(db as unknown as DebtDb, { clock: () => now, rng: { int: () => pick } });
const clicks = async (id: string) => Number((await db.execute<{ c: number }>(sql`select clicks as c from players where id=${id}`)).rows[0].c);
const fails = async (p: Promise<unknown>, re: RegExp) => { try { await p; } catch (e) { assert(re.test((e as Error).message), `expected ${re}, got ${(e as Error).message}`); return; } assert.fail("should have thrown"); };
const mk = async (name: string, c: number, ageDays = 5) => { const id = randomUUID(); await db.execute(sql`insert into players (id,name,name_key,secret,clicks,emoji,created_at) values (${id},${name},${name.toLowerCase()},${randomUUID()},${c},'🙂', now() - (${ageDays} * interval '1 day'))`); return id; };

async function main() {
  assert(await ensureSchema());
  await db.execute(sql`truncate debt_takes, debt_draws, debt_chores, admin_messages, players cascade`);
  const [ann, bob, cy, newbie] = [await mk("Ann", 50), await mk("Bob", 1000), await mk("Cy", 0), await mk("Newbie", 0, 0)];

  let s = await debt.status(ann);
  assert.equal(s.takers, 0); assert.equal(s.you?.canTake, true);
  assert.equal(s.nextDrawAt, nextDrawAt(now));

  // taking: +100 per ticket immediately, as many tickets as you like, not for brand-new accounts
  assert.deepEqual(await debt.take(ann), { balance: 150, taken: TAKE_AMOUNT, tickets: 1 });
  assert.deepEqual(await debt.take(ann, 1), { balance: 250, taken: TAKE_AMOUNT, tickets: 2 }, "a second ticket is fine");
  await fails(debt.take(ann, 0), /between 1 and/);
  await fails(debt.take(ann, MAX_TAKE + 1), /between 1 and/);
  await fails(debt.take(ann, "x"), /between 1 and/);
  await fails(debt.take(newbie), /a day old/);
  assert.deepEqual(await debt.take(bob, 3), { balance: 1300, taken: 300, tickets: 3 });
  await debt.take(cy);
  s = await debt.status(ann);
  assert.equal(s.takers, 3); assert.equal(s.tickets, 6); assert.equal(s.atStake, 600); assert.equal(s.you?.tickets, 2);
  assert.equal(await clicks(ann), 250);

  // nothing happens before the draw time
  assert.equal(await debt.runDueDraws(), 0);

  // draw: tickets are Ann 0-1, Bob 2-4, Cy 5. Roll 1 = Ann's second ticket: she pays everyone's share = 600 -> 350 in debt
  now = nextDrawAt(now) + 60_000; pick = 1;
  assert.equal(await debt.runDueDraws(), 1);
  assert.equal(await debt.runDueDraws(), 0, "a draw is only held once");
  assert.equal(await clicks(ann), -350);
  assert.equal(await clicks(bob), 1300); assert.equal(await clicks(cy), 100);
  const msg = (await db.execute<{ from_name: string; body: string }>(sql`select from_name, body from admin_messages where recipient_id=${ann}`)).rows;
  assert.equal(msg.length, 1); assert.equal(msg[0].from_name, "Debt Collector"); assert.match(msg[0].body, /350 clicks in debt/);
  s = await debt.status(ann);
  assert.equal(s.recent.length, 1); assert.equal(s.recent[0].owed, 600); assert.equal(s.recent[0].balanceAfter, -350);
  assert.equal(s.you?.debt, 350); assert.equal(s.you?.canTake, false); assert.match(s.you?.why ?? "", /debt/);
  assert.equal(s.takers, 0, "a fresh round starts"); assert.equal(s.tickets, 0);

  // debtors can't take more
  await fails(debt.take(ann), /in click debt/);

  // chores: only while in debt, paid in small amounts, never past zero, rate limited
  await fails(debt.chore(bob, "apology"), /not in debt/);
  await fails(debt.chore(ann, "nope"), /Unknown chore/);
  await fails(debt.chore(ann, "coin"), /Unknown chore/);
  await fails(debt.chore(ann, "plank"), /Unknown chore/);
  assert.equal(CHORES.length, 1); assert.equal(CHORES[0].relief, 500);
  await db.execute(sql`update players set clicks = -1200 where id = ${ann}`);
  let r = await debt.chore(ann, "apology");
  assert.deepEqual(r, { balance: -700, relief: 500, debt: 700 });
  await fails(debt.chore(ann, "apology"), /still checking/);
  await db.execute(sql`update debt_chores set last_at = now() - interval '1 minute'`);
  await debt.chore(ann, "apology");
  await db.execute(sql`update debt_chores set last_at = now() - interval '1 minute'`);
  r = await debt.chore(ann, "apology");
  assert.deepEqual(r, { balance: 0, relief: 200, debt: 0 }, "relief stops at zero");
  assert.equal(await clicks(ann), 0);
  await fails(debt.chore(ann, "apology"), /not in debt/);

  // the money supply: takers were given 300 and the loser paid 300 back
  const total = Number((await db.execute<{ t: string }>(sql`select sum(clicks)::text as t from players`)).rows[0].t);
  assert.equal(total, 0 + 1300 + 100, "Ann 0 (debt worked off), Bob 1,300, Cy 100: the draw itself moved clicks between players without creating any");

  // free again; a huge pile of tickets raises the odds, and the draw can pick someone who can afford it
  assert.equal((await debt.take(ann)).balance, 100);
  await debt.take(bob, 2);
  now = nextDrawAt(now) + 1000; pick = 1; // tickets: Ann 0, Bob 1-2
  await debt.runDueDraws();
  assert.equal(await clicks(bob), 1300 + 200 - 300);
  assert.equal(await clicks(ann), 100);
  assert.match(((await db.execute<{ body: string }>(sql`select body from admin_messages where recipient_id=${bob}`)).rows[0]).body, /You had enough to cover it/);

  // the same cap of 25 tickets per draw applies here, split however you like
  assert.equal(MAX_TAKE, 25);
  const greedy = await mk("Greedy", 0);
  await debt.take(greedy, 20);
  await fails(debt.take(greedy, 6), /at most 25 tickets per draw.*20.*5 more/);
  assert.equal(await clicks(greedy), 2000, "a refused take gives nothing");
  await debt.take(greedy, 5);
  await fails(debt.take(greedy, 1), /already hold the most tickets/);
  const racer = await mk("Racer", 0);
  const settled = await Promise.allSettled(Array.from({ length: 6 }, () => debt.take(racer, 10)));
  assert.equal(settled.filter((x) => x.status === "fulfilled").length, 2);
  assert((await clicks(racer)) <= 2500);

  // balances past 32 bits are fine
  await db.execute(sql`update players set clicks = 3000000000 where id = ${bob}`);
  assert.equal(await clicks(bob), 3000000000);
  console.log("debt: all assertions passed");
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => pool.end());
