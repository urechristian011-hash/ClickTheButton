import { sql } from "drizzle-orm";
import { WALL, WALL_PALETTE, WALL_SQUARES, decayPrice, wallPrice } from "./rules";

export type Executor = {
  execute<T = Record<string, unknown>>(query: ReturnType<typeof sql>): Promise<{ rows: T[] }>;
};
export type WallDb = Executor & { transaction<R>(fn: (tx: Executor) => Promise<R>): Promise<R> };

export class WallError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export type WallView = {
  w: number;
  h: number;
  /** True when `cells` is the whole wall; false when it only holds squares changed since `since`. */
  full: boolean;
  /** [index (y*w+x), index into `owners` (-1 = nobody), colour] */
  cells: [number, number, number][];
  owners: { id: string; name: string; emoji: string }[];
  claimed: number;
  squares: number;
  /** What the next square costs right now. */
  price: number;
  /** The price at the last purchase, before any quiet-time drop: the client works out the current price from this. */
  priceBase: number;
  /** When a square was last bought or taken over (ms since epoch); the price falls the longer ago that is. */
  lastBuyAt: number;
  top: { name: string; emoji: string; squares: number; you: boolean }[];
  you: { squares: number };
  serverNow: number;
};

export type WallPaintResult = { cost: number; count: number; claimed: number; paid: number; balance: number; price: number };

export function createWall(db: WallDb, options: { clock?: () => number } = {}) {
  const clock = options.clock ?? (() => Date.now());

  async function balanceOf(tx: Executor, playerId: string): Promise<number> {
    const res = await tx.execute<{ clicks: number }>(sql`select clicks from players where id = ${playerId}`);
    return Number(res.rows[0]?.clicks ?? 0);
  }

  async function claimedCount(tx: Executor): Promise<number> {
    const res = await tx.execute<{ n: number }>(sql`select count(*)::int as n from pixel_wall where owner_id is not null`);
    return Number(res.rows[0]?.n ?? 0);
  }

  /**
   * The price as of the last purchase (`base`, before any quiet-time drop), when that purchase happened, how long
   * ago, and the price right now. Without a stored price (a fresh wall) the list price applies.
   */
  async function priceState(tx: Executor, claimed: number): Promise<{ base: number; at: number; idle: number; now: number }> {
    const res = await tx.execute<{ t: number | string; p: number | string | null }>(sql`select last_buy_ms as t, price as p from wall_state where id = 1`);
    const at = res.rows[0] ? Number(res.rows[0].t) : clock();
    const base = res.rows[0]?.p != null ? Number(res.rows[0].p) : wallPrice(claimed);
    const idle = Math.max(0, clock() - at);
    return { base, at, idle, now: decayPrice(base, idle) };
  }

  async function view(playerId: string, sinceRaw: unknown): Promise<WallView> {
    const since = typeof sinceRaw === "number" && Number.isFinite(sinceRaw) && sinceRaw > 0 ? sinceRaw : null;
    return db.transaction(async (tx) => {
      type Row = { x: number; y: number; owner_id: string | null; color: number; name: string | null; emoji: string | null };
      const res = since === null
        ? await tx.execute<Row>(sql`
            select w.x, w.y, w.owner_id, w.color, p.name, p.emoji
            from pixel_wall w left join players p on p.id = w.owner_id where w.owner_id is not null`)
        : await tx.execute<Row>(sql`
            select w.x, w.y, w.owner_id, w.color, p.name, p.emoji
            from pixel_wall w left join players p on p.id = w.owner_id
            where w.updated_at > to_timestamp(${since / 1000})`);
      const ownerIndex = new Map<string, number>();
      const owners: WallView["owners"] = [];
      const cells: WallView["cells"] = [];
      for (const r of res.rows) {
        let idx = -1;
        if (r.owner_id) {
          const known = ownerIndex.get(r.owner_id);
          if (known === undefined) {
            idx = owners.length;
            ownerIndex.set(r.owner_id, idx);
            owners.push({ id: r.owner_id, name: r.name ?? "?", emoji: r.emoji ?? "🙂" });
          } else idx = known;
        }
        cells.push([Number(r.y) * WALL.w + Number(r.x), idx, Number(r.color)]);
      }
      const claimed = await claimedCount(tx);
      const quiet = await priceState(tx, claimed);
      const top = await tx.execute<{ id: string; name: string; emoji: string; n: number }>(sql`
        select p.id, p.name, p.emoji, count(*)::int as n
        from pixel_wall w join players p on p.id = w.owner_id
        group by p.id, p.name, p.emoji order by n desc, p.name limit 5`);
      const mine = await tx.execute<{ n: number }>(sql`select count(*)::int as n from pixel_wall where owner_id = ${playerId}`);
      return {
        w: WALL.w,
        h: WALL.h,
        full: since === null,
        cells,
        owners,
        claimed,
        squares: WALL_SQUARES,
        price: quiet.now,
        priceBase: quiet.base,
        lastBuyAt: quiet.at,
        top: top.rows.map((t) => ({ name: t.name, emoji: t.emoji, squares: Number(t.n), you: t.id === playerId })),
        you: { squares: Number(mine.rows[0]?.n ?? 0) },
        serverNow: clock(),
      };
    });
  }

  /** Buy (or recolour, or take over) a batch of squares in one go. All or nothing. */
  async function paint(playerId: string, cellsRaw: unknown, colorRaw: unknown): Promise<WallPaintResult> {
    const color = Number(colorRaw);
    if (!Number.isInteger(color) || color < 0 || color >= WALL_PALETTE.length) throw new WallError("Unknown colour.");
    if (!Array.isArray(cellsRaw) || cellsRaw.length === 0 || cellsRaw.length > WALL.maxBatch * 2) throw new WallError(`Pick between 1 and ${WALL.maxBatch} squares.`);
    const seen = new Set<number>();
    for (const c of cellsRaw as { x?: unknown; y?: unknown }[]) {
      const x = Number(c?.x);
      const y = Number(c?.y);
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= WALL.w || y >= WALL.h) throw new WallError("That square is off the wall.");
      seen.add(y * WALL.w + x);
    }
    if (seen.size > WALL.maxBatch) throw new WallError(`Pick at most ${WALL.maxBatch} squares at a time.`);
    const indices = [...seen].sort((a, b) => a - b);

    return db.transaction(async (tx) => {
      // Lock squares in a fixed order so two big batches can never deadlock.
      for (const i of indices) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`wall:${i}`}))`);
      let claimed = await claimedCount(tx);
      const state = await priceState(tx, claimed);
      let price = state.now;
      let bought = false;
      let total = 0;
      let paid = 0;
      const royalties = new Map<string, number>();
      for (const i of indices) {
        const x = i % WALL.w;
        const y = Math.floor(i / WALL.w);
        const found = await tx.execute<{ owner_id: string | null }>(sql`select owner_id from pixel_wall where x = ${x} and y = ${y} for update`);
        const owner = found.rows[0]?.owner_id ?? null;
        if (owner === playerId) {
          total += WALL.recolorCost;
          await tx.execute(sql`update pixel_wall set color = ${color}, updated_at = now() where x = ${x} and y = ${y}`);
          continue;
        }
        const cost = price;
        total += cost;
        bought = true;
        if (owner) {
          const cut = Math.floor(cost * WALL.royaltyPct);
          paid += cut;
          royalties.set(owner, (royalties.get(owner) ?? 0) + cut);
        } else {
          claimed += 1;
          if (Math.floor(claimed / WALL.squaresPerStep) > Math.floor((claimed - 1) / WALL.squaresPerStep)) price += 1; // the normal rise
        }
        await tx.execute(sql`
          insert into pixel_wall (x, y, owner_id, color, updated_at) values (${x}, ${y}, ${playerId}, ${color}, now())
          on conflict (x, y) do update set owner_id = excluded.owner_id, color = excluded.color, updated_at = now()`);
      }
      const debited = await tx.execute(sql`update players set clicks = clicks - ${total} where id = ${playerId} and clicks >= ${total} returning clicks`);
      if (debited.rows.length === 0) throw new WallError(`That costs ${total.toLocaleString("en-US")} clicks and you don't have enough.`);
      // a purchase keeps the price where it had fallen to (plus the normal rise) and pauses the fall for the grace period
      if (bought) await tx.execute(sql`insert into wall_state (id, last_buy_ms, price) values (1, ${clock()}, ${price}) on conflict (id) do update set last_buy_ms = excluded.last_buy_ms, price = excluded.price`);
      for (const [owner, amount] of royalties) {
        if (amount > 0) await tx.execute(sql`update players set clicks = clicks + ${amount} where id = ${owner}`);
      }
      return { cost: total, count: indices.length, claimed, paid, balance: await balanceOf(tx, playerId), price: bought ? price : state.now };
    });
  }

  return { view, paint };
}
