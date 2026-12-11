import { CATEGORY_WORDS } from "./lexicon";
import { tokens } from "./text";
import type { Sent } from "./statement";

export type Element = "promise" | "deception" | "harass" | "cheat";
export type Category = {
  id: string;
  /** "a canvas dispute" */
  name: string;
  /** What the game's own rules say about this kind of thing, in a sentence the judge can quote. */
  rule: string;
  /** True when the thing complained about is allowed in the game unless one of the `elements` is also alleged. */
  legalByDefault: boolean;
  elements: Element[];
  /** The question to ask a plaintiff whose claim lacks every element. */
  ask: string;
};

/** The Big Button's own rules, as the judge understands them. */
export const CATEGORIES: Record<string, Category> = {
  canvas: {
    id: "canvas", name: "a canvas dispute",
    rule: "anyone may buy any square at its current price, even one somebody else owns, so being outbid or painted over is not wrongdoing by itself",
    legalByDefault: true, elements: ["promise", "deception", "harass", "cheat"],
    ask: "Buying or painting over a square is allowed in this game. What makes this different: a promise, a trick, an offensive picture, or cheating?",
  },
  gambling: {
    id: "gambling", name: "a gambling dispute",
    rule: "lottery and casino results are random and losses are never refunded, so a bad result is not wrongdoing",
    legalByDefault: true, elements: ["cheat", "deception"],
    ask: "Bad luck isn't wrongdoing in this game. Are you claiming someone cheated or tricked you?",
  },
  transfer: {
    id: "transfer", name: "a clicks transfer dispute",
    rule: "clicks sent to another player are a gift and final, unless there was an agreement to pay them back or someone was tricked",
    legalByDefault: true, elements: ["promise", "deception"],
    ask: "Clicks you send are a gift unless there was an agreement. Did you agree to terms, or were you tricked?",
  },
  tournament: {
    id: "tournament", name: "a tournament dispute",
    rule: "duel scores and bracket results are decided by play, so losing is not wrongdoing unless someone cheated or broke an agreement",
    legalByDefault: true, elements: ["cheat", "deception", "promise"],
    ask: "Losing a match isn't wrongdoing. Are you claiming cheating or a broken agreement?",
  },
  harassment: {
    id: "harassment", name: "a harassment complaint",
    rule: "spam, insults and threats break the message rules",
    legalByDefault: false, elements: ["harass"], ask: "",
  },
  cheating: {
    id: "cheating", name: "a cheating accusation",
    rule: "cheating and exploits are for the admins, and this court weighs only accusations that come with evidence",
    legalByDefault: false, elements: ["cheat"], ask: "",
  },
  account: {
    id: "account", name: "an account dispute",
    rule: "accounts are personal, and taking over or sharing someone else's account is not allowed",
    legalByDefault: false, elements: [], ask: "",
  },
};

/** What kind of dispute the filing is about: the category whose words appear most in the title and grievance. */
export function categorize(title: string, grievance: string): Category | null {
  const toks = tokens(`${title} ${grievance}`);
  let best: { id: string; n: number } | null = null;
  for (const [id, words] of Object.entries(CATEGORY_WORDS)) {
    const set = new Set(words);
    const n = toks.filter((t) => set.has(t)).length;
    if (n > 0 && (!best || n > best.n)) best = { id, n };
  }
  return best ? CATEGORIES[best.id] ?? null : null;
}

export const hasElement = (s: Sent, e: Element): boolean => (e === "promise" ? s.promise : e === "deception" ? s.deception : e === "harass" ? s.harass : s.cheat);
