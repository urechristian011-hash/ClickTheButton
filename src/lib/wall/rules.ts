/**
 * The Wall: one huge canvas for the whole site. Every square costs clicks, and the price of a
 * square depends on how many squares have been claimed so far — the more of the wall that is
 * taken, the more the next one costs. Buying a square somebody else owns pays them 80%.
 * When nobody buys a square for a while the price falls (see `decayPrice`). A purchase does NOT put the
 * price back up to full: it only pauses the fall for an hour and raises the price by the normal amount
 * (+1 for every 10 newly claimed squares) from wherever it had fallen to.
 */
export const WALL = {
  w: 200,
  h: 120,
  basePrice: 5,
  /** Every this-many claimed squares raises the price by 1 click. */
  squaresPerStep: 10,
  royaltyPct: 0.8,
  recolorCost: 1,
  maxBatch: 300,
  /** Quiet time (no square bought or taken over) before the price starts to fall. */
  idleGraceMs: 60 * 60 * 1000,
  /** After that, the price drops one step every this long while it stays quiet. */
  idleStepMs: 60 * 60 * 1000,
  /** Each step multiplies the price by this. */
  idleFactor: 0.9,
  /** The price never falls below this. */
  minPrice: 1,
} as const;

export const WALL_SQUARES = WALL.w * WALL.h;

export const WALL_PALETTE = [
  "#0f172a", "#f8fafc", "#94a3b8", "#475569", "#ef4444", "#f97316", "#facc15", "#a3e635",
  "#22c55e", "#14b8a6", "#06b6d4", "#3b82f6", "#6366f1", "#a855f7", "#ec4899", "#78350f",
] as const;

/** Price of the next newly-claimed (or taken-over) square when `claimed` squares are already owned. */
export function wallPrice(claimed: number): number {
  return WALL.basePrice + Math.floor(Math.max(0, claimed) / WALL.squaresPerStep);
}

/** The price after `idleMs` of nobody buying: one 10% drop per step (see `idleSteps`), never below `minPrice`. */
export function decayPrice(price: number, idleMs: number): number {
  let p = Math.max(WALL.minPrice, Math.round(price));
  for (let s = idleSteps(idleMs); s > 0 && p > WALL.minPrice; s--) p = Math.max(WALL.minPrice, Math.min(p - 1, Math.round(p * WALL.idleFactor))); // always at least 1 click lower
  return p;
}

/** How many price drops have happened after `idleMs` without anybody buying a square. */
export function idleSteps(idleMs: number): number {
  if (!Number.isFinite(idleMs) || idleMs < WALL.idleGraceMs) return 0;
  return 1 + Math.floor((idleMs - WALL.idleGraceMs) / WALL.idleStepMs);
}

export type WallCell = { x: number; y: number };

/**
 * What a batch of squares will cost. Unowned squares raise the price as the batch goes on, taking
 * over someone else's square costs the current price without raising it, recolouring your own is cheap.
 */
export function quoteBatch(
  cells: { owned: "none" | "mine" | "other" }[],
  claimed: number,
  price: number = wallPrice(claimed),
): { cost: number; newClaims: number; price: number } {
  let cost = 0;
  let n = claimed;
  let p = price;
  for (const c of cells) {
    if (c.owned === "mine") cost += WALL.recolorCost;
    else {
      cost += p;
      if (c.owned === "none") {
        n += 1;
        // the normal rise: +1 every `squaresPerStep` claimed squares
        if (Math.floor(n / WALL.squaresPerStep) > Math.floor((n - 1) / WALL.squaresPerStep)) p += 1;
      }
    }
  }
  return { cost, newClaims: n - claimed, price: p };
}

/** Each owned wall square makes every click worth this much more. */
export const CLICK_BONUS_PER_SQUARE = 0.001;

/** Value of one click for a player who owns `squares` wall squares. */
export function clickValue(squares: number): number {
  const n = Math.max(0, Math.floor(Number.isFinite(squares) ? squares : 0));
  return Math.round((1 + n * CLICK_BONUS_PER_SQUARE) * 1000) / 1000;
}
