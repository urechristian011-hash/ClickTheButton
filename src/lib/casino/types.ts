// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.

export const CASINO_GAME_IDS = ["blackjack", "roulette", "lcr", "holdem", "draw", "threecard"];
export const GAME_IDS = CASINO_GAME_IDS;
export const GAME_INFO = {
  blackjack: {
    name: "Blackjack",
    emoji: "\u{1F0CF}",
    blurb: "Beat the dealer to 21. Blackjack pays 3:2. Hit, stand, double or split.",
  },
  roulette: {
    name: "Roulette",
    emoji: "\u{1F3A1}",
    blurb: "European single-zero wheel. Bet numbers, colors, dozens and columns.",
  },
  lcr: {
    name: "Left Center Right",
    emoji: "\u{1F3B2}",
    blurb: "Roll the dice and pass your chips around. Last player holding chips takes the pot.",
  },
  holdem: {
    name: "Texas Hold'em",
    emoji: "\u2660\uFE0F",
    blurb: "No-limit poker. Two hole cards, five on the board, best hand wins.",
  },
  draw: {
    name: "Five-Card Draw",
    emoji: "\u{1F0A1}",
    blurb: "Bet, swap up to three cards, bet again. Classic draw poker.",
  },
  threecard: {
    name: "Three Card Poker",
    emoji: "\u{1F3B4}",
    blurb: "Ante up, look at your three cards, then play or fold against the dealer.",
  },
};
export const CHIPS = [5, 25, 100, 500, 2500];
