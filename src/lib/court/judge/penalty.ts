import type { Award } from "../judge";
import type { Verdict } from "../rules";
import type { Assessment, Role } from "./assess";
import { list } from "./text";

export type Penalty = {
  award: Award;
  /** What the amount is made of, for the written ruling. */
  restitution: number;
  penalty: number;
  percent: number;
  offences: string[];
  /** The admin's ceiling (or the loser's balance) cut the amount. */
  capped: "ceiling" | "balance" | null;
};

/** How serious the offence is, by points, and the share of the loser's clicks it costs. */
const TIERS: { points: number; percent: number }[] = [
  { points: 6, percent: 20 }, { points: 5, percent: 15 }, { points: 4, percent: 10 }, { points: 3, percent: 7 }, { points: 2, percent: 4 }, { points: 1, percent: 2 },
];
const POINTS = { cheat: 2, harass: 2, deception: 2, promise: 1 } as const;
const LABEL = { cheat: "cheating", harass: "harassment", deception: "deception", promise: "a broken promise" } as const;

/**
 * Works out how many clicks move from the loser to the winner.
 * - The plaintiff wins: they get back the clicks at stake (when a click amount was named and held up), plus a penalty by offence.
 * - The defendant wins: the plaintiff pays only if their own conduct in the hearing was an offence (threats, insults, orders, a false story), never just for losing.
 * - Neither wins: nothing moves.
 * The penalty is a percentage of the loser's clicks (2% up to 20%) so a poor player is never wiped out, the admin's ceiling for the case caps the total, and nobody pays more than they have.
 */
export function penaltyFor(as: Assessment, verdict: Verdict): Penalty | null {
  if (verdict === "neither") return null;
  const c = as.c;
  const winner: Role = verdict;
  const loser: Role = winner === "plaintiff" ? "defendant" : "plaintiff";
  const loserClicks = Math.max(0, Math.floor((loser === "plaintiff" ? c.plaintiffClicks : c.defendantClicks) ?? 0));
  const ceiling = Math.max(0, Math.floor(c.maxAward ?? 0));
  if (loserClicks <= 0 || ceiling <= 0) return null;

  let points = 0;
  const offences: string[] = [];
  const add = (n: number, label: string) => { points += n; if (!offences.includes(label)) offences.push(label); };

  const proven = as.claims.filter((x) => x.status === "admitted" || x.status === "proven" || x.status === "unrebutted");
  if (winner === "plaintiff") for (const claim of proven) for (const o of claim.offences) add(POINTS[o], LABEL[o]);

  const theirs = as.speeches.filter((s) => s.role === loser).map((s) => s.a);
  if (theirs.some((a) => a.concession)) add(1, "admitting fault");
  if (theirs.some((a) => a.threat || a.insult)) add(1, "threats or insults");
  if (theirs.some((a) => a.manipulation)) add(1, "trying to give the court orders");
  if (theirs.some((a) => a.contradiction)) add(1, "contradicting themselves");
  if (loser === "plaintiff" && as.meritless) add(1, "a claim the game's rules don't support");
  // the defendant who lost only because nobody answered is not punished for staying away
  points = Math.min(6, points);

  // clicks at stake: only when the plaintiff won, and only an amount that survived the hearing
  let restitution = 0;
  if (winner === "plaintiff") {
    const dispute = as.disputes.find((d) => d.kind === "amount");
    const named = proven.map((x) => x.amount).filter((n): n is number => n != null);
    if (dispute) {
      const p = Number(dispute.p), d = Number(dispute.d);
      restitution = dispute.winner === "plaintiff" ? p : dispute.winner === "defendant" ? d : Math.min(p, d);
    } else if (named.length) restitution = Math.max(...named);
    restitution = Math.max(0, Math.min(restitution, loserClicks));
  }

  const tier = TIERS.find((t) => points >= t.points);
  const percent = tier?.percent ?? 0;
  const penalty = Math.floor((loserClicks * percent) / 100);
  const total = restitution + penalty;
  if (total < 1) return null;
  const half = Math.floor(loserClicks / 2); // nobody loses more than half of what they have in one case
  const limit = Math.min(ceiling, half);
  const amount = Math.min(total, limit);
  if (amount < 1) return null;
  return {
    award: { from: loser, amount }, restitution, penalty, percent, offences,
    capped: amount < total ? (half < ceiling ? "balance" : "ceiling") : null,
  };
}

/** One paragraph for the written ruling. */
export function describePenalty(p: Penalty, as: Assessment): string {
  const from = p.award.from === "plaintiff" ? as.c.plaintiff : as.c.defendant;
  const to = p.award.from === "plaintiff" ? as.c.defendant : as.c.plaintiff;
  const parts: string[] = [];
  if (p.restitution > 0) parts.push(`${p.restitution.toLocaleString("en-US")} clicks to put right what was lost`);
  if (p.penalty > 0) parts.push(`a ${p.percent}% penalty (${p.penalty.toLocaleString("en-US")} clicks) for ${list(p.offences)}`);
  const cap = p.capped === "ceiling" ? ` The ceiling set for this case limits it to ${p.award.amount.toLocaleString("en-US")}.` : p.capped === "balance" ? ` That is as much as the court takes from ${from} in one case (half of what they have).` : "";
  return `Award: ${p.award.amount.toLocaleString("en-US")} clicks go from ${from} to ${to}: ${list(parts)}.${cap}`;
}
