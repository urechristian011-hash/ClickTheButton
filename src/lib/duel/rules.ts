/** Dusk Duel World Cup + Dusk Duel score rules. Pure functions: no database, no clock. */

/** Dec 17 2026, 4:30 PM Mountain Standard Time (UTC-7) = 23:30 UTC. */
export const CUP_START_MS = Date.UTC(2026, 11, 17, 23, 30, 0);
export const CUP_START_ISO = new Date(CUP_START_MS).toISOString();
/** Gap between two accepted score reports from the same player. */
export const SCORE_GAP_MS = 25_000;
/** If only one player reports a match and the other stays silent this long, the single report stands. */
export const AUTO_ACCEPT_MS = 10 * 60_000;
export const SCORE_MAX = 3100;

export type ScoreInput = { roundsLost: number; hp: number; secs: number };
export type ScoreCheck = { ok: true; score: number; input: ScoreInput } | { ok: false; error: string };

/**
 * A Dusk Duel score for one won best-of-three against the bot, recomputed here from the raw numbers the
 * game reports (never trusted as a finished score):
 *   1000 for the win + 5 per point of health left in the rounds won (max 200) + 500 for not losing a round
 *   + 4 per second under 150 spent fighting.  Range 1000 … 3100.
 */
export function checkDuelScore(raw: unknown): ScoreCheck {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Bad score." };
  const r = raw as Record<string, unknown>;
  const roundsLost = Number(r.roundsLost);
  const hp = Number(r.hp);
  const secs = Number(r.secs);
  if (![roundsLost, hp, secs].every(Number.isFinite)) return { ok: false, error: "Bad score." };
  if (roundsLost !== 0 && roundsLost !== 1) return { ok: false, error: "Only won matches count." };
  if (hp < 0 || hp > 200) return { ok: false, error: "Bad score." };
  if (secs < 10 || secs > 600) return { ok: false, error: "That match was too short or too long to count." };
  const score = 1000 + Math.round(hp) * 5 + (roundsLost === 0 ? 500 : 0) + Math.max(0, 150 - Math.round(secs)) * 4;
  return { ok: true, score: Math.min(SCORE_MAX, score), input: { roundsLost, hp, secs } };
}

export function bracketSize(entrants: number): number {
  let n = 2;
  while (n < entrants) n *= 2;
  return n;
}

/** Standard seeding order for a bracket of `n` (power of two): [1, 8, 4, 5, 2, 7, 3, 6] for 8. Pairs sit side by side. */
export function seedOrder(n: number): number[] {
  let order = [1, 2];
  while (order.length < n) {
    const len = order.length * 2;
    order = order.flatMap((s) => [s, len + 1 - s]);
  }
  return order;
}

export function roundName(round: number, rounds: number): string {
  const left = rounds - round;
  if (left === 0) return "Final";
  if (left === 1) return "Semifinals";
  if (left === 2) return "Quarterfinals";
  return `Round ${round}`;
}
