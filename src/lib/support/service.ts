import { clean } from "@/lib/moderation/filter";
import { sql } from "drizzle-orm";
import { HttpError } from "@/lib/http-error";

type Row = Record<string, unknown>;
export type Executor = { execute: (query: ReturnType<typeof sql>) => Promise<{ rows: Row[] }> };

import { MAX_SUPPORT_LENGTH, SUPPORT_PER_HOUR } from "./limits";

export type SupportMessage = { id: string; fromId: string; fromName: string; fromEmoji: string; body: string; createdAt: string };

/** Messages from play testers to the admins. Admins read them in the Messages tab and answer with the normal admin message. */
export function createSupport(db: Executor) {
  async function send(player: { id: string }, raw: unknown): Promise<{ left: number }> {
    const body = typeof raw === "string" ? clean(raw.trim()) : "";
    if (!body) throw new HttpError("Write a message first.", 400);
    if (body.length > MAX_SUPPORT_LENGTH) throw new HttpError(`Keep it under ${MAX_SUPPORT_LENGTH} characters.`, 400);
    // one statement, so parallel sends can't slip past the limit
    const ins = await db.execute(sql`
      insert into admin_inbox (sender_id, body)
      select ${player.id}::uuid, ${body}
      where (select count(*) from admin_inbox where sender_id = ${player.id}::uuid and created_at > now() - interval '1 hour') < ${SUPPORT_PER_HOUR}
      returning id`);
    if (!ins.rows[0]) throw new HttpError("You've sent a lot of messages — try again in a little while.", 429);
    const used = await db.execute(sql`select count(*)::int as n from admin_inbox where sender_id = ${player.id}::uuid and created_at > now() - interval '1 hour'`);
    return { left: Math.max(0, SUPPORT_PER_HOUR - Number(used.rows[0]?.n ?? 0)) };
  }

  async function list(): Promise<SupportMessage[]> {
    const res = await db.execute(sql`
      select m.id, m.sender_id, m.body, m.created_at, p.name, p.emoji
      from admin_inbox m join players p on p.id = m.sender_id
      where m.handled_at is null
      order by m.created_at asc
      limit 100`);
    return res.rows.map((r) => ({
      id: String(r.id),
      fromId: String(r.sender_id),
      fromName: String(r.name),
      fromEmoji: String(r.emoji),
      body: String(r.body),
      createdAt: new Date(String(r.created_at)).toISOString(),
    }));
  }

  async function dismiss(id: unknown): Promise<void> {
    if (typeof id !== "string") throw new HttpError("Unknown message.", 400);
    await db.execute(sql`update admin_inbox set handled_at = now() where id = ${id}::uuid and handled_at is null`);
  }

  return { send, list, dismiss };
}
