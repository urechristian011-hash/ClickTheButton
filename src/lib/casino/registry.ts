// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.
import { blackjackEngine } from "./games/blackjack";
import { lcrEngine } from "./games/lcr";
import { POKER_RULES, drawEngine, holdemEngine } from "./games/poker";
import { rouletteEngine } from "./games/roulette";
import { threeCardEngine } from "./games/threecard";
import { GAME_IDS } from "./types";

export const ENGINES = {
  roulette: rouletteEngine,
  blackjack: blackjackEngine,
  threecard: threeCardEngine,
  lcr: lcrEngine,
  holdem: holdemEngine,
  draw: drawEngine,
};
export function isGameId(value) {
  return typeof value === "string" && GAME_IDS.includes(value);
}
export const POKER_BUY_IN = { min: POKER_RULES.minBuyIn, max: POKER_RULES.maxBuyIn };
