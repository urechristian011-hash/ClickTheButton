/** What the embedded games pay. Rewards only ever add clicks — nothing in a game can take them away. */
export type GameId = "dusk-duel" | "dustline-tanks" | "fret-rush" | "among-c";

export const GAMES: Record<GameId, { name: string; rewards: Record<string, { clicks: number; minGapMs: number; label: string }> }> = {
  "dusk-duel": {
    name: "Dusk Duel",
    rewards: {
      round: { clicks: 50, minGapMs: 8000, label: "round won" },
      match: { clicks: 1000, minGapMs: 45000, label: "match won" },
    },
  },
  "dustline-tanks": {
    name: "Dustline Tanks",
    rewards: {
      kill: { clicks: 100, minGapMs: 2000, label: "tank destroyed" },
    },
  },
  "fret-rush": {
    name: "Fret Rush",
    rewards: {
      clear_easy: { clicks: 200, minGapMs: 50000, label: "song cleared (easy)" },
      clear_medium: { clicks: 400, minGapMs: 50000, label: "song cleared (medium)" },
      clear_hard: { clicks: 600, minGapMs: 50000, label: "song cleared (hard)" },
      clear_expert: { clicks: 1000, minGapMs: 50000, label: "song cleared (expert)" },
      five_star: { clicks: 800, minGapMs: 50000, label: "five-star show" },
    },
  },
  "among-c": {
    name: "Among C",
    rewards: {
      tasks: { clicks: 300, minGapMs: 45000, label: "all your tasks done" },
      win: { clicks: 800, minGapMs: 60000, label: "match won" },
      online: { clicks: 400, minGapMs: 60000, label: "online match played to the end" },
    },
  },
};

/** A game page runs in the browser, so reports are untrusted: cap what any one player can earn per window. */
export const WINDOW_MS = 60 * 60 * 1000;
export const WINDOW_CAP = 10000;

export type RewardState = { windowStart: number; earned: number; last: Record<string, number> };

export type Decision =
  | { ok: true; clicks: number; next: RewardState }
  | { ok: false; reason: "unknown" | "too_fast" | "cap"; retryMs?: number; next: RewardState };

export function isGameId(value: unknown): value is GameId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(GAMES, value);
}

export function decideReward(prev: RewardState, now: number, game: unknown, event: unknown): Decision {
  const state: RewardState = { windowStart: prev.windowStart, earned: prev.earned, last: { ...prev.last } };
  if (!isGameId(game) || typeof event !== "string" || !Object.prototype.hasOwnProperty.call(GAMES[game].rewards, event)) {
    return { ok: false, reason: "unknown", next: state };
  }
  const rule = GAMES[game].rewards[event];
  if (now - state.windowStart >= WINDOW_MS || now < state.windowStart) {
    state.windowStart = now;
    state.earned = 0;
  }
  const kind = `${game}:${event}`;
  const since = now - (state.last[kind] ?? 0);
  if (since < rule.minGapMs) return { ok: false, reason: "too_fast", retryMs: rule.minGapMs - since, next: state };
  const room = WINDOW_CAP - state.earned;
  if (room <= 0) return { ok: false, reason: "cap", retryMs: state.windowStart + WINDOW_MS - now, next: state };
  const clicks = Math.min(rule.clicks, room);
  state.earned += clicks;
  state.last[kind] = now;
  return { ok: true, clicks, next: state };
}
