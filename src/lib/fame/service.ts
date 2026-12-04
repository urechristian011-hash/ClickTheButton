import { sql } from "drizzle-orm";
import { BOARD_SIZE, MIN_SUBMIT_GAP_MS, boostForRank, boostsFrom, checkFretScore } from "./rules";
import { HttpError } from "@/lib/http-error";

type Row = Record<string, unknown>;
export type Executor = { execute: (query: ReturnType<typeof sql>) => Promise<{ rows: Row[] }> };
export type FameDb = Executor & { transaction: <T>(fn: (tx: Executor) => Promise<T>) => Promise<T> };

export type FameEntry = { rank: number; playerId: string; name: string; emoji: string; value: number; detail: string; boost: number };
export type FamePayload = {
  fret: FameEntry[];
  casino: FameEntry[];
  you: { fretBest: number; casinoNet: number; boost: number } | null;
  serverNow: number;
};

export function createFame(db: FameDb) {
  /** Recompute who is in the top three of each board and store each player's boost. Cheap to call often. */
  async function refresh(maxAgeMs = 0): Promise<boolean> {
    return db.transaction(async (tx) => {
      await tx.execute(sql`insert into fame_state (id, refreshed_at) values (1, 'epoch') on conflict (id) do nothing`);
      const claim = await tx.execute(sql`
        update fame_state set refreshed_at = now()
        where id = 1 and refreshed_at < now() - (${Math.max(0, Math.floor(maxAgeMs))} * interval '1 millisecond')
        returning id`);
      if (claim.rows.length === 0) return false;
      const fret = await tx.execute(sql`
        select f.player_id from fame_fret f
        where not exists (select 1 from fame_banned b where b.player_id = f.player_id)
        order by f.score desc, f.achieved_at asc limit 3`);
      const casino = await tx.execute(sql`
        select p.id as player_id from players p
        where p.casino_net > 0 and not exists (select 1 from fame_banned b where b.player_id = p.id)
        order by p.casino_net desc, p.created_at asc limit 3`);
      const boosts = boostsFrom([fret.rows.map((r) => String(r.player_id)), casino.rows.map((r) => String(r.player_id))]);
      await tx.execute(sql`delete from fame_boost`);
      for (const [id, bonus] of boosts) {
        await tx.execute(sql`insert into fame_boost (player_id, bonus) values (${id}, ${bonus})`);
      }
      return true;
    });
  }

  async function submitFret(playerId: string, input: unknown): Promise<{ accepted: boolean; best: boolean; score: number }> {
    const checked = checkFretScore(input);
    if (!checked.ok) throw new HttpError(checked.error, 400);
    const { song, diff, score, stars } = checked.value;
    const result = await db.transaction(async (tx) => {
      const found = await tx.execute(sql`
        select score, (now() - last_submit_at) > (${MIN_SUBMIT_GAP_MS} * interval '1 millisecond') as gap_ok
        from fame_fret where player_id = ${playerId} for update`);
      const row = found.rows[0];
      if (row && !row.gap_ok) return { accepted: false, best: false, score: Number(row.score) };
      if (!row) {
        await tx.execute(sql`insert into fame_fret (player_id, score, song, diff, stars) values (${playerId}, ${score}, ${song}, ${diff}, ${stars})`);
        return { accepted: true, best: true, score };
      }
      if (score > Number(row.score)) {
        await tx.execute(sql`
          update fame_fret set score = ${score}, song = ${song}, diff = ${diff}, stars = ${stars},
            achieved_at = now(), last_submit_at = now() where player_id = ${playerId}`);
        return { accepted: true, best: true, score };
      }
      await tx.execute(sql`update fame_fret set last_submit_at = now() where player_id = ${playerId}`);
      return { accepted: true, best: false, score: Number(row.score) };
    });
    if (result.best) await refresh(0);
    return result;
  }

  async function board(playerId: string | null): Promise<FamePayload> {
    await refresh(15_000);
    const boostRows = await db.execute(sql`select player_id, bonus from fame_boost`);
    const boostOf = new Map(boostRows.rows.map((r) => [String(r.player_id), Number(r.bonus)]));
    const fret = await db.execute(sql`
      select f.player_id, f.score, f.song, f.diff, f.stars, p.name, p.emoji
      from fame_fret f join players p on p.id = f.player_id
      where not exists (select 1 from fame_banned b where b.player_id = f.player_id)
      order by f.score desc, f.achieved_at asc limit ${BOARD_SIZE}`);
    const casino = await db.execute(sql`
      select p.id as player_id, p.casino_net, p.name, p.emoji
      from players p
      where p.casino_net > 0 and not exists (select 1 from fame_banned b where b.player_id = p.id)
      order by p.casino_net desc, p.created_at asc limit ${BOARD_SIZE}`);
    const entry = (r: Row, i: number, value: number, detail: string): FameEntry => ({
      rank: i + 1,
      playerId: String(r.player_id),
      name: String(r.name),
      emoji: String(r.emoji),
      value,
      detail,
      boost: boostForRank(i + 1),
    });
    let you: FamePayload["you"] = null;
    if (playerId) {
      const me = await db.execute(sql`
        select coalesce((select score from fame_fret where player_id = ${playerId}), 0) as fret_best,
               coalesce((select casino_net from players where id = ${playerId}), 0) as casino_net`);
      you = {
        fretBest: Number(me.rows[0]?.fret_best ?? 0),
        casinoNet: Number(me.rows[0]?.casino_net ?? 0),
        boost: boostOf.get(playerId) ?? 0,
      };
    }
    return {
      fret: fret.rows.map((r, i) => entry(r, i, Number(r.score), `${r.song} · ${r.diff} · ${"★".repeat(Number(r.stars))}`)),
      casino: casino.rows.map((r, i) => entry(r, i, Number(r.casino_net), "net casino winnings")),
      you,
      serverNow: Date.now(),
    };
  }

  /** Admin: take a cheater off both boards (and out of the boost). */
  async function ban(playerId: string, banned: boolean) {
    if (banned) {
      await db.execute(sql`insert into fame_banned (player_id) values (${playerId}) on conflict do nothing`);
    } else {
      await db.execute(sql`delete from fame_banned where player_id = ${playerId}`);
    }
    await refresh(0);
  }

  return { refresh, submitFret, board, ban };
}
