import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { createGameRewards } from "@/lib/games/service";
import type { RewardDb } from "@/lib/games/service";

let clock = Date.now();
const rewards = createGameRewards(db as unknown as RewardDb, () => clock);

async function main() {
  assert(await ensureSchema(), "ensureSchema");
  const id = randomUUID();
  const name = `gr-${id.slice(0, 6)}`;
  await db.execute(sql`insert into players (id,name,name_key,secret,clicks) values (${id},${name},${name},${randomUUID()},100)`);

  const a = await rewards.claim(id, "dusk-duel", "round");
  assert.equal(a.granted, 50); assert.equal(a.balance, 150);
  const b = await rewards.claim(id, "dusk-duel", "round");
  assert.equal(b.granted, 0); assert.equal(b.reason, "too_fast"); assert.equal(b.balance, 150);
  clock += 9000;
  const c = await rewards.claim(id, "dusk-duel", "match");
  assert.equal(c.granted, 1000); assert.equal(c.balance, 1150);

  // concurrent claims can't beat the spacing rule
  clock += 60000;
  const burst = await Promise.all(Array.from({ length: 8 }, () => rewards.claim(id, "dustline-tanks", "kill")));
  assert.equal(burst.filter((r) => r.granted > 0).length, 1, "only one of a simultaneous burst pays");
  const bal = Number((await db.execute<{ clicks: number }>(sql`select clicks from players where id=${id}`)).rows[0].clicks);
  assert.equal(bal, 1250);

  const bad = await rewards.claim(id, "dusk-duel", "kill");
  assert.equal(bad.granted, 0); assert.equal(bad.reason, "unknown");
  console.log("games rewards db: all assertions passed");
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
