import type { Judge, Ruling } from "./judge";
import { assess } from "./judge/assess";
import { replyFor } from "./judge/reply";
import { penaltyFor } from "./judge/penalty";
import { decide, explain } from "./judge/ruling";
import { analyze } from "./judge/statement";

export { analyze };
export type { Analysis } from "./judge/statement";

/**
 * Judge Button, the hand-written judge. No AI and no network. See src/lib/court/judge/:
 * lexicon (word lists), text (typos, l33t, negation), statement (sentence-level reading and scoring),
 * assess (claims, disputed facts, house rules for the whole hearing), reply (cross-examination), ruling (decision and written findings).
 * Deterministic: the same hearing always gets the same ruling.
 */
export function totals(c: Parameters<Judge["reply"]>[0], transcript: Parameters<Judge["reply"]>[1]) {
  const as = assess(c, transcript);
  const pA = as.speeches.filter((s) => s.role === "plaintiff").map((s) => s.a);
  const dA = as.speeches.filter((s) => s.role === "defendant").map((s) => s.a);
  return { plaintiff: as.plaintiff, defendant: as.defendant, plaintiffA: pA, defendantA: dA, assessment: as };
}
export type Totals = ReturnType<typeof totals>;

export const ruleJudge: Judge = {
  async reply(c, transcript, speaker, left): Promise<string> {
    return replyFor(assess(c, transcript), speaker, left);
  },
  async verdict(c, transcript): Promise<Ruling> {
    const as = assess(c, transcript);
    const verdict = decide(as);
    const penalty = penaltyFor(as, verdict);
    return { verdict, ruling: explain(as, verdict, penalty), ...(penalty ? { award: penalty.award } : {}) };
  },
};
