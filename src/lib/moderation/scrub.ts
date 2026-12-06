import { randomInt } from "node:crypto";
import { sql } from "drizzle-orm";
import { VERSION, check, clean } from "./filter";

type Row = Record<string, unknown>;
export type ScrubDb = { execute: (query: ReturnType<typeof sql>) => Promise<{ rows: Row[] }> };
export type ScrubReport = { version: number; players: number; clubs: number; notes: number; support: number };

const PAGE = 500;

/**
 * Re-checks everything players have already written and masks what the filter now catches: display names and club
 * names are replaced (the login name is untouched, so nobody is locked out), gift notes and support messages have the
 * offending words starred out. It runs once per filter VERSION, so improving the word lists later scrubs the past
 * again. Returns null when this version has already been done. Safe to re-run: once a text is clean there is nothing left to change.
 */
export async function scrubPast(db: ScrubDb, opts: { force?: boolean } = {}): Promise<ScrubReport | null> {
  {
    const st = await db.execute(sql`select version as v from moderation_state where id = 1`);
    const done = Number(st.rows[0]?.v ?? 0);
    if (!opts.force && done >= VERSION) return null;
    const report: ScrubReport = { version: VERSION, players: 0, clubs: 0, notes: 0, support: 0 };

    // display names
    for (let after = "00000000-0000-0000-0000-000000000000"; ; ) {
      const page = await db.execute(sql`select id, name from players where id > ${after}::uuid order by id limit ${PAGE}`);
      if (!page.rows.length) break;
      for (const r of page.rows) {
        after = String(r.id);
        if (!check(String(r.name)).flagged) continue;
        const fresh = `Player${randomInt(1000, 10000)}`;
        await db.execute(sql`update players set name = ${fresh} where id = ${String(r.id)}::uuid`);
        await db.execute(sql`insert into admin_messages (recipient_id, from_name, body) values (${String(r.id)}::uuid, 'Moderation',
          ${`Your display name contained language that isn't allowed here, so it was changed to ${fresh}. You can still log in with the same name and password as before.`})`);
        report.players++;
      }
    }

    // club names (the unique key is renewed too)
    for (let after = "00000000-0000-0000-0000-000000000000"; ; ) {
      const page = await db.execute(sql`select id, name from clubs where id > ${after}::uuid order by id limit ${PAGE}`);
      if (!page.rows.length) break;
      for (const r of page.rows) {
        after = String(r.id);
        if (!check(String(r.name)).flagged) continue;
        for (let attempt = 0; attempt < 20; attempt++) {
          const fresh = `Club ${randomInt(1000, 10000)}`;
          const res = await db.execute(sql`update clubs set name = ${fresh}, name_key = ${fresh.toLowerCase()} where id = ${String(r.id)}::uuid
            and not exists (select 1 from clubs c2 where c2.name_key = ${fresh.toLowerCase()}) returning id`);
          if (res.rows.length) { report.clubs++; break; }
        }
      }
    }

    // gift notes and messages to the admins: mask the words, keep the rest
    for (let after = "00000000-0000-0000-0000-000000000000"; ; ) {
      const page = await db.execute(sql`select id, note from click_transfers where id > ${after}::uuid and note <> '' order by id limit ${PAGE}`);
      if (!page.rows.length) break;
      for (const r of page.rows) {
        after = String(r.id);
        const was = String(r.note), now = clean(was);
        if (now === was) continue;
        await db.execute(sql`update click_transfers set note = ${now} where id = ${String(r.id)}::uuid`);
        report.notes++;
      }
    }
    for (let after = "00000000-0000-0000-0000-000000000000"; ; ) {
      const page = await db.execute(sql`select id, body from admin_inbox where id > ${after}::uuid order by id limit ${PAGE}`);
      if (!page.rows.length) break;
      for (const r of page.rows) {
        after = String(r.id);
        const was = String(r.body), now = clean(was);
        if (now === was) continue;
        await db.execute(sql`update admin_inbox set body = ${now} where id = ${String(r.id)}::uuid`);
        report.support++;
      }
    }

    await db.execute(sql`insert into moderation_state (id, version) values (1, ${VERSION}) on conflict (id) do update set version = excluded.version`);
    return report;
  }
}
