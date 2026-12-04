import { FRET_MAX } from "./caps";

/** Wall of Fame: the top three of each board get a permanent-while-you-hold-it click boost. */
export const BOARD_SIZE = 10;
/** Extra clicks per click for 1st, 2nd and 3rd place. A player on both boards gets the bigger one (no stacking). */
export const BOOSTS = [3, 2, 1] as const;
/** A song takes a while to play; refuse score reports that arrive faster than a human could finish one. */
export const MIN_SUBMIT_GAP_MS = 40_000;

export function boostForRank(rank: number): number {
  return rank >= 1 && rank <= BOOSTS.length ? BOOSTS[rank - 1] : 0;
}

export const FRET_DIFFS = ["easy", "medium", "hard", "expert"] as const;
/** Harder difficulties score more per note, and so do faster note speeds. Keep in sync with public/games/fret-rush.html. */
export const FRET_DIFF_MULT: Record<string, number> = { easy: 1, medium: 1.5, hard: 2, expert: 3 };
export const FRET_MAX_SPEED = 2.5;
/** x0.75 at 1.0x speed, x1 at 1.5x, x1.5 at 2.5x. */
export const fretSpeedMult = (speed: number) => 1 + (speed - 1.5) * 0.5;

/** The most a perfect run could score on this song and difficulty at the fastest speed (0 if the song is unknown). */
export function fretCap(song: string, diff: string): number {
  const key = `${song}:${diff}`;
  if (!Object.prototype.hasOwnProperty.call(FRET_MAX, key)) return 0;
  return Math.ceil(FRET_MAX[key] * (FRET_DIFF_MULT[diff] ?? 1) * fretSpeedMult(FRET_MAX_SPEED));
}

export type FretScore = { song: string; diff: string; score: number; stars: number };

/** Returns an error message, or null when the report is believable. */
export function checkFretScore(input: unknown): { ok: true; value: FretScore } | { ok: false; error: string } {
  const v = (input ?? {}) as Record<string, unknown>;
  const song = typeof v.song === "string" ? v.song : "";
  const diff = typeof v.diff === "string" ? v.diff : "";
  const score = typeof v.score === "number" ? Math.floor(v.score) : NaN;
  const stars = typeof v.stars === "number" ? Math.floor(v.stars) : NaN;
  const cap = fretCap(song, diff);
  if (!cap) return { ok: false, error: "Unknown song." };
  if (!Number.isFinite(score) || score < 1) return { ok: false, error: "No score." };
  if (!Number.isFinite(stars) || stars < 1 || stars > 5) return { ok: false, error: "Bad star rating." };
  if (score > cap) return { ok: false, error: "That score is higher than the song allows." };
  return { ok: true, value: { song, diff, score, stars } };
}

/** The boost each player gets, given both boards' top players (best rank wins; ranks are 1-based). */
export function boostsFrom(boards: string[][]): Map<string, number> {
  const out = new Map<string, number>();
  for (const board of boards) {
    board.slice(0, BOOSTS.length).forEach((id, i) => {
      out.set(id, Math.max(out.get(id) ?? 0, boostForRank(i + 1)));
    });
  }
  return out;
}
