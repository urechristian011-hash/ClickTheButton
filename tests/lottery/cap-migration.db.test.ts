// Needs a database: DATABASE_URL=postgres://… npx tsx tests/lottery/cap-migration.db.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";

const clicks = async (id: string) => Number((await db.execute<{ c: number }>(sql`select clicks as c from players where id=${id}`)).rows[0].c);
const mk = async (name: string, c: number) => { const id = randomUUID(); await db.execute(sql`insert into players (id,name,name_key,secret,clicks) values (${id},${name},${name.toLowerCase()},${randomUUID()},${c})`); return id; };
const tix = async (table: "lottery_tickets" | "debt_takes", id: string, at: string) => Number((await db.execute<{ n: number }>(sql`select coalesce(sum(qty),0)::int as n from ${sql.raw(table)} where player_id=${id} and draw_at=${at}`)).rows[0].n);

async function main() {
  assert(await ensureSchema());
  await db.execute(sql`truncate lottery_tickets, lottery_draws, debt_takes, debt_draws, admin_messages, players cascade`);
  await db.execute(sql`update lottery_pot set balance = 0 where id = 1`);
  const next = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const [whale, okay, broke, debtor] = [await mk("Whale", 1000), await mk("Okay", 1000), await mk("Broke", 50), await mk("Debtor", 0)];

  // normal lottery: Whale bought 40 tickets over three purchases (4,000 in the pot), Okay exactly 25
  await db.execute(sql`insert into lottery_tickets (player_id, draw_at, qty) values (${whale}, ${next}, 15), (${whale}, ${next}, 15), (${whale}, ${next}, 10), (${okay}, ${next}, 25)`);
  await db.execute(sql`update lottery_pot set balance = 6500 where id = 1`);
  // debt lottery: Broke took 30 (3,000 clicks, spent down to 50), Debtor took 60 then lost it all and is in debt
  await db.execute(sql`insert into debt_takes (player_id, draw_at, amount, qty) values (${broke}, ${next}, 3000, 30), (${debtor}, ${next}, 4000, 40), (${debtor}, ${next}, 2000, 20)`);
  await db.execute(sql`update players set clicks = -500 where id = ${debtor}`);

  assert(await ensureSchema());
  assert.equal(await tix("lottery_tickets", whale, next), 25); assert.equal(await tix("lottery_tickets", okay, next), 25);
  assert.equal(await clicks(whale), 1000 + 1500, "15 excess tickets refunded at 100 each");
  assert.equal(await clicks(okay), 1000, "somebody at the cap is untouched");
  assert.equal(Number((await db.execute<{ b: string }>(sql`select balance as b from lottery_pot where id=1`)).rows[0].b), 5000, "the refund comes out of the pot");
  // the newest purchases are trimmed first: 15 + 10 remain
  assert.deepEqual((await db.execute<{ qty: number }>(sql`select qty from lottery_tickets where player_id=${whale} order by id`)).rows.map((r) => r.qty), [15, 10]);

  assert.equal(await tix("debt_takes", broke, next), 25); assert.equal(await tix("debt_takes", debtor, next), 25);
  assert.equal(await clicks(broke), 0, "5 tickets cancelled: takes back 500 but only the 50 that was left");
  assert.equal(await clicks(debtor), -500, "someone in debt is never pushed deeper");
  assert.equal(Number((await db.execute<{ a: string }>(sql`select sum(amount) as a from debt_takes where player_id=${debtor}`)).rows[0].a), 2500, "amounts match the remaining tickets");
  const msgs = (await db.execute<{ from_name: string; body: string }>(sql`select from_name, body from admin_messages where recipient_id=${whale}`)).rows;
  assert.equal(msgs.length, 1); assert.match(msgs[0].body, /15 were refunded: 1500 clicks/);

  // idempotent: running it again changes nothing
  assert(await ensureSchema());
  assert.equal(await clicks(whale), 2500); assert.equal((await db.execute(sql`select 1 from admin_messages where recipient_id=${whale}`)).rows.length, 1);

  // tickets of draws that have already been held are history and are left alone
  const past = new Date(Date.now() - 86_400_000).toISOString();
  await db.execute(sql`insert into lottery_draws (draw_at, winner_id, winner_name, prize, tickets, entrants) values (${past}, ${whale}, 'Whale', 1, 40, 1)`);
  await db.execute(sql`insert into lottery_tickets (player_id, draw_at, qty) values (${whale}, ${past}, 40)`);
  assert(await ensureSchema());
  assert.equal(await tix("lottery_tickets", whale, past), 40);
  console.log("cap migration: all assertions passed");
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => pool.end());
