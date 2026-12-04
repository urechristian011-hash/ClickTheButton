/** What one ticket costs, in clicks. The money goes into the public pot. */
export const TICKET_PRICE = 100;
/** Most tickets one player can hold for a single draw (across all their purchases). */
export const MAX_BUY = 25;
/** The draw is every Sunday at this hour, UTC. */
export const DRAW_DAY_UTC = 0;
export const DRAW_HOUR_UTC = 20;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The first draw time strictly after `now` (epoch ms). */
export function nextDrawAt(now: number): number {
  const d = new Date(now);
  const base = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), DRAW_HOUR_UTC);
  const daysAhead = (DRAW_DAY_UTC - d.getUTCDay() + 7) % 7;
  let t = base + daysAhead * DAY;
  if (t <= now) t += 7 * DAY;
  return t;
}

/** Picks the winning ticket: `entries` is [playerId, ticketCount] in purchase order, `roll` a number in [0, total). */
export function pickWinner(entries: { playerId: string; qty: number }[], roll: number): string | null {
  let left = roll;
  for (const e of entries) {
    if (left < e.qty) return e.playerId;
    left -= e.qty;
  }
  return null;
}
