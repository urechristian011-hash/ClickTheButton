// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.

export const HIDDEN_CARD = -1;
export const RANK_LABELS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
export const SUIT_SYMBOLS = ["\u2663", "\u2666", "\u2665", "\u2660"];
export const rankOf = (card) => card % 13;
export const suitOf = (card) => Math.floor(card / 13);
export const isRedSuit = (card) => suitOf(card) === 1 || suitOf(card) === 2;
export const cardLabel = (card) => `${RANK_LABELS[rankOf(card)]}${SUIT_SYMBOLS[suitOf(card)]}`;
export function newDeck(decks = 1) {
  const cards = [];
  for (let d = 0; d < decks; d += 1) {
    for (let c = 0; c < 52; c += 1) cards.push(c);
  }
  return cards;
}
export function shuffle(items, rng) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = rng.int(i + 1);
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}
const BASE = 13;
const FIVE_CARD_CATEGORY_UNIT = BASE ** 5;
export const POKER_CATEGORY_NAMES = [
  "High card",
  "Pair",
  "Two pair",
  "Three of a kind",
  "Straight",
  "Flush",
  "Full house",
  "Four of a kind",
  "Straight flush",
];
export function evaluate5(cards) {
  const ranks = cards.map(rankOf).sort((a, b) => b - a);
  const flush = cards.every((c) => suitOf(c) === suitOf(cards[0]));
  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const byGroup = groups.map((g) => g[0]);
  let straightHigh = -1;
  if (counts.size === 5) {
    if (ranks[0] - ranks[4] === 4) straightHigh = ranks[0];
    else if (ranks[0] === 12 && ranks[1] === 3 && ranks[2] === 2 && ranks[3] === 1 && ranks[4] === 0) {
      straightHigh = 3;
    }
  }
  let category;
  let tiebreak;
  if (straightHigh >= 0 && flush) {
    category = 8;
    tiebreak = [straightHigh];
  } else if (groups[0][1] === 4) {
    category = 7;
    tiebreak = byGroup;
  } else if (groups[0][1] === 3 && groups[1][1] === 2) {
    category = 6;
    tiebreak = byGroup;
  } else if (flush) {
    category = 5;
    tiebreak = ranks;
  } else if (straightHigh >= 0) {
    category = 4;
    tiebreak = [straightHigh];
  } else if (groups[0][1] === 3) {
    category = 3;
    tiebreak = byGroup;
  } else if (groups[0][1] === 2 && groups[1][1] === 2) {
    category = 2;
    tiebreak = byGroup;
  } else if (groups[0][1] === 2) {
    category = 1;
    tiebreak = byGroup;
  } else {
    category = 0;
    tiebreak = ranks;
  }
  let score = category;
  for (let i = 0; i < 5; i += 1) score = score * BASE + (tiebreak[i] ?? 0);
  return score;
}
export function evaluateBest(cards) {
  if (cards.length === 5) return evaluate5(cards);
  let best = -1;
  const n = cards.length;
  for (let a = 0; a < n - 4; a += 1) {
    for (let b = a + 1; b < n - 3; b += 1) {
      for (let c = b + 1; c < n - 2; c += 1) {
        for (let d = c + 1; d < n - 1; d += 1) {
          for (let e = d + 1; e < n; e += 1) {
            const score = evaluate5([cards[a], cards[b], cards[c], cards[d], cards[e]]);
            if (score > best) best = score;
          }
        }
      }
    }
  }
  return best;
}
export function pokerCategory(score) {
  return Math.floor(score / FIVE_CARD_CATEGORY_UNIT);
}
export function pokerHandName(score) {
  const category = pokerCategory(score);
  if (category === 8) {
    const high = Math.floor(score / BASE ** 4) % BASE;
    if (high === 12) return "Royal flush";
  }
  return POKER_CATEGORY_NAMES[category] ?? "High card";
}
export const THREE_CARD_NAMES = ["High card", "Pair", "Flush", "Straight", "Three of a kind", "Straight flush"];
export function evaluate3(cards) {
  const ranks = cards.map(rankOf).sort((a, b) => b - a);
  const flush = cards.every((c) => suitOf(c) === suitOf(cards[0]));
  const distinct = new Set(ranks).size === 3;
  let straightHigh = -1;
  if (distinct) {
    if (ranks[0] - ranks[2] === 2) straightHigh = ranks[0];
    else if (ranks[0] === 12 && ranks[1] === 1 && ranks[2] === 0) straightHigh = 1;
  }
  let category;
  let tiebreak;
  if (straightHigh >= 0 && flush) {
    category = 5;
    tiebreak = [straightHigh];
  } else if (ranks[0] === ranks[2]) {
    category = 4;
    tiebreak = [ranks[0]];
  } else if (straightHigh >= 0) {
    category = 3;
    tiebreak = [straightHigh];
  } else if (flush) {
    category = 2;
    tiebreak = ranks;
  } else if (ranks[0] === ranks[1] || ranks[1] === ranks[2]) {
    category = 1;
    const pair = ranks[0] === ranks[1] ? ranks[0] : ranks[1];
    const kicker = ranks[0] === ranks[1] ? ranks[2] : ranks[0];
    tiebreak = [pair, kicker];
  } else {
    category = 0;
    tiebreak = ranks;
  }
  let score = category;
  for (let i = 0; i < 3; i += 1) score = score * BASE + (tiebreak[i] ?? 0);
  return score;
}
export function threeCardCategory(score) {
  return Math.floor(score / BASE ** 3);
}
export function threeCardHandName(score) {
  return THREE_CARD_NAMES[threeCardCategory(score)] ?? "High card";
}
export function blackjackCardValue(card) {
  const rank = rankOf(card);
  if (rank === 12) return 11;
  if (rank >= 8) return 10;
  return rank + 2;
}
export function blackjackValue(cards) {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    total += blackjackCardValue(card);
    if (rankOf(card) === 12) aces += 1;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return { total, soft: aces > 0 };
}
