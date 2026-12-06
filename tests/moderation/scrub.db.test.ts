// Needs a database: DATABASE_URL=postgres://… npx tsx tests/moderation/scrub.db.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { VERSION } from "@/lib/moderation/filter";
import { scrubPast, type ScrubDb } from "@/lib/moderation/scrub";
import { cleanNote } from "@/lib/transfers/rules";
import { createSupport } from "@/lib/support/service";

const r13 = (s: string) => s.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97));
const F = r13("shpx"), S = r13("fuvg"), B = r13("ovgpu");
const mk = async (name: string) => { const id = randomUUID(); await db.execute(sql`insert into players (id,name,name_key,secret,clicks) values (${id},${name},${randomUUID()},${randomUUID()},0)`); return id; };
const name = async (id: string) => String((await db.execute<{ n: string }>(sql`select name as n from players where id=${id}`)).rows[0].n);

async function main() {
  assert(await ensureSchema());
  await db.execute(sql`truncate players, clubs, click_transfers, admin_inbox, admin_messages, moderation_state cascade`);
  const d = db as unknown as ScrubDb;

  // incoming text is filtered on the way in
  assert.equal(cleanNote(`thanks, you are ${F.split("").join(" ")}ing great`).includes("f u c k"), false);
  assert.match(cleanNote(`hi ${F}`), /^hi \*{4}$/);
  assert.equal(cleanNote("enjoy the clicks!"), "enjoy the clicks!");
  const ann = await mk("Ann");
  const support = createSupport(db as never);
  await support.send({ id: ann }, `you ${S.toUpperCase()} at this`);
  assert.equal(String((await db.execute<{ b: string }>(sql`select body as b from admin_inbox`)).rows[0].b), `you ${"*".repeat(S.length)} at this`);

  // old data written before the filter existed
  const loginKey = "keep-me-" + randomUUID();
  const [bad, disguised, good] = [await mk(`${F}er9`), await mk(B.split("").join(".") + "x"), await mk("Nice Person")];
  await db.execute(sql`update players set name_key = ${loginKey} where id = ${bad}`);
  await db.execute(sql`insert into clubs (name, name_key, owner_id) values (${"The " + S + "s"}, ${"the " + S + "s"}, ${bad}), ('Nice Club', 'nice club', ${good})`);
  await db.execute(sql`insert into click_transfers (from_id, to_id, amount, note) values (${good}, ${ann}, 10, ${"you " + F.split("").join(" ")}), (${good}, ${ann}, 10, 'thank you!'), (${good}, ${ann}, 10, '')`);
  await db.execute(sql`insert into admin_inbox (sender_id, body) values (${ann}, ${"p l e a s e " + B + " help"}), (${ann}, 'a normal question')`);

  const report = await scrubPast(d);
  assert.deepEqual(report, { version: VERSION, players: 2, clubs: 1, notes: 1, support: 1 });
  assert.match(await name(bad), /^Player\d{4}$/); assert.match(await name(disguised), /^Player\d{4}$/);
  assert.equal(await name(good), "Nice Person"); assert.equal(await name(ann), "Ann");
  assert.deepEqual((await db.execute<{ n: string }>(sql`select name as n from clubs order by name`)).rows.map((r) => r.n).filter((n) => n === "Nice Club").length, 1);
  assert((await db.execute<{ n: string }>(sql`select name as n from clubs`)).rows.some((r) => /^Club \d{4}$/.test(String(r.n))));
  const notes = (await db.execute<{ n: string }>(sql`select note as n from click_transfers order by amount, note`)).rows.map((r) => String(r.n));
  assert(notes.includes("thank you!")); assert(notes.includes("")); assert(!notes.some((n) => n.includes("f u c k")));
  assert(!String((await db.execute<{ b: string }>(sql`select string_agg(body, '|') as b from admin_inbox`)).rows[0].b).includes(B));
  // login names are untouched so nobody is locked out, and renamed players are told
  assert.equal((await db.execute(sql`select 1 from players where id = ${bad} and name_key = ${loginKey}`)).rows.length, 1);
  const msg = (await db.execute<{ body: string; from_name: string }>(sql`select body, from_name from admin_messages where recipient_id=${bad}`)).rows;
  assert.equal(msg.length, 1); assert.equal(msg[0].from_name, "Moderation"); assert.match(msg[0].body, /changed to Player\d{4}/);

  // runs once per filter version; a newer version scrubs the past again
  assert.equal(await scrubPast(d), null);
  await db.execute(sql`update moderation_state set version = ${VERSION - 1}`);
  await db.execute(sql`update click_transfers set note = ${"again " + F} where amount = 10 and note = 'thank you!'`);
  const again = await scrubPast(d);
  assert.deepEqual(again && [again.players, again.clubs, again.notes, again.support], [0, 0, 1, 0]);
  console.log("moderation scrub: all assertions passed");
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => pool.end());
