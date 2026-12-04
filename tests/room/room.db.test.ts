// Needs a database: DATABASE_URL=postgres://… npx tsx tests/room/room.db.test.ts
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { createRoomRelay } from "@/lib/room/service";

const relay = createRoomRelay(db as never);
const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002";
const fails = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e) { assert(re.test((e as Error).message), `expected ${re}, got ${(e as Error).message}`); if (status) assert.equal((e as { status: number }).status, status); return; } assert.fail("should have thrown"); };

async function main() {
  assert(await ensureSchema());
  await db.execute(sql`truncate room_peers`);

  // alone in a room: nobody else
  let r = await relay.sync({ room: "duel-x", peer: A, patch: { q: "search", want: null } });
  assert.deepEqual(r.peers, []);
  // B joins and sees A's presence; A then sees B
  r = await relay.sync({ room: "duel-x", peer: B, patch: { q: "search" } });
  assert.equal(r.peers.length, 1); assert.equal(r.peers[0].peer, A); assert.deepEqual(r.peers[0].presence, { q: "search", want: null });
  r = await relay.sync({ room: "duel-x", peer: A, patch: { want: B } });
  assert.equal(r.peers[0].peer, B); assert.deepEqual(r.peers[0].presence, { q: "search" });
  // patches merge: A's q survives a want-only update, null clears a value
  r = await relay.sync({ room: "duel-x", peer: B });
  assert.deepEqual(r.peers[0].presence, { q: "search", want: B });
  await relay.sync({ room: "duel-x", peer: A, patch: { want: null, x: 5 } });
  r = await relay.sync({ room: "duel-x", peer: B, patch: {} });
  assert.deepEqual(r.peers[0].presence, { q: "search", want: null, x: 5 });
  // rooms are separate
  r = await relay.sync({ room: "other", peer: B, patch: {} }); assert.deepEqual(r.peers, []);
  // stale peers drop out of the list; leaving removes you straight away
  await db.execute(sql`update room_peers set updated_at = now() - interval '20 seconds' where room='duel-x' and peer=${A}`);
  r = await relay.sync({ room: "duel-x", peer: B, patch: {}, ttl: 5 }); assert.deepEqual(r.peers, []);
  await relay.sync({ room: "duel-x", peer: A, patch: {} });
  await relay.sync({ room: "duel-x", peer: A, leave: true });
  r = await relay.sync({ room: "duel-x", peer: B, patch: {} }); assert.deepEqual(r.peers, []);

  // validation
  await fails(relay.sync({ room: "bad room!", peer: A }), /Bad room/);
  await fails(relay.sync({ room: "ok", peer: "x" }), /Bad room/);
  await fails(relay.sync({ room: "ok", peer: A, patch: [1] }), /Bad presence/);
  await fails(relay.sync({ room: "ok", peer: A, patch: { big: "x".repeat(4000) } }), /too large/, 413);
  // at most 8 players per room; existing ones keep working
  for (let i = 0; i < 8; i++) await relay.sync({ room: "crowd", peer: `cccccccc-0000-4000-8000-00000000000${i}`, patch: {} });
  await fails(relay.sync({ room: "crowd", peer: "dddddddd-0000-4000-8000-000000000000", patch: {} }), /full/, 429);
  await relay.sync({ room: "crowd", peer: "cccccccc-0000-4000-8000-000000000003", patch: { still: "in" } });
  console.log("room relay: all assertions passed");
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
