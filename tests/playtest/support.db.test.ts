// Needs a database: DATABASE_URL=postgres://… npx tsx tests/playtest/support.db.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { createSupport } from "@/lib/support/service";
import type { Executor } from "@/lib/support/service";
import { MAX_SUPPORT_LENGTH, SUPPORT_PER_HOUR } from "@/lib/support/limits";

const s = createSupport(db as unknown as Executor);
const fails = async (p: Promise<unknown>, re: RegExp, status: number) => { try { await p; } catch (e) { assert(re.test((e as Error).message), (e as Error).message); assert.equal((e as { status: number }).status, status); return; } assert.fail("should have thrown"); };

async function main() {
  assert(await ensureSchema());
  await db.execute(sql`truncate admin_inbox, players cascade`);
  const mk = async (name: string) => { const id = randomUUID(); await db.execute(sql`insert into players (id,name,name_key,secret,clicks,emoji) values (${id},${name},${name.toLowerCase()},${randomUUID()},0,'🙂')`); return id; };
  const [ann, bob] = [await mk("Ann"), await mk("Bob")];

  const r = await s.send({ id: ann }, "  found a bug  ");
  assert.equal(r.left, SUPPORT_PER_HOUR - 1);
  let list = await s.list();
  assert.equal(list.length, 1); assert.equal(list[0].fromName, "Ann"); assert.equal(list[0].body, "found a bug");

  await fails(s.send({ id: ann }, "   "), /Write a message/, 400);
  await fails(s.send({ id: ann }, "x".repeat(MAX_SUPPORT_LENGTH + 1)), /under/, 400);
  await fails(s.send({ id: ann }, 5), /Write a message/, 400);

  // rate limit per player, not global
  for (let i = 1; i < SUPPORT_PER_HOUR; i++) await s.send({ id: ann }, `m${i}`);
  await fails(s.send({ id: ann }, "one too many"), /a lot of messages/, 429);
  await s.send({ id: bob }, "hello from bob");
  assert.equal((await s.list()).length, SUPPORT_PER_HOUR + 1);

  // dismiss hides it for everyone
  list = await s.list();
  await s.dismiss(list[0].id);
  assert.equal((await s.list()).length, SUPPORT_PER_HOUR);
  await s.dismiss(list[0].id); // idempotent
  console.log("support: all assertions passed");
}
main().then(() => pool.end()).catch((e) => { console.error(e); void pool.end(); process.exit(1); });
