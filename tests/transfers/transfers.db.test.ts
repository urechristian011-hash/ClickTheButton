// Needs a database: DATABASE_URL=postgres://… npx tsx tests/transfers/transfers.db.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { createTransfers } from "@/lib/transfers/service";
import type { TransferDb } from "@/lib/transfers/service";

const t = createTransfers(db as unknown as TransferDb);
const clicks = async (id: string) => Number((await db.execute<{ c: number }>(sql`select clicks as c from players where id=${id}`)).rows[0].c);
const total = async () => Number((await db.execute<{ c: string }>(sql`select sum(clicks)::text as c from players`)).rows[0].c);
const fails = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e) { assert(re.test((e as Error).message), `expected ${re}, got ${(e as Error).message}`); if (status) assert.equal((e as { status: number }).status, status); return; } assert.fail("should have thrown"); };

async function main() {
  assert(await ensureSchema());
  await db.execute(sql`truncate click_transfers, admin_messages, players cascade`);
  const mk = async (name: string, c: number) => { const id = randomUUID(); await db.execute(sql`insert into players (id,name,name_key,secret,clicks,emoji) values (${id},${name},${name.toLowerCase()},${randomUUID()},${c},'🙂')`); return id; };
  const [ann, bob] = [await mk("Ann", 20000), await mk("Bob", 50)];
  const t0 = await total();

  // happy path: by name (any capitalisation), money moves, nothing is created or lost
  let r = await t.send(ann, { to: "  bOb ", amount: 250, note: "have fun" });
  assert.equal(r.sent, 250); assert.equal(r.balance, 19750); assert.equal(r.to.name, "Bob");
  assert.equal(await clicks(ann), 19750); assert.equal(await clicks(bob), 300); assert.equal(await total(), t0);
  // the receiver gets a message in their inbox
  const msg = (await db.execute<{ from_name: string; body: string }>(sql`select from_name, body from admin_messages where recipient_id=${bob}`)).rows;
  assert.equal(msg.length, 1); assert.equal(msg[0].from_name, "Ann"); assert.match(msg[0].body, /250 clicks.*have fun/);
  // by id works too
  r = await t.send(ann, { toId: bob, amount: 10 }); assert.equal(await clicks(bob), 310);

  // refusals
  await fails(t.send(ann, { to: "Ann", amount: 10 }), /yourself/);
  await fails(t.send(ann, { to: "Nobody", amount: 10 }), /No player/, 404);
  await fails(t.send(ann, { amount: 10 }), /Who/);
  await fails(t.send(ann, { to: "Bob", amount: 9 }), /at least 10/);
  await fails(t.send(ann, { to: "Bob", amount: "x" }), /at least 10/);
  await fails(t.send(bob, { to: "Ann", amount: 5000 }), /Not enough clicks/);
  assert.equal(await clicks(bob), 310); assert.equal(await clicks(ann), 19740);

  // no maximum gift and no daily cap: send far more than the old 5,000 / 10,000 limits, even everything you have
  await t.send(ann, { to: "Bob", amount: 5001 });
  await t.send(ann, { to: "Bob", amount: 10000 });
  r = await t.send(ann, { to: "Bob", amount: 4739 });
  assert.equal(r.balance, 0, "all of it");
  assert.equal(await total(), t0);
  await db.execute(sql`update click_transfers set created_at = now() - interval '25 hours'`);
  await db.execute(sql`update players set clicks = 20 where id = ${ann}`);
  r = await t.send(ann, { to: "Bob", amount: 10 }); assert.equal(r.sentToday, 10);

  // history, both directions
  const h = await t.history(bob);
  assert.equal(h.transfers[0].direction, "received"); assert.equal(h.transfers[0].other, "Ann"); assert.equal(h.sentToday, 0);
  const ha = await t.history(ann); assert.equal(ha.transfers[0].direction, "sent"); assert.equal(ha.transfers[0].other, "Bob"); assert.equal(ha.sentToday, 10);

  // two people paying each other at once never deadlock or lose clicks
  await db.execute(sql`truncate click_transfers`);
  await db.execute(sql`update players set clicks = clicks + 500 where id in (${ann}, ${bob})`); // enough that order can't matter
  const before = await total();
  await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? t.send(ann, { to: "Bob", amount: 10 }) : t.send(bob, { to: "Ann", amount: 10 }))));
  assert.equal(await total(), before);
  // amounts beyond 32 bits work end to end
  await db.execute(sql`update players set clicks = 5000000000 where id = ${ann}`);
  r = await t.send(ann, { to: "Bob", amount: 2500000000 });
  assert.equal(r.sent, 2500000000); assert.equal(r.balance, 2500000000);

  console.log("transfers: all assertions passed");
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
