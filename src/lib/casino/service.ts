// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.
import { sql } from "drizzle-orm";
import { sumLedger } from "./engine";
import { applyBanter, dueChat } from "./banter";
import { ENGINES, POKER_BUY_IN, isGameId } from "./registry";
import { cryptoRng } from "./rng";
import { CASINO_GAME_IDS, GAME_INFO } from "./types";

export class CasinoError extends Error {
  status: number;
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export const STALE_MS = 4e4;
const HEARTBEAT_MS = 4e3;
export function createCasino(db, options = {}) {
  const rng = options.rng ?? cryptoRng;
  const clock = options.clock ?? (() => Date.now());
  async function applyLedger(tx, ledger) {
    const totals = [...sumLedger(ledger).entries()]
      .filter(([, delta]) => delta !== 0)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    for (const [playerId, delta] of totals) {
      if (delta > 0) {
        await tx.execute(sql`update players set clicks = clicks + ${delta}, casino_net = casino_net + ${delta} where id = ${playerId}`);
      } else {
        const res = await tx.execute(sql`
          update players set clicks = clicks + ${delta}, casino_net = casino_net + ${delta}
          where id = ${playerId} and clicks >= ${-delta}
          returning clicks`);
        if (res.rows.length === 0) throw new CasinoError("Not enough clicks.");
      }
    }
    // What the players lost overall (stakes burned, rake) goes to the public lottery pot; what the
    // house paid out beyond its stakes draws it down, but it never goes below zero. Always the
    // last thing locked, after the player rows, so it can't deadlock with other money movers.
    const net = totals.reduce((n, [, delta]) => n + delta, 0);
    if (net !== 0) {
      await tx.execute(sql`update lottery_pot set balance = greatest(0, balance - ${net}) where id = 1`);
    }
  }
  async function balanceOf(tx, playerId) {
    const res = await tx.execute(sql`select clicks from players where id = ${playerId} for update`);
    return Number(res.rows[0]?.clicks ?? 0);
  }
  async function withRoom(tx, roomId, hooks) {
    const found = await tx.execute(
      sql`select id, game, number, state from casino_rooms where id = ${roomId} for update`,
    );
    const row = found.rows[0];
    if (!row || !isGameId(row.game)) throw new CasinoError("That room no longer exists.", 404);
    const engine = ENGINES[row.game];
    const before = JSON.stringify(row.state);
    const state = JSON.parse(before);
    const ctx = { now: clock(), rng };
    const pre = [];
    const stale = await tx.execute(sql`
      select player_id from casino_seats
      where room_id = ${roomId} and last_seen < now() - (${STALE_MS} * interval '1 millisecond')`);
    for (const s of stale.rows) pre.push(...engine.leave(state, s.player_id, ctx));
    if (stale.rows.length) {
      await tx.execute(
        sql`delete from casino_seats where room_id = ${roomId} and last_seen < now() - (${STALE_MS} * interval '1 millisecond')`,
      );
    }
    const seated = await tx.execute(sql`select player_id from casino_seats where room_id = ${roomId}`);
    const seatedIds = new Set(seated.rows.map((r) => r.player_id));
    for (const id of engine.humanIds(state)) if (!seatedIds.has(id)) pre.push(...engine.leave(state, id, ctx));
    pre.push(...engine.tick(state, ctx));
    await applyLedger(tx, pre);
    let value;
    let error;
    const balance = hooks.actor ? await balanceOf(tx, hooks.actor) : 0;
    const snapshot = JSON.stringify(state);
    const result = hooks.run({ engine, state, ctx, balance });
    let working = state;
    if (result.error) {
      error = result.error;
      working = JSON.parse(snapshot);
    } else {
      value = result.value;
      await applyLedger(tx, result.ledger ?? []);
    }
    if (!error) applyBanter(working, row.game, engine, ctx.now, rng);
    const after = JSON.stringify(working);
    if (after !== before) {
      await tx.execute(sql`update casino_rooms set state = ${after}::jsonb, updated_at = now() where id = ${roomId}`);
    }
    return { row, value, error, state: working, engine, ctx, closed: false };
  }
  async function envelope(tx, r, playerId) {
    const balance = playerId ? await balanceOf(tx, playerId) : 0;
    return {
      roomId: r.row.id,
      game: r.row.game,
      number: r.row.number,
      view: r.engine.view(r.state, playerId, { now: r.ctx.now }),
      balance,
      serverNow: r.ctx.now,
      chat: dueChat(r.state, r.ctx.now),
    };
  }
  async function seatOf(tx, playerId) {
    const res = await tx.execute(sql`
      select s.room_id, r.game from casino_seats s join casino_rooms r on r.id = s.room_id where s.player_id = ${playerId}`);
    return res.rows[0] ?? null;
  }
  async function settleAndDropIfEmpty(tx, roomId) {
    const seats = await tx.execute(sql`select count(*)::int as n from casino_seats where room_id = ${roomId}`);
    if (Number(seats.rows[0]?.n ?? 0) > 0) return;
    try {
      await withRoom(tx, roomId, {
        run: ({ engine, state, ctx }) => {
          const ledger = [];
          for (let step = 1; step <= 240; step += 1) {
            ledger.push(...engine.tick(state, { now: ctx.now + step * 3e3, rng: ctx.rng }));
          }
          return { ledger };
        },
      });
    } catch (e) {
      if (!(e instanceof CasinoError && e.status === 404)) throw e;
    }
    await tx.execute(sql`
      delete from casino_rooms r where r.id = ${roomId}
      and not exists (select 1 from casino_seats s where s.room_id = r.id)`);
  }
  async function leave(playerId) {
    return db.transaction(async (tx) => {
      const seat = await seatOf(tx, playerId);
      if (seat) {
        await withRoom(tx, seat.room_id, {
          actor: playerId,
          run: ({ engine, state, ctx }) => {
            const ledger = engine.leave(state, playerId, ctx);
            return { ledger };
          },
        }).catch((e) => {
          if (e instanceof CasinoError && e.status === 404) return null;
          throw e;
        });
        await tx.execute(sql`delete from casino_seats where player_id = ${playerId}`);
        await settleAndDropIfEmpty(tx, seat.room_id);
      }
      return { balance: await balanceOf(tx, playerId) };
    });
  }
  async function lobby(playerId) {
    const idle = await db.execute(sql`
      select r.id from casino_rooms r
      where r.updated_at < now() - interval '30 seconds'
      and not exists (select 1 from casino_seats s where s.room_id = r.id)
      limit 5`);
    for (const room of idle.rows) {
      await db.transaction((tx) => settleAndDropIfEmpty(tx, room.id));
    }
    const rooms = await db.execute(sql`
      select r.id, r.game, r.number, r.state, count(s.player_id)::int as humans
      from casino_rooms r left join casino_seats s on s.room_id = r.id
      group by r.id order by r.game, r.number`);
    const games = CASINO_GAME_IDS.map((id) => {
      const engine = ENGINES[id];
      const info = GAME_INFO[id];
      const extra = id === "holdem" || id === "draw" ? { minBuyIn: POKER_BUY_IN.min, maxBuyIn: POKER_BUY_IN.max } : {};
      return {
        id,
        name: info.name,
        emoji: info.emoji,
        blurb: info.blurb,
        capacity: engine.maxHumans,
        rooms: rooms.rows
          .filter((r) => r.game === id)
          .map((r) => ({ id: r.id, number: r.number, humans: Number(r.humans), bots: engine.botCount(r.state) })),
        ...extra,
      };
    });
    let you = null;
    if (playerId) {
      const seat = await db.execute(sql`
        select s.room_id, r.game, r.number from casino_seats s join casino_rooms r on r.id = s.room_id
        where s.player_id = ${playerId}`);
      const row = seat.rows[0];
      if (row && isGameId(row.game)) you = { roomId: row.room_id, game: row.game, number: row.number };
    }
    return { games, you };
  }
  async function createRoom(tx, game) {
    const used = await tx.execute(sql`select number from casino_rooms where game = ${game}`);
    const taken = new Set(used.rows.map((r) => Number(r.number)));
    let number = 1;
    while (taken.has(number)) number += 1;
    const engine = ENGINES[game];
    const state = JSON.stringify(engine.create({ now: clock(), rng }));
    const res = await tx.execute(sql`
      insert into casino_rooms (game, number, state) values (${game}, ${number}, ${state}::jsonb)
      on conflict (game, number) do nothing returning id`);
    if (!res.rows[0]) throw new CasinoError("Rooms are busy \u2014 try again.", 409);
    return res.rows[0].id;
  }
  async function join(me, game, opts = {}) {
    const current = await seatOf({ execute: (q) => db.execute(q) }, me.id);
    if (current && (current.game !== game || (opts.roomId && opts.roomId !== current.room_id))) await leave(me.id);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        return await db.transaction(async (tx) => {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"casino-join-" + game}))`);
          const seat = await seatOf(tx, me.id);
          let roomId;
          if (seat && seat.game === game) roomId = seat.room_id;
          else if (opts.roomId) roomId = opts.roomId;
          else {
            const engine = ENGINES[game];
            const open = await tx.execute(sql`
              select r.id from casino_rooms r left join casino_seats s on s.room_id = r.id
              where r.game = ${game} group by r.id, r.number
              having count(s.player_id) < ${engine.maxHumans}
              order by r.number limit 1`);
            roomId = open.rows[0]?.id ?? (await createRoom(tx, game));
          }
          const r = await withRoom(tx, roomId, {
            actor: me.id,
            run: ({ engine, state, ctx, balance }) => {
              const out = engine.join(
                state,
                { id: me.id, name: me.name, emoji: me.emoji },
                { buyIn: opts.buyIn },
                balance,
                ctx,
              );
              return out.ok ? { ledger: out.ledger } : { error: out.error };
            },
          });
          if (r.row.game !== game) throw new CasinoError("Wrong room.");
          if (r.error) throw new CasinoError(r.error, r.error.toLowerCase().includes("full") ? 409 : 400);
          await tx.execute(sql`
            insert into casino_seats (player_id, room_id) values (${me.id}, ${roomId})
            on conflict (player_id) do update set room_id = excluded.room_id, last_seen = now()`);
          return envelope(tx, r, me.id);
        });
      } catch (e) {
        if (e instanceof CasinoError && (e.status === 409 || e.status === 404) && attempt < 3 && !opts.roomId) continue;
        throw e;
      }
    }
    throw new CasinoError("All rooms are busy \u2014 try again.", 409);
  }
  async function poll(playerId, action) {
    return db.transaction(async (tx) => {
      const seat = await seatOf(tx, playerId);
      if (!seat) return null;
      await tx.execute(sql`
        update casino_seats set last_seen = now()
        where player_id = ${playerId} and last_seen < now() - (${HEARTBEAT_MS} * interval '1 millisecond')`);
      const r = await withRoom(tx, seat.room_id, {
        actor: playerId,
        run: ({ engine, state, ctx, balance }) => {
          if (action === void 0) return {};
          const out = engine.act(state, playerId, action, balance, ctx);
          return out.ok ? { ledger: out.ledger } : { error: out.error };
        },
      }).catch((e) => {
        if (e instanceof CasinoError && e.status === 404) return null;
        throw e;
      });
      if (!r) {
        await tx.execute(sql`delete from casino_seats where player_id = ${playerId}`);
        return null;
      }
      if (r.error) throw new CasinoError(r.error);
      return envelope(tx, r, playerId);
    });
  }
  return { join, leave, lobby, poll, act: (playerId, action) => poll(playerId, action ?? {}) };
}
