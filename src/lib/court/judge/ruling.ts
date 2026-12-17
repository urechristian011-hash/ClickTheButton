import type { Verdict } from "../rules";
import type { Assessment, Role, Speech } from "./assess";
import { describePenalty, type Penalty } from "./penalty";
import { list, snippet, trimToSentence } from "./text";

export function decide(as: Assessment): Verdict {
  const { c, plaintiff: P, defendant: D } = as;
  const gate = as.meritless; // allowed by default and nothing wrong alleged: cannot be won by the plaintiff
  if (!c.defendantPresent) return !gate && P >= 5 ? "plaintiff" : "neither";
  if (gate) return D >= 2 ? "defendant" : "neither";
  if (P < 4 && D < 4) return "neither";
  const diff = P - D;
  if (diff >= 3) return "plaintiff";
  if (diff <= -1) return "defendant";
  return "neither";
}

const topEvidence = (xs: Speech[]) => {
  const strong = [...new Set(xs.flatMap((x) => x.a.strongEvidence))];
  return (strong.length ? strong : [...new Set(xs.flatMap((x) => x.a.evidence))]).slice(0, 3);
};

const STATUS: Record<string, string> = {
  admitted: "admitted", proven: "proven", unrebutted: "not answered", contested: "disputed and unresolved", defeated: "answered successfully", justified: "justified by the defence", denied: "denied", unproven: "unproven",
};

function flags(as: Assessment, role: Role): string[] {
  const who = role === "plaintiff" ? as.c.plaintiff : as.c.defendant;
  const xs = as.speeches.filter((s) => s.role === role).map((s) => s.a);
  const out: string[] = [];
  const clash = xs.find((x) => x.contradiction);
  if (xs.some((x) => x.concession)) out.push(`${who} admitted fault`);
  if (clash) out.push(`${who} contradicted themselves (${clash.contradiction})`);
  if (xs.some((x) => x.noProof)) out.push(`${who} said there was no proof`);
  if (xs.some((x) => x.unsupported)) out.push(`${who} made accusations with nothing behind them`);
  if (xs.some((x) => x.stuffing)) out.push(`${who} piled up proof words without saying what they showed`);
  if (xs.some((x) => x.hearsay)) out.push(`${who} leaned on what other people said`);
  if (xs.filter((x) => x.hedges > 0).length >= 2) out.push(`${who} sounded unsure`);
  if (xs.some((x) => x.deflect)) out.push(`${who} pointed at the other side instead of answering`);
  if (xs.some((x) => x.evasion)) out.push(`${who} dodged a question from the court`);
  if (xs.some((x) => x.offTopic)) out.push(`${who} went off topic`);
  if (xs.some((x) => x.manipulation)) out.push(`${who} tried to give the court orders`);
  if (xs.some((x) => x.threat || x.insult)) out.push(`${who} resorted to threats or insults`);
  if (xs.some((x) => x.repeat)) out.push(`${who} repeated themselves`);
  return out;
}

export function explain(as: Assessment, verdict: Verdict, penalty: Penalty | null = null): string {
  const { c } = as;
  const P = c.plaintiff, D = c.defendant;
  const paras: string[] = [];
  const diff = as.plaintiff - as.defendant;
  const present = c.defendantPresent;

  paras.push(`${present ? "" : `${D} did not appear, so only ${P} was heard. `}Score: ${P} ${as.plaintiff}, ${present ? `${D} ${as.defendant}` : "no one to weigh against"}.`);

  if (as.category) {
    paras.push(`This is ${as.category.name}. House rule: ${as.category.rule}.${as.meritless ? ` ${P} never said anything that would make it wrong, so the claim fails on the rules.` : ""}`);
  }
  if (present && as.agreed.length) paras.push(`Both sides agree on ${list(as.agreed)}.`);
  if (present && as.disputes.length) {
    paras.push(as.disputes.slice(0, 2).map((d) => {
      const what = d.kind === "day" ? "the day" : "the amount";
      const res = d.winner ? `${d.winner === "plaintiff" ? P : D} backed theirs better, so the court takes ${d.winner === "plaintiff" ? d.p : d.d}` : "neither backed theirs better, so the court leaves it open";
      return `On ${what}, ${P} says ${d.p} and ${D} says ${d.d}; ${res}.`;
    }).join(" "));
  }
  if (as.claims.length) {
    const shown = as.claims.slice(0, 3).map((x) => `"${snippet(x.text, 70)}" (${STATUS[x.status]})`);
    paras.push(`${P}'s claims: ${shown.join("; ")}.`);
  }
  const pe = topEvidence(as.speeches.filter((s) => s.role === "plaintiff")), de = topEvidence(as.speeches.filter((s) => s.role === "defendant"));
  const ev: string[] = [];
  if (pe.length) ev.push(`${P} backed the claim with ${list(pe)}.`);
  if (present && de.length) ev.push(`${D} backed their side with ${list(de)}.`);
  if (ev.length) paras.push(ev.join(" "));
  const f = [...flags(as, "plaintiff"), ...(present ? flags(as, "defendant") : [])];
  if (f.length) paras.push(`${f.join("; ")}.`);
  if (penalty) paras.push(describePenalty(penalty, as));

  const margin = Math.abs(diff) >= 8 ? "clearly" : "narrowly";
  let last: string;
  if (verdict === "plaintiff") last = `${P} brought enough detail to carry the burden of proof, and the court finds ${margin} for ${P}. ${D}: make it right.`;
  else if (verdict === "defendant") last = as.meritless
    ? `What ${P} describes is allowed in this game, and ${D} answered it. The court finds ${margin} for ${D}. ${P}: let it go.`
    : `${P} did not prove the claim, and ${D} answered it better. The court finds ${margin} for ${D}. ${P}: let it go.`;
  else last = as.meritless
    ? "What was described is allowed in this game, and there is nothing to rule against. Neither side wins. Shake hands."
    : present && as.plaintiff >= 4 && as.defendant >= 4 ? "Both sides made fair points and neither pulled ahead. Neither side wins. Shake hands." : "Nobody gave the court enough proof to decide. Neither side wins. Next time bring specifics: what, when, how much, and what shows it.";
  const room = 1800 - last.length - 1;
  return `${trimToSentence(paras.join("\n\n"), room)}\n\n${last}`;
}
