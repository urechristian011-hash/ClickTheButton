// Needs a database: DATABASE_URL=postgres://… npx tsx tests/wall/clickbonus.db.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { POST } from "@/app/api/clicks/route";

async function main() {
  assert(await ensureSchema());
  await db.execute(sql`truncate pixel_wall, players cascade`);
  const id = randomUUID(), secret = randomUUID();
  await db.execute(sql`insert into players (id,name,name_key,secret,clicks) values (${id},'cb','cb',${secret},0)`);
  const click = async (amount: number) => {
    await db.execute(sql`update players set updated_at = now() - interval '10 seconds' where id=${id}`);
    const res = await POST(new Request("http://x/api/clicks", { method: "POST", body: JSON.stringify({ playerId: id, secret, amount }) }));
    assert.equal(res.status, 200);
    return (await res.json()) as { clicks: number; squares: number; value: number; granted: number };
  };

  // no squares: exactly 1 per click
  let r = await click(40); assert.equal(r.clicks, 40); assert.equal(r.squares, 0); assert.equal(r.value, 1);

  // own 250 squares → ×1.25: 40 clicks = 50
  for (let i = 0; i < 250; i += 1) await db.execute(sql`insert into pixel_wall (x,y,owner_id,color,price) values (${i % 200},${Math.floor(i / 200)},${id},1,5)`);
  r = await click(40); assert.equal(r.squares, 250); assert.equal(r.value, 1.25); assert.equal(r.clicks, 90);

  // fractions carry: 1 more square (251) → ×1.251; 4 clicks = 5.004 → +5, carry .004
  await db.execute(sql`insert into pixel_wall (x,y,owner_id,color,price) values (50,50,${id},1,5)`);
  r = await click(4); assert.equal(r.clicks, 95);
  // 250 more single clicks of 0.251 each accumulate the carry: 4 + 250 clicks... check via many small batches
  let total = 95;
  for (let i = 0; i < 20; i += 1) { r = await click(1); total = r.clicks; }
  // 24 clicks total at ×1.251 = 30.024 → 30 whole clicks credited by now (5 + 20×1.251 = 30.02 + carry .004)
  assert.equal(total, 95 + Math.floor(20 * 1.251 + 0.004));

  // someone else's squares do not count for me
  const other = randomUUID();
  await db.execute(sql`insert into players (id,name,name_key,secret) values (${other},'o','o',${randomUUID()})`);
  await db.execute(sql`insert into pixel_wall (x,y,owner_id,color,price) values (60,60,${other},1,5)`);
  r = await click(1); assert.equal(r.squares, 251);
  console.log("click bonus db ok");
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
