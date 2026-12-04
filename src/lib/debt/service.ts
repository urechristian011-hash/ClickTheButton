import { sql } from "drizzle-orm";
import { cryptoRng } from "@/lib/casino/rng";
import { nextDrawAt, pickWinner } from "@/lib/lottery/rules";
import { CHORE_GAP_MS, MAX_TAKE, MIN_ACCOUNT_AGE_MS, TAKE_AMOUNT, choreById } from "./rules";

type Executor = { execute<T = Record<string, unknown>>(query: ReturnType<typeof sql>): Promise<{ rows: T[] }> };
export type DebtDb = Executor & { transaction<R>(fn: (tx: Executor) => Promise<R>): Promise<R> };

export class DebtError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export type DebtStatus = {
  takeAmount: number;
  nextDrawAt: number;
  /** People and tickets in the hat for the next draw, and what the unlucky one will owe (everyone's share). */
  takers: number;
  tickets: number;
  atStake: number;
  you: { tickets: number; balance: number; debt: number; canTake: boolean; why: string | null } | null;
  recent: { drawAt: number; loserName: string; loserEmoji: string; owed: number; takers: number; balanceAfter: number }[];
  serverNow: number;
};

type Options = { rng?: { int(maxExclusive: number): number }; clock?: () => number };
const at = (ms: number) => sql`to_timestamp(${ms}::double precision / 1000)`;

export function createDebtLottery(db: DebtDb, options: Options = {}) {
  const rng = options.rng ?? cryptoRng;
  const clock = options.clock ?? (() => Date.now());

  /** Holds every draw that is due. Safe to call from anywhere, any number of times. */
  async function runDueDraws(): Promise<number> {
    const now = clock();
    const due = await db.execute<{ t: string }>(sql`
      select distinct (extract(epoch from t.draw_at) * 1000)::bigint as t
      from debt_takes t
      where t.draw_at <= ${at(now)} and not exists (select 1 from debt_draws d where d.draw_at = t.draw_at)
      order by 1`);
    let held = 0;
    for (const row of due.rows) {
      const drawMs = Number(row.t);
      held += await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('debt-draw'))`);
        if ((await tx.execute(sql`select 1 from debt_draws where draw_at = ${at(drawMs)}`)).rows.length) return 0;
        // every ticket is one entry in the hat, so taking more tickets makes you likelier to be the one who pays
        const takers = (
          await tx.execute<{ player_id: string; qty: number | string; amount: number | string }>(
            sql`select player_id, sum(qty)::int as qty, sum(amount)::bigint as amount from debt_takes where draw_at = ${at(drawMs)} group by player_id order by min(id)`,
          )
        ).rows;
        if (!takers.length) return 0;
        const owed = takers.reduce((n, r) => n + Number(r.amount), 0);
        const tickets = takers.reduce((n, r) => n + Number(r.qty), 0);
        const loserId = pickWinner(takers.map((r) => ({ playerId: r.player_id, qty: Number(r.qty) })), rng.int(tickets));
        if (!loserId) return 0;
        // the loser pays everyone's share; their balance is allowed to drop below zero — that's click debt
        const paid = await tx.execute<{ name: string; emoji: string; clicks: number | string }>(
          sql`update players set clicks = clicks - ${owed} where id = ${loserId} returning name, emoji, clicks`,
        );
        const loser = paid.rows[0];
        if (!loser) return 0;
        const after = Number(loser.clicks);
        await tx.execute(sql`
          insert into debt_draws (draw_at, loser_id, loser_name, loser_emoji, owed, takers, balance_after)
          values (${at(drawMs)}, ${loserId}, ${loser.name}, ${loser.emoji}, ${owed}, ${tickets}, ${after})`);
        const body =
          after < 0
            ? `You drew the short straw in the Debt Lottery! You owe ${owed.toLocaleString("en-US")} clicks (${TAKE_AMOUNT} for every ticket anybody took) and you're now ${(-after).toLocaleString("en-US")} clicks in debt. Keep clicking, play games, or do some community service in the Lottery tab to climb out.`
            : `You drew the short straw in the Debt Lottery and paid ${owed.toLocaleString("en-US")} clicks (${TAKE_AMOUNT} for every ticket anybody took). You had enough to cover it — this time.`;
        await tx.execute(sql`insert into admin_messages (recipient_id, from_name, body) values (${loserId}, 'Debt Collector', ${body})`);
        return 1;
      });
    }
    return held;
  }

  async function status(playerId: string | null): Promise<DebtStatus> {
    await runDueDraws();
    const now = clock();
    const next = nextDrawAt(now);
    const [pool, recent, me] = await Promise.all([
      db.execute<{ n: number | string; q: number | string; total: number | string }>(
        sql`select count(distinct player_id)::int as n, coalesce(sum(qty), 0)::int as q, coalesce(sum(amount), 0)::bigint as total from debt_takes where draw_at = ${at(next)}`,
      ),
      db.execute<{ t: string; loser_name: string; loser_emoji: string; owed: number | string; takers: number; balance_after: number | string }>(sql`
        select (extract(epoch from draw_at) * 1000)::bigint as t, loser_name, loser_emoji, owed, takers, balance_after
        from debt_draws order by draw_at desc limit 10`),
      playerId
        ? db.execute<{ clicks: number | string; age_ms: number | string; mine: number | string }>(sql`
            select p.clicks, extract(epoch from (now() - p.created_at)) * 1000 as age_ms,
                   (select coalesce(sum(t.qty), 0)::int from debt_takes t where t.player_id = p.id and t.draw_at = ${at(next)}) as mine
            from players p where p.id = ${playerId}`)
        : Promise.resolve({ rows: [] as { clicks: number | string; age_ms: number | string; mine: number | string }[] }),
    ]);
    let you: DebtStatus["you"] = null;
    const row = me.rows[0];
    if (row) {
      const balance = Number(row.clicks);
      let why: string | null = null;
      if (balance < 0) why = "You're in click debt — pay it off before you take more.";
      else if (Number(row.age_ms) < MIN_ACCOUNT_AGE_MS) why = "Accounts have to be a day old before they can take clicks.";
      you = { tickets: Number(row.mine), balance, debt: Math.max(0, -balance), canTake: why === null, why };
    }
    return {
      takeAmount: TAKE_AMOUNT,
      nextDrawAt: next,
      takers: Number(pool.rows[0]?.n ?? 0),
      tickets: Number(pool.rows[0]?.q ?? 0),
      atStake: Number(pool.rows[0]?.total ?? 0),
      you,
      recent: recent.rows.map((r) => ({
        drawAt: Number(r.t),
        loserName: r.loser_name,
        loserEmoji: r.loser_emoji,
        owed: Number(r.owed),
        takers: Number(r.takers),
        balanceAfter: Number(r.balance_after),
      })),
      serverNow: now,
    };
  }

  /** Take free clicks now (100 per ticket, as many times as you like); every ticket is another entry in the hat for the next draw. */
  async function take(playerId: string, quantity: unknown = 1): Promise<{ balance: number; taken: number; tickets: number }> {
    const qty = Math.floor(Number(quantity));
    if (!Number.isFinite(qty) || qty < 1 || qty > MAX_TAKE) throw new DebtError(`Take between 1 and ${MAX_TAKE} tickets.`);
    await runDueDraws();
    const drawMs = nextDrawAt(clock());
    return db.transaction(async (tx) => {
      const p = (
        await tx.execute<{ clicks: number | string; age_ms: number | string }>(
          sql`select clicks, extract(epoch from (now() - created_at)) * 1000 as age_ms from players where id = ${playerId} for update`,
        )
      ).rows[0];
      if (!p) throw new DebtError("Unknown player.", 401);
      if (Number(p.clicks) < 0) throw new DebtError("You're in click debt — pay it off before you take more.");
      if (Number(p.age_ms) < MIN_ACCOUNT_AGE_MS) throw new DebtError("Accounts have to be a day old before they can take clicks.");
      const have = Number((await tx.execute<{ n: number | string }>(sql`select coalesce(sum(qty), 0)::int as n from debt_takes where player_id = ${playerId} and draw_at = ${at(drawMs)}`)).rows[0]?.n ?? 0);
      if (have + qty > MAX_TAKE) {
        throw new DebtError(have >= MAX_TAKE ? `You already hold the most tickets allowed for a draw (${MAX_TAKE}).` : `You can hold at most ${MAX_TAKE} tickets per draw — you have ${have}, so you can take ${MAX_TAKE - have} more.`);
      }
      const amount = qty * TAKE_AMOUNT;
      await tx.execute(sql`insert into debt_takes (player_id, draw_at, amount, qty) values (${playerId}, ${at(drawMs)}, ${amount}, ${qty})`);
      const paid = await tx.execute<{ clicks: number | string }>(sql`update players set clicks = clicks + ${amount} where id = ${playerId} returning clicks`);
      const mine = await tx.execute<{ q: number | string }>(sql`select sum(qty)::int as q from debt_takes where player_id = ${playerId} and draw_at = ${at(drawMs)}`);
      return { balance: Number(paid.rows[0].clicks), taken: amount, tickets: Number(mine.rows[0]?.q ?? qty) };
    });
  }

  /** A finished chore knocks a little off the debt (never past zero). Only for players who are in debt. */
  async function chore(playerId: string, choreId: unknown): Promise<{ balance: number; relief: number; debt: number }> {
    const c = choreById(choreId);
    if (!c) throw new DebtError("Unknown chore.");
    return db.transaction(async (tx) => {
      const p = (await tx.execute<{ clicks: number | string }>(sql`select clicks from players where id = ${playerId} for update`)).rows[0];
      if (!p) throw new DebtError("Unknown player.", 401);
      const bal = Number(p.clicks);
      if (bal >= 0) throw new DebtError("You're not in debt — nothing to work off.");
      await tx.execute(sql`insert into debt_chores (player_id, last_at, done) values (${playerId}, 'epoch', 0) on conflict (player_id) do nothing`);
      const gap = (
        await tx.execute<{ ok: boolean; wait: number | string }>(sql`
          select (now() - last_at) >= (${CHORE_GAP_MS} * interval '1 millisecond') as ok,
                 greatest(0, ${CHORE_GAP_MS} - extract(epoch from (now() - last_at)) * 1000) as wait
          from debt_chores where player_id = ${playerId} for update`)
      ).rows[0];
      if (!gap.ok) throw new DebtError(`The Debt Collector is still checking your last chore — wait ${Math.ceil(Number(gap.wait) / 1000)}s.`, 429);
      const relief = Math.min(c.relief, -bal);
      await tx.execute(sql`update debt_chores set last_at = now(), done = done + 1 where player_id = ${playerId}`);
      const paid = await tx.execute<{ clicks: number | string }>(sql`update players set clicks = clicks + ${relief} where id = ${playerId} returning clicks`);
      const balance = Number(paid.rows[0].clicks);
      return { balance, relief, debt: Math.max(0, -balance) };
    });
  }

  return { status, take, chore, runDueDraws };
}
