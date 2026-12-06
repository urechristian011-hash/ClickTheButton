// Needs a database: DATABASE_URL=postgres://… npx tsx tests/wall/service.db.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { createWall } from "@/lib/wall/service";
import type { WallDb } from "@/lib/wall/service";
import { WALL, decayPrice, wallPrice } from "@/lib/wall/rules";

let now = Date.now();
const wall = createWall(db as unknown as WallDb, { clock: () => now });
const clicks = async (id: string) => Number((await db.execute<{ c: number }>(sql`select clicks as c from players where id=${id}`)).rows[0].c);
const total = async () => Number((await db.execute<{ c: string }>(sql`select sum(clicks)::text as c from players`)).rows[0].c);
const fails = async (p: Promise<unknown>, re: RegExp) => { try { await p; } catch (e) { assert(re.test((e as Error).message), `expected ${re}, got ${(e as Error).message}`); return; } assert.fail("should have thrown"); };
const block = (x0: number, y0: number, w: number, h: number) => Array.from({ length: w * h }, (_, i) => ({ x: x0 + (i % w), y: y0 + Math.floor(i / w) }));

async function main() {
  assert(await ensureSchema());
  await db.execute(sql`truncate pixel_wall, players cascade`);
  await db.execute(sql`update wall_state set price = null, last_buy_ms = ${now}`);
  const mk = async (c = 100000) => { const id = randomUUID(); await db.execute(sql`insert into players (id,name,name_key,secret,clicks) values (${id},${"p" + id.slice(0, 6)},${"k" + id},${randomUUID()},${c})`); return id; };
  const [a, b, poor] = [await mk(), await mk(), await mk(20)];

  let v = await wall.view(a, null); assert.equal(v.claimed, 0); assert.equal(v.price, 5); assert.equal(v.w, 200); assert.equal(v.h, 120); assert(v.full);
  // first square costs the base price
  let r = await wall.paint(a, [{ x: 0, y: 0 }], 3); assert.equal(r.cost, 5); assert.equal(r.claimed, 1);
  // a 4x3 block of unclaimed squares: price steps up as the wall fills (12 squares → 10×5 + 2×6)... starting from 1 claimed
  const before = await clicks(a);
  r = await wall.paint(a, block(10, 10, 4, 3), 4); assert.equal(r.cost, 5 * 9 + 6 * 3); assert.equal(r.claimed, 13); assert.equal(await clicks(a), before - r.cost);
  assert.equal(r.price, wallPrice(13));
  // someone else takes over a square: same price, 80% to the old owner, 20% burned, claimed count unchanged
  const aBefore = await clicks(a), bBefore = await clicks(b), t0 = await total();
  r = await wall.paint(b, [{ x: 0, y: 0 }], 9); assert.equal(r.cost, wallPrice(13)); assert.equal(r.paid, Math.floor(r.cost * 0.8)); assert.equal(r.claimed, 13);
  assert.equal(await clicks(b), bBefore - r.cost); assert.equal(await clicks(a), aBefore + r.paid); assert.equal(await total(), t0 - (r.cost - r.paid));
  // recolour my own square for 1
  r = await wall.paint(b, [{ x: 0, y: 0 }], 2); assert.equal(r.cost, WALL.recolorCost);
  // delta views
  v = await wall.view(a, null); assert.equal(v.cells.length, 13); assert.equal(v.claimed, 13); assert.equal(v.you.squares, 12); assert.equal(v.top[0].squares, 12);
  const mark = Date.now() - 1; await new Promise((x) => setTimeout(x, 30));
  await wall.paint(a, [{ x: 150, y: 90 }], 7);
  const d = await wall.view(a, mark); assert(!d.full); assert.equal(d.cells.length, 1); assert.equal(d.cells[0][0], 90 * 200 + 150); assert.equal(d.cells[0][2], 7); assert.equal(d.owners[0].id, a);
  // validation, all-or-nothing, funds
  await fails(wall.paint(a, [{ x: 200, y: 0 }], 1), /off the wall/); await fails(wall.paint(a, [{ x: 0, y: 120 }], 1), /off the wall/);
  await fails(wall.paint(a, [{ x: 1, y: 1 }], 99), /colour/); await fails(wall.paint(a, [], 1), /Pick between/); await fails(wall.paint(a, block(0, 20, 20, 16), 1), /at most/);
  const c0 = await clicks(poor); await fails(wall.paint(poor, block(50, 50, 5, 5), 1), /enough/); assert.equal(await clicks(poor), c0);
  assert.equal((await wall.view(poor, null)).claimed, 14, "failed purchase left no squares behind");
  // a stampede on one square conserves money (only the 20% burn leaves the economy) and ends with exactly one owner
  const t1 = await total();
  const rs = await Promise.all([a, b, a, b, a, b, a, b].map((p) => wall.paint(p, [{ x: 100, y: 60 }], 5).catch((e) => e as Error)));
  const ok = rs.filter((x): x is Awaited<ReturnType<typeof wall.paint>> => !(x instanceof Error));
  assert(ok.length >= 7); const burned = ok.reduce((s, x) => s + (x.cost - x.paid), 0);
  assert.equal(await total(), t1 - burned); assert.equal((await db.execute<{ n: number }>(sql`select count(*)::int as n from pixel_wall where x=100 and y=60`)).rows[0].n, 1);
  // two overlapping big batches at once must not deadlock
  await Promise.all([wall.paint(a, block(20, 20, 15, 10), 1), wall.paint(b, block(25, 22, 15, 10), 2)]);
  assert.equal((await db.execute<{ n: number }>(sql`select count(*)::int as n from players where clicks < 0`)).rows[0].n, 0);
  // idle price drop: a purchase does not reset it, it only pauses the fall for an hour and adds the normal rise
  await db.execute(sql`truncate pixel_wall`);
  await db.execute(sql`update wall_state set price = null`);
  const H = 3_600_000;
  const buyer = await mk();
  await wall.paint(buyer, block(0, 0, 20, 10), 2); // 200 squares claimed
  v = await wall.view(buyer, null); const full = wallPrice(200); assert.equal(v.price, full); assert.equal(v.lastBuyAt, now);
  now += H - 1000; assert.equal((await wall.view(buyer, null)).price, full, "nothing yet inside the first hour");
  now += 1000 + 2 * H; // 3 quiet hours
  v = await wall.view(buyer, null); const low = decayPrice(full, 3 * H); assert.equal(v.price, low); assert(low < full);
  // a recolour of your own square isn't a purchase: the price keeps falling
  await wall.paint(buyer, [{ x: 0, y: 0 }], 5);
  assert.equal((await wall.view(buyer, null)).price, low);
  // buying one square charges the dropped price and does NOT bring back the full price
  const cb0 = await clicks(buyer);
  r = await wall.paint(buyer, [{ x: 50, y: 50 }], 1);
  assert.equal(r.cost, low); assert.equal(await clicks(buyer), cb0 - r.cost);
  assert.equal(r.price, low, "201 claimed: not a multiple of 10, so no rise yet");
  v = await wall.view(buyer, null); assert.equal(v.price, low); assert.equal(v.lastBuyAt, now);
  // the fall is paused for an hour after a purchase, then resumes
  now += H - 1; assert.equal((await wall.view(buyer, null)).price, low);
  now += 1; assert.equal((await wall.view(buyer, null)).price, decayPrice(low, H));
  // a batch rises by the normal amount from the fallen price: the 210th claimed square lifts it by 1
  const base = decayPrice(low, H);
  const sq = Array.from({ length: 10 }, (_, i) => ({ x: 60 + i, y: 60 }));
  r = await wall.paint(buyer, sq, 3);
  assert.equal(r.claimed, 211); assert.equal(r.cost, 9 * base + (base + 1), "claiming the 210th square lifts the price by 1 for the 10th square of the batch");
  assert.equal(r.price, base + 1, "…and it stays one higher afterwards");
  // taking over someone's square costs the current price and also pauses the fall, without raising it
  const taker = await mk();
  now += 5 * H; const dropped = decayPrice(base + 1, 5 * H); assert.equal((await wall.view(taker, null)).price, dropped);
  r = await wall.paint(taker, [{ x: 50, y: 50 }], 1); assert.equal(r.cost, dropped);
  assert.equal((await wall.view(taker, null)).price, dropped, "the takeover keeps the fallen price");
  // a very long quiet spell bottoms out at 1 click
  now += 1000 * H; assert.equal((await wall.view(taker, null)).price, 1);
  // buying from the floor rises normally from 1
  r = await wall.paint(taker, [{ x: 90, y: 90 }], 1); assert.equal(r.cost, 1);

  console.log("wall service: all assertions passed");
}
main().then(() => pool.end(), (e) => { console.error(e); pool.end(); process.exit(1); });
