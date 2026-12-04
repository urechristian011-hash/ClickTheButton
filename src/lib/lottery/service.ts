import { sql } from "drizzle-orm";
import { cryptoRng } from "@/lib/casino/rng";
import { MAX_BUY, TICKET_PRICE, nextDrawAt, pickWinner } from "./rules";

type Executor = { execute<T = Record<string, unknown>>(query: ReturnType<typeof sql>): Promise<{ rows: T[] }> };
export type LotteryDb = Executor & { transaction<R>(fn: (tx: Executor) => Promise<R>): Promise<R> };

export class LotteryError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export type LotteryStatus = {
  ticketPrice: number;
  /** What the winner would take home right now. */
  pot: number;
  nextDrawAt: number;
  /** Tickets sold for the next draw, and how many different people hold them. */
  tickets: number;
  entrants: number;
  you: { tickets: number } | null;
  recent: { drawAt: number; winnerId: string | null; winnerName: string; winnerEmoji: string; prize: number; tickets: number; entrants: number }[];
  serverNow: number;
};

type Options = { rng?: { int(maxExclusive: number): number }; clock?: () => number };
const at = (ms: number) => sql`to_timestamp(${ms}::double precision / 1000)`;

export function createLottery(db: LotteryDb, options: Options = {}) {
  const rng = options.rng ?? cryptoRng;
  const clock = options.clock ?? (() => Date.now());

  /** Holds a draw for every past draw time that has tickets and no result yet. Safe to call any time, from anywhere. */
  async function runDueDraws(): Promise<number> {
    const now = clock();
    const due = await db.execute<{ t: string }>(sql`
      select distinct (extract(epoch from t.draw_at) * 1000)::bigint as t
      from lottery_tickets t
      where t.draw_at <= ${at(now)}
        and not exists (select 1 from lottery_draws d where d.draw_at = t.draw_at)
      order by 1`);
    let held = 0;
    for (const row of due.rows) {
      const drawMs = Number(row.t);
      held += await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('lottery-draw'))`);
        const done = await tx.execute(sql`select 1 from lottery_draws where draw_at = ${at(drawMs)}`);
        if (done.rows.length) return 0;
        const entries = (
          await tx.execute<{ player_id: string; qty: number | string }>(
            sql`select player_id, sum(qty)::int as qty from lottery_tickets where draw_at = ${at(drawMs)} group by player_id order by min(id)`,
          )
        ).rows.map((r) => ({ playerId: r.player_id, qty: Number(r.qty) }));
        const total = entries.reduce((n, e) => n + e.qty, 0);
        if (total === 0) return 0;
        const winnerId = pickWinner(entries, rng.int(total));
        if (!winnerId) return 0;
        // lock order everywhere: players first, then the pot
        const winner = (await tx.execute<{ name: string; emoji: string }>(sql`select name, emoji from players where id = ${winnerId} for update`)).rows[0];
        const pot = Number((await tx.execute<{ balance: number | string }>(sql`select balance from lottery_pot where id = 1 for update`)).rows[0]?.balance ?? 0);
        // tickets already sold for the NEXT draw stay in the pot for that draw
        const later = Number(
          (await tx.execute<{ n: number | string }>(sql`select coalesce(sum(qty), 0)::int as n from lottery_tickets where draw_at > ${at(drawMs)}`)).rows[0]?.n ?? 0,
        );
        const prize = Math.max(0, pot - later * TICKET_PRICE);
        await tx.execute(sql`update players set clicks = clicks + ${prize} where id = ${winnerId}`);
        await tx.execute(sql`update lottery_pot set balance = balance - ${prize} where id = 1`);
        await tx.execute(sql`
          insert into lottery_draws (draw_at, winner_id, winner_name, winner_emoji, prize, tickets, entrants)
          values (${at(drawMs)}, ${winnerId}, ${winner?.name ?? "Someone"}, ${winner?.emoji ?? ""}, ${prize}, ${total}, ${entries.length})`);
        return 1;
      });
    }
    return held;
  }

  async function status(playerId: string | null): Promise<LotteryStatus> {
    await runDueDraws();
    const now = clock();
    const next = nextDrawAt(now);
    const [pot, sold, mine, recent] = await Promise.all([
      db.execute<{ balance: number | string }>(sql`select balance from lottery_pot where id = 1`),
      db.execute<{ tickets: number | string; entrants: number | string }>(
        sql`select coalesce(sum(qty), 0)::int as tickets, count(distinct player_id)::int as entrants from lottery_tickets where draw_at = ${at(next)}`,
      ),
      playerId
        ? db.execute<{ n: number | string }>(sql`select coalesce(sum(qty), 0)::int as n from lottery_tickets where draw_at = ${at(next)} and player_id = ${playerId}`)
        : Promise.resolve({ rows: [] as { n: number | string }[] }),
      db.execute<{ t: string; winner_id: string | null; winner_name: string; winner_emoji: string; prize: number | string; tickets: number; entrants: number }>(sql`
        select (extract(epoch from draw_at) * 1000)::bigint as t, winner_id, winner_name, winner_emoji, prize, tickets, entrants
        from lottery_draws order by draw_at desc limit 10`),
    ]);
    return {
      ticketPrice: TICKET_PRICE,
      pot: Number(pot.rows[0]?.balance ?? 0),
      nextDrawAt: next,
      tickets: Number(sold.rows[0]?.tickets ?? 0),
      entrants: Number(sold.rows[0]?.entrants ?? 0),
      you: playerId ? { tickets: Number(mine.rows[0]?.n ?? 0) } : null,
      recent: recent.rows.map((r) => ({
        drawAt: Number(r.t),
        winnerId: r.winner_id,
        winnerName: r.winner_name,
        winnerEmoji: r.winner_emoji,
        prize: Number(r.prize),
        tickets: Number(r.tickets),
        entrants: Number(r.entrants),
      })),
      serverNow: now,
    };
  }

  /** Spend clicks on tickets for the next draw. The clicks go into the pot. */
  async function buy(playerId: string, quantity: unknown): Promise<{ balance: number; bought: number; cost: number }> {
    const qty = Math.floor(Number(quantity));
    if (!Number.isFinite(qty) || qty < 1 || qty > MAX_BUY) throw new LotteryError(`Buy between 1 and ${MAX_BUY} tickets.`);
    await runDueDraws();
    const cost = qty * TICKET_PRICE;
    const drawMs = nextDrawAt(clock());
    return db.transaction(async (tx) => {
      // one player's purchases are serialised, so the per-draw cap can't be raced past
      await tx.execute(sql`select 1 from players where id = ${playerId} for update`);
      const have = Number((await tx.execute<{ n: number | string }>(sql`select coalesce(sum(qty), 0)::int as n from lottery_tickets where draw_at = ${at(drawMs)} and player_id = ${playerId}`)).rows[0]?.n ?? 0);
      if (have + qty > MAX_BUY) {
        throw new LotteryError(have >= MAX_BUY ? `You already hold the most tickets allowed for a draw (${MAX_BUY}).` : `You can hold at most ${MAX_BUY} tickets per draw — you have ${have}, so you can buy ${MAX_BUY - have} more.`);
      }
      const res = await tx.execute<{ clicks: number | string }>(
        sql`update players set clicks = clicks - ${cost} where id = ${playerId} and clicks >= ${cost} returning clicks`,
      );
      if (!res.rows[0]) throw new LotteryError("Not enough clicks.");
      await tx.execute(sql`insert into lottery_tickets (player_id, draw_at, qty) values (${playerId}, ${at(drawMs)}, ${qty})`);
      await tx.execute(sql`update lottery_pot set balance = balance + ${cost} where id = 1`);
      return { balance: Number(res.rows[0].clicks), bought: qty, cost };
    });
  }

  return { status, buy, runDueDraws };
}
