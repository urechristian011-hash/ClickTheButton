import { sql } from "drizzle-orm";
import { HttpError } from "@/lib/http-error";
import { AUTO_ACCEPT_MS, SCORE_GAP_MS, bracketSize, checkDuelScore, roundName, seedOrder } from "./rules";

export type Executor = {
  execute<T = Record<string, unknown>>(query: ReturnType<typeof sql>): Promise<{ rows: T[] }>;
};
export type DuelDb = Executor & { transaction<R>(fn: (tx: Executor) => Promise<R>): Promise<R> };

export class DuelError extends HttpError {}

const at = (ms: number) => sql`to_timestamp(${ms}::double precision / 1000)`;

type MatchRow = {
  id: number; round: number; slot: number; a_id: string | null; b_id: string | null; winner_id: string | null;
  status: string; a_report: string | null; b_report: string | null; first_report_at: string | null; room: string;
};

export type CupSide = { id: string; name: string; emoji: string; seed: number | null; you: boolean } | null;
export type CupMatch = {
  id: number; slot: number; a: CupSide; b: CupSide; winnerId: string | null;
  status: "waiting" | "ready" | "done" | "disputed"; bye: boolean;
  /** Only for the two players in the match. */
  room?: string; youReported?: boolean;
};
export type CupView = {
  startsAt: number; serverNow: number; status: "open" | "running" | "done";
  entrants: number;
  you: { registered: boolean; seed: number | null; best: number; rank: number | null; matchId: number | null };
  champion: { name: string; emoji: string; you: boolean } | null;
  /** Before the cup starts: who is in, in the order they would be seeded right now. */
  field: { name: string; emoji: string; score: number; you: boolean }[];
  rounds: { round: number; name: string; matches: CupMatch[] }[];
};
export type BoardView = {
  top: { rank: number; name: string; emoji: string; score: number; you: boolean }[];
  you: { best: number; rank: number | null };
  serverNow: number;
};

export function createDuel(db: DuelDb, options: { clock?: () => number } = {}) {
  const clock = options.clock ?? (() => Date.now());

  async function submitScore(playerId: string, body: unknown) {
    const checked = checkDuelScore(body);
    if (!checked.ok) throw new DuelError(checked.error);
    const now = clock();
    return db.transaction(async (tx) => {
      const cur = await tx.execute<{ best: number; last: string }>(
        sql`select best, (extract(epoch from last_report_at) * 1000)::bigint as last from duel_scores where player_id = ${playerId} for update`,
      );
      const row = cur.rows[0];
      if (row && now - Number(row.last) < SCORE_GAP_MS) {
        return { accepted: false, score: checked.score, best: row.best, newBest: false };
      }
      if (!row) {
        await tx.execute(
          sql`insert into duel_scores (player_id, best, best_at, matches, last_report_at)
              values (${playerId}, ${checked.score}, ${at(now)}, 1, ${at(now)}) on conflict (player_id) do nothing`,
        );
        return { accepted: true, score: checked.score, best: checked.score, newBest: true };
      }
      const better = checked.score > row.best;
      await tx.execute(
        better
          ? sql`update duel_scores set best = ${checked.score}, best_at = ${at(now)}, matches = matches + 1, last_report_at = ${at(now)} where player_id = ${playerId}`
          : sql`update duel_scores set matches = matches + 1, last_report_at = ${at(now)} where player_id = ${playerId}`,
      );
      return { accepted: true, score: checked.score, best: better ? checked.score : row.best, newBest: better };
    });
  }

  async function board(playerId: string): Promise<BoardView> {
    const top = await db.execute<{ name: string; emoji: string; best: number; id: string }>(
      sql`select p.id, p.name, p.emoji, s.best from duel_scores s join players p on p.id = s.player_id
          order by s.best desc, s.best_at asc limit 20`,
    );
    const mine = await db.execute<{ best: number; rank: string }>(
      sql`select s.best, (select count(*) + 1 from duel_scores o where o.best > s.best or (o.best = s.best and o.best_at < s.best_at)) as rank
          from duel_scores s where s.player_id = ${playerId}`,
    );
    return {
      top: top.rows.map((r, i) => ({ rank: i + 1, name: r.name, emoji: r.emoji, score: r.best, you: r.id === playerId })),
      you: { best: mine.rows[0]?.best ?? 0, rank: mine.rows[0] ? Number(mine.rows[0].rank) : null },
      serverNow: clock(),
    };
  }

  // ---- the cup ----------------------------------------------------------------------------------

  async function finish(tx: Executor, id: number, winnerId: string): Promise<void> {
    const done = await tx.execute<MatchRow>(
      sql`update duel_matches set winner_id = ${winnerId}, status = 'done'
          where id = ${id} and status in ('ready', 'disputed') and (a_id = ${winnerId} or b_id = ${winnerId}) returning *`,
    );
    const m = done.rows[0];
    if (m) await advance(tx, m.round, m.slot, winnerId);
  }

  async function advance(tx: Executor, round: number, slot: number, winnerId: string): Promise<void> {
    const max = Number((await tx.execute<{ r: number }>(sql`select max(round) as r from duel_matches`)).rows[0].r);
    if (round >= max) {
      await tx.execute(sql`update duel_cup set status = 'done', champion_id = ${winnerId} where id = 1`);
      await tx.execute(
        sql`insert into admin_messages (recipient_id, from_name, body)
            values (${winnerId}, 'Dusk Duel World Cup', 'You won the Dusk Duel World Cup! Champion of The Big Button.')`,
      );
      return;
    }
    const nextSlot = slot >> 1;
    await tx.execute(
      slot % 2 === 0
        ? sql`update duel_matches set a_id = ${winnerId} where round = ${round + 1} and slot = ${nextSlot}`
        : sql`update duel_matches set b_id = ${winnerId} where round = ${round + 1} and slot = ${nextSlot}`,
    );
    await tx.execute(
      sql`update duel_matches set status = 'ready' where round = ${round + 1} and slot = ${nextSlot} and a_id is not null and b_id is not null and status = 'waiting'`,
    );
  }

  /** Starts the cup the first time anyone looks after the start time. Seeds come from the best Dusk Duel scores. */
  async function maybeStart(tx: Executor): Promise<void> {
    const cup = await tx.execute<{ status: string; starts: string }>(
      sql`select status, (extract(epoch from starts_at) * 1000)::bigint as starts from duel_cup where id = 1 for update`,
    );
    const c = cup.rows[0];
    if (!c || c.status !== "open" || clock() < Number(c.starts)) return;
    const field = await tx.execute<{ player_id: string; score: number }>(
      sql`select e.player_id, coalesce(s.best, 0) as score
          from duel_entrants e left join duel_scores s on s.player_id = e.player_id
          order by coalesce(s.best, 0) desc, s.best_at asc nulls last, e.registered_at asc, e.player_id asc`,
    );
    const ids = field.rows.map((r) => r.player_id);
    for (let i = 0; i < ids.length; i++) {
      await tx.execute(sql`update duel_entrants set seed = ${i + 1}, seed_score = ${field.rows[i].score} where player_id = ${ids[i]}`);
    }
    await tx.execute(sql`update duel_cup set status = 'running', started_at = ${at(clock())} where id = 1`);
    if (ids.length === 0) {
      await tx.execute(sql`update duel_cup set status = 'done' where id = 1`);
      return;
    }
    if (ids.length === 1) {
      await tx.execute(sql`update duel_cup set status = 'done', champion_id = ${ids[0]} where id = 1`);
      return;
    }
    const size = bracketSize(ids.length);
    const order = seedOrder(size);
    const rounds = Math.log2(size);
    for (let r = 1; r <= rounds; r++) {
      for (let s = 0; s < size / 2 ** r; s++) {
        if (r === 1) {
          const a = ids[order[2 * s] - 1] ?? null;
          const b = ids[order[2 * s + 1] - 1] ?? null;
          await tx.execute(
            sql`insert into duel_matches (round, slot, a_id, b_id, status) values (1, ${s}, ${a}, ${b}, ${a && b ? "ready" : "waiting"})`,
          );
        } else {
          await tx.execute(sql`insert into duel_matches (round, slot) values (${r}, ${s})`);
        }
      }
    }
    // byes: a seed with no opponent walks straight into round two
    const byes = await tx.execute<MatchRow>(
      sql`update duel_matches set winner_id = a_id, status = 'done' where round = 1 and b_id is null and a_id is not null returning *`,
    );
    for (const m of byes.rows.sort((x, y) => x.slot - y.slot)) await advance(tx, 1, m.slot, m.a_id as string);
  }

  /** A match where only one player reported and the other stayed silent for AUTO_ACCEPT_MS: the single report stands. */
  async function autoAccept(tx: Executor): Promise<void> {
    const due = await tx.execute<MatchRow>(
      sql`select * from duel_matches where status = 'ready' and first_report_at is not null
          and first_report_at <= ${at(clock() - AUTO_ACCEPT_MS)} and (a_report is null) <> (b_report is null)`,
    );
    for (const m of due.rows) await finish(tx, m.id, (m.a_report ?? m.b_report) as string);
  }

  async function tick<R>(fn: (tx: Executor) => Promise<R>): Promise<R> {
    return db.transaction(async (tx) => {
      await maybeStart(tx);
      await autoAccept(tx);
      return fn(tx);
    });
  }

  async function register(playerId: string) {
    return tick(async (tx) => {
      const cup = await tx.execute<{ status: string }>(sql`select status from duel_cup where id = 1`);
      if (cup.rows[0]?.status !== "open") throw new DuelError("Registration has closed. The cup has started.", 409);
      await tx.execute(sql`insert into duel_entrants (player_id, registered_at) values (${playerId}, ${at(clock())}) on conflict (player_id) do nothing`);
      return { registered: true };
    });
  }

  async function unregister(playerId: string) {
    return tick(async (tx) => {
      const cup = await tx.execute<{ status: string }>(sql`select status from duel_cup where id = 1`);
      if (cup.rows[0]?.status !== "open") throw new DuelError("The cup has started. You can't pull out now.", 409);
      await tx.execute(sql`delete from duel_entrants where player_id = ${playerId}`);
      return { registered: false };
    });
  }

  async function cup(playerId: string): Promise<CupView> {
    return tick(async (tx) => {
      const c = (await tx.execute<{ status: "open" | "running" | "done"; starts: string; champ: string | null }>(
        sql`select status, (extract(epoch from starts_at) * 1000)::bigint as starts, champion_id as champ from duel_cup where id = 1`,
      )).rows[0];
      const entrants = await tx.execute<{ id: string; name: string; emoji: string; seed: number | null; score: number }>(
        sql`select p.id, p.name, p.emoji, e.seed, coalesce(s.best, 0) as score
            from duel_entrants e join players p on p.id = e.player_id left join duel_scores s on s.player_id = e.player_id
            order by e.seed asc nulls last, coalesce(s.best, 0) desc, s.best_at asc nulls last, e.registered_at asc`,
      );
      const byId = new Map(entrants.rows.map((r) => [r.id, r]));
      const names = new Map<string, { name: string; emoji: string }>();
      const side = (id: string | null): CupSide => {
        if (!id) return null;
        const e = byId.get(id);
        if (e) return { id, name: e.name, emoji: e.emoji, seed: e.seed, you: id === playerId };
        const n = names.get(id);
        return n ? { id, name: n.name, emoji: n.emoji, seed: null, you: id === playerId } : null;
      };
      const matches = (await tx.execute<MatchRow>(sql`select * from duel_matches order by round, slot`)).rows;
      const mine = (await tx.execute<{ best: number; rank: string }>(
        sql`select s.best, (select count(*) + 1 from duel_scores o where o.best > s.best or (o.best = s.best and o.best_at < s.best_at)) as rank
            from duel_scores s where s.player_id = ${playerId}`,
      )).rows[0];
      const rounds: CupView["rounds"] = [];
      const maxRound = matches.reduce((m, x) => Math.max(m, x.round), 0);
      let myMatch: number | null = null;
      for (const m of matches) {
        let r = rounds.find((x) => x.round === m.round);
        if (!r) { r = { round: m.round, name: roundName(m.round, maxRound), matches: [] }; rounds.push(r); }
        const involved = m.a_id === playerId || m.b_id === playerId;
        if (involved && m.status === "ready") myMatch = m.id;
        const cm: CupMatch = {
          id: m.id, slot: m.slot, a: side(m.a_id), b: side(m.b_id), winnerId: m.winner_id,
          status: m.status as CupMatch["status"], bye: m.round === 1 && (!m.a_id || !m.b_id) && m.status === "done",
        };
        if (involved) {
          cm.room = m.room;
          cm.youReported = (m.a_id === playerId ? m.a_report : m.b_report) != null;
        }
        r.matches.push(cm);
      }
      const champ = c.champ ? byId.get(c.champ) : null;
      const me = byId.get(playerId);
      return {
        startsAt: Number(c.starts), serverNow: clock(), status: c.status, entrants: entrants.rows.length,
        you: { registered: !!me, seed: me?.seed ?? null, best: mine?.best ?? 0, rank: mine ? Number(mine.rank) : null, matchId: myMatch },
        champion: champ ? { name: champ.name, emoji: champ.emoji, you: champ.id === playerId } : null,
        field: c.status === "open" ? entrants.rows.slice(0, 64).map((e) => ({ name: e.name, emoji: e.emoji, score: e.score, you: e.id === playerId })) : [],
        rounds,
      };
    });
  }

  /** A player says who won their match. Both reports agreeing settles it; disagreement goes to an admin. */
  async function report(playerId: string, matchId: number, winnerId: string) {
    return tick(async (tx) => {
      const rows = await tx.execute<MatchRow>(sql`select * from duel_matches where id = ${matchId} for update`);
      const m = rows.rows[0];
      if (!m || (m.a_id !== playerId && m.b_id !== playerId)) throw new DuelError("That isn't your match.", 403);
      if (m.status === "done") return { status: "done" as const, winnerId: m.winner_id };
      if (m.status === "disputed") return { status: "disputed" as const, winnerId: null };
      if (m.status !== "ready") throw new DuelError("That match hasn't started yet.", 409);
      if (winnerId !== m.a_id && winnerId !== m.b_id) throw new DuelError("The winner must be one of the two players.");
      const asA = m.a_id === playerId;
      const other = asA ? m.b_report : m.a_report;
      if (other == null) {
        await tx.execute(
          asA
            ? sql`update duel_matches set a_report = ${winnerId}, first_report_at = coalesce(first_report_at, ${at(clock())}) where id = ${matchId}`
            : sql`update duel_matches set b_report = ${winnerId}, first_report_at = coalesce(first_report_at, ${at(clock())}) where id = ${matchId}`,
        );
        return { status: "waiting" as const, winnerId: null };
      }
      if (other === winnerId) {
        await finish(tx, matchId, winnerId);
        return { status: "done" as const, winnerId };
      }
      await tx.execute(
        asA
          ? sql`update duel_matches set a_report = ${winnerId}, status = 'disputed' where id = ${matchId}`
          : sql`update duel_matches set b_report = ${winnerId}, status = 'disputed' where id = ${matchId}`,
      );
      return { status: "disputed" as const, winnerId: null };
    });
  }

  /** Admin: decide a disputed (or stuck) match. */
  async function resolve(matchId: number, winnerId: string) {
    return tick(async (tx) => {
      const rows = await tx.execute<MatchRow>(sql`select * from duel_matches where id = ${matchId} for update`);
      const m = rows.rows[0];
      if (!m) throw new DuelError("No such match.", 404);
      if (m.status !== "ready" && m.status !== "disputed") throw new DuelError("That match isn't open.", 409);
      if (winnerId !== m.a_id && winnerId !== m.b_id) throw new DuelError("The winner must be one of the two players.");
      await finish(tx, matchId, winnerId);
      return { ok: true };
    });
  }

  return { submitScore, board, register, unregister, cup, report, resolve };
}
