import { sql } from "drizzle-orm";
import { HttpError } from "@/lib/http-error";
import { MIN_SEND, cleanNote } from "./rules";

type Executor = { execute<T = Record<string, unknown>>(query: ReturnType<typeof sql>): Promise<{ rows: T[] }> };
export type TransferDb = Executor & { transaction<R>(fn: (tx: Executor) => Promise<R>): Promise<R> };

export type SendResult = { balance: number; sent: number; to: { id: string; name: string; emoji: string }; sentToday: number };
export type TransferRow = { id: string; direction: "sent" | "received"; other: string; emoji: string; amount: number; note: string; at: number };

const fmt = new Intl.NumberFormat("en-US");

export function createTransfers(db: TransferDb) {
  /** Send clicks to another player, found by exact name (any capitalisation) or id. */
  async function send(fromId: string, input: { to?: unknown; toId?: unknown; amount?: unknown; note?: unknown }): Promise<SendResult> {
    const amount = Math.floor(Number(input.amount));
    if (!Number.isFinite(amount) || amount < MIN_SEND) throw new HttpError(`Send at least ${MIN_SEND} clicks.`);
    const note = cleanNote(input.note);
    const toName = typeof input.to === "string" ? input.to.trim() : "";
    const toId = typeof input.toId === "string" ? input.toId : "";
    if (!toName && !toId) throw new HttpError("Who are you sending to?");

    return db.transaction(async (tx) => {
      const target = (
        await tx.execute<{ id: string; name: string; emoji: string }>(
          toId
            ? sql`select id, name, emoji from players where id = ${toId}`
            : sql`select id, name, emoji from players where name_key = ${toName.toLowerCase()}`,
        )
      ).rows[0];
      if (!target) throw new HttpError("No player with that name.", 404);
      if (target.id === fromId) throw new HttpError("You can't send clicks to yourself.");

      // lock both rows in a fixed order so two people paying each other can't deadlock
      const ids = [fromId, target.id].sort();
      const locked = await tx.execute<{ id: string; name: string }>(sql`select id, name from players where id in (${ids[0]}, ${ids[1]}) order by id for update`);
      const sender = locked.rows.find((r) => r.id === fromId);
      if (!sender) throw new HttpError("Unknown player.", 401);

      const sentToday = Number(
        (await tx.execute<{ n: number | string }>(sql`select coalesce(sum(amount), 0)::bigint as n from click_transfers where from_id = ${fromId} and created_at > now() - interval '24 hours'`)).rows[0]?.n ?? 0,
      );
      const paid = await tx.execute<{ clicks: number | string }>(sql`update players set clicks = clicks - ${amount} where id = ${fromId} and clicks >= ${amount} returning clicks`);
      if (!paid.rows[0]) throw new HttpError("Not enough clicks.");
      await tx.execute(sql`update players set clicks = clicks + ${amount} where id = ${target.id}`);
      await tx.execute(sql`insert into click_transfers (from_id, to_id, amount, note) values (${fromId}, ${target.id}, ${amount}, ${note})`);
      // the receiver finds it in their inbox
      await tx.execute(sql`
        insert into admin_messages (recipient_id, from_name, body)
        values (${target.id}, ${sender.name}, ${`🎁 sent you ${fmt.format(amount)} clicks${note ? `: “${note}”` : "."}`})`);
      return {
        balance: Number(paid.rows[0].clicks),
        sent: amount,
        to: { id: target.id, name: target.name, emoji: target.emoji },
        sentToday: sentToday + amount,
      };
    });
  }

  /** Your last 20 gifts, both ways. */
  async function history(playerId: string): Promise<{ transfers: TransferRow[]; sentToday: number }> {
    const rows = await db.execute<{ id: string; from_id: string; amount: number | string; note: string; t: string; fname: string | null; femoji: string | null; tname: string | null; temoji: string | null }>(sql`
      select x.id, x.from_id, x.amount, x.note, (extract(epoch from x.created_at) * 1000)::bigint as t,
             f.name as fname, f.emoji as femoji, p.name as tname, p.emoji as temoji
      from click_transfers x
      left join players f on f.id = x.from_id
      left join players p on p.id = x.to_id
      where x.from_id = ${playerId} or x.to_id = ${playerId}
      order by x.created_at desc limit 20`);
    const sentToday = Number(
      (await db.execute<{ n: number | string }>(sql`select coalesce(sum(amount), 0)::bigint as n from click_transfers where from_id = ${playerId} and created_at > now() - interval '24 hours'`)).rows[0]?.n ?? 0,
    );
    return {
      transfers: rows.rows.map((r) => {
        const sent = r.from_id === playerId;
        return { id: r.id, direction: sent ? "sent" : "received", other: (sent ? r.tname : r.fname) ?? "a deleted player", emoji: (sent ? r.temoji : r.femoji) ?? "", amount: Number(r.amount), note: r.note, at: Number(r.t) };
      }),
      sentToday,
    };
  }

  return { send, history };
}
