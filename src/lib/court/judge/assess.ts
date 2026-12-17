import type { JudgeCase, JudgeLine } from "../judge";
import { type Category, categorize, hasElement } from "./knowledge";
import { type AskKind, type Analysis, type Sent, analyze } from "./statement";
import { contentWords, overlap } from "./text";

export type Role = "plaintiff" | "defendant";
export type Speech = { role: Role; text: string; a: Analysis; n: number };

export type ClaimStatus = "admitted" | "proven" | "unrebutted" | "contested" | "defeated" | "justified" | "denied" | "unproven";
export type Claim = {
  text: string; /** What the claim accuses the defendant of. */ offences: ("cheat" | "harass" | "deception" | "promise")[]; /** Largest click amount named in the claim, if any. */ amount: number | null;
  support: number; counter: number; defence: "none" | "denied" | "countered" | "justified" | "admitted";
  status: ClaimStatus; /** Score change for plaintiff / defendant from this claim. */ p: number; d: number;
};
export type Dispute = { kind: "day" | "amount"; p: string; d: string; pWeight: number; dWeight: number; winner: Role | null };

export type Assessment = {
  c: JudgeCase;
  speeches: Speech[];
  category: Category | null;
  /** The category is allowed by default and the plaintiff never alleged what would make it wrong. */
  meritless: boolean;
  claims: Claim[];
  disputes: Dispute[];
  agreed: string[];
  statement: { plaintiff: number; defendant: number };
  issues: { plaintiff: number; defendant: number };
  plaintiff: number;
  defendant: number;
  /** Questions the judge asked each side that are still waiting for an answer. */
  pending: { plaintiff: AskKind[]; defendant: AskKind[] };
};

/** What question(s) a judge reply asked, read back from its wording. */
export function asksIn(judgeText: string): AskKind[] {
  const out: AskKind[] = [];
  if (/When exactly did this happen\?/.test(judgeText)) out.push("when");
  if (/How many clicks/.test(judgeText)) out.push("amount");
  if (/What can you show to back that up\?/.test(judgeText)) out.push("proof");
  if (/Which is it\?/.test(judgeText)) out.push("which");
  if (/What shows yours\?/.test(judgeText)) out.push("dispute");
  if (/Do you deny it\?/.test(judgeText)) out.push("deny");
  if (/What makes this different|Are you claiming|Did you agree to terms/.test(judgeText)) out.push("rule");
  if (/Are you sure\?/.test(judgeText)) out.push("sure");
  return out;
}

const weightNear = (sents: Sent[], i: number) => Math.max(sents[i].weight, sents[i - 1]?.weight ?? 0, sents[i + 1]?.weight ?? 0);

export function assess(c: JudgeCase, transcript: JudgeLine[]): Assessment {
  const names = `${c.title} ${c.plaintiff} ${c.defendant}`;
  const speeches: Speech[] = [];
  const before: Record<Role, string[]> = { plaintiff: [], defendant: [] };
  const asked: Record<Role, AskKind[]> = { plaintiff: [], defendant: [] };
  const seen: string[] = [c.grievance];
  const count: Record<Role, number> = { plaintiff: 0, defendant: 0 };

  // the filing is the plaintiff's opening statement
  speeches.push({ role: "plaintiff", text: c.grievance, a: analyze(c.grievance), n: 0 });
  before.plaintiff.push(c.grievance);

  let last: Role | null = null;
  for (const line of transcript) {
    if (line.role === "judge") {
      if (last) asked[last] = asksIn(line.body);
      continue;
    }
    const role = line.role;
    const topic = contentWords(`${names} ${seen.join(" ")}`);
    const a = analyze(line.body, before[role], topic, asked[role]);
    asked[role] = [];
    speeches.push({ role, text: line.body, a, n: ++count[role] });
    before[role].push(line.body);
    seen.push(line.body);
    last = role;
  }

  const P = speeches.filter((s) => s.role === "plaintiff");
  const D = speeches.filter((s) => s.role === "defendant");
  const pSents: { s: Sent; sp: number; i: number }[] = [];
  P.forEach((sp, spi) => sp.a.sents.forEach((s, i) => pSents.push({ s, sp: spi, i })));
  const dSents: { s: Sent; sp: number; i: number }[] = [];
  D.forEach((sp, spi) => sp.a.sents.forEach((s, i) => dSents.push({ s, sp: spi, i })));

  // ---- what kind of case, and does the plaintiff allege anything the game's rules treat as wrong?
  const category = categorize(c.title, c.grievance);
  let meritless = false;
  if (category?.legalByDefault) {
    const alleged = pSents.some(({ s }) => category.elements.some((e) => hasElement(s, e))) || dSents.some(({ s }) => s.concede && category.elements.some((e) => hasElement(s, e)));
    meritless = !alleged;
  }

  // ---- the claims: the plaintiff's sentences that actually assert something
  const candidates = pSents.filter(({ s }) => s.stems.size >= 3 && (s.accuse || s.deception || s.promise || s.harass || s.cheat || s.amounts.length > 0 || s.days.length > 0));
  const picked: typeof candidates = [];
  for (const cand of candidates) {
    if (picked.length >= 4) break;
    if (picked.some((x) => overlap(cand.s.stems, x.s.stems) / Math.min(cand.s.stems.size, x.s.stems.size) > 0.6)) continue;
    picked.push(cand);
  }
  const concessions = dSents.filter(({ s }) => s.concede);
  const claims: Claim[] = picked.map((cl, k) => {
    // support: the plaintiff's own sentences about this (or right beside it) that carry evidence
    let support = 0;
    for (const o of pSents) {
      const same = o.sp === cl.sp && Math.abs(o.i - cl.i) <= 1;
      if (same || overlap(cl.s.stems, o.s.stems) >= 2) support += o.s.weight;
    }
    support = Math.min(6, support);
    // the defendant's answer
    const answers = dSents.filter(({ s }) => overlap(cl.s.stems, s.stems) >= 2 || (overlap(cl.s.stems, s.stems) >= 1 && (s.deny || s.concede)));
    let defence: Claim["defence"] = "none";
    let counter = 0;
    const conceded = concessions.some((x) => overlap(cl.s.stems, x.s.stems) >= 1) || (k === 0 && concessions.length > 0);
    if (conceded) defence = "admitted";
    else if (answers.length) {
      counter = Math.min(6, answers.reduce((m, x) => Math.max(m, weightNear(D[x.sp].a.sents, x.i)), 0) + (answers.length > 1 ? 1 : 0));
      defence = counter >= 1 ? "countered" : answers.some((x) => x.s.justify) ? "justified" : "denied";
    }
    const absent = !c.defendantPresent;
    let status: ClaimStatus, p = 0, d = 0;
    if (defence === "admitted") { status = "admitted"; p = 4; }
    else if (absent) { status = support >= 3 ? "unrebutted" : "unproven"; p = support >= 3 ? 2 : 0; }
    else if (defence === "none" && dSents.some((x) => x.s.weight >= 2)) { status = support >= 2 ? "contested" : "unproven"; }
    else if (defence === "none") { status = support >= 2 ? "unrebutted" : "unproven"; p = support >= 2 ? 2 : 0; d = -1; }
    else if (defence === "justified") { status = "justified"; d = category?.legalByDefault ? 2 : 1; }
    else if (defence === "denied") { status = support >= 3 ? "proven" : support >= 1 ? "contested" : "denied"; p = support >= 3 ? 2 : support >= 1 ? 1 : 0; }
    else { const diff = support - counter; status = diff >= 2 ? "proven" : diff <= -2 ? "defeated" : "contested"; p = diff >= 2 ? 2 : 0; d = diff <= -2 ? 2 : 0; }
    const offences = (["cheat", "harass", "deception", "promise"] as const).filter((e) => cl.s[e]);
    return { text: cl.s.text, offences, amount: cl.s.amounts.length ? Math.max(...cl.s.amounts) : null, support, counter, defence, status, p, d };
  });

  // ---- facts the sides disagree about (and who backed theirs better), and facts they agree on
  const disputes: Dispute[] = [];
  const dedupe = new Set<string>();
  for (const pp of pSents) for (const dd of dSents) {
    const isClaim = picked.some((x) => x.s === pp.s);
    if (overlap(pp.s.stems, dd.s.stems) < 2 && !(isClaim && dd.s.words <= 12)) continue;
    const check = (kind: "day" | "amount", pv: string | undefined, dv: string | undefined) => {
      if (!pv || !dv || pv === dv || dedupe.has(`${kind}|${pv}|${dv}`)) return;
      dedupe.add(`${kind}|${pv}|${dv}`);
      const pW = Math.max(0, weightNear(P[pp.sp].a.sents, pp.i) - (pp.s.hedge > 0 ? 1 : 0)), dW = Math.max(0, weightNear(D[dd.sp].a.sents, dd.i) - (dd.s.hedge > 0 ? 1 : 0));
      disputes.push({ kind, p: pv, d: dv, pWeight: pW, dWeight: dW, winner: pW - dW >= 2 ? "plaintiff" : dW - pW >= 2 ? "defendant" : null });
    };
    if (pp.s.days.length === 1 && dd.s.days.length === 1) check("day", pp.s.days[0], dd.s.days[0]);
    if (pp.s.amounts.length === 1 && dd.s.amounts.length === 1) check("amount", String(pp.s.amounts[0]), String(dd.s.amounts[0]));
  }
  const pAmt = new Set(pSents.flatMap(({ s }) => s.amounts)), pDay = new Set(pSents.flatMap(({ s }) => s.days));
  const agreed: string[] = [];
  const amt = [...new Set(dSents.flatMap(({ s }) => s.amounts).filter((n) => pAmt.has(n)))];
  if (amt.length) agreed.push(`the amount of ${amt.slice(0, 2).map((n) => n.toLocaleString("en-US")).join(" and ")}`);
  const day = [...new Set(dSents.flatMap(({ s }) => s.days).filter((x) => pDay.has(x)))];
  if (day.length) agreed.push(`the day (${day.slice(0, 2).join(" and ")})`);

  // ---- totals
  const sum = (xs: Speech[]) => xs.reduce((t, x) => t + x.a.score, 0);
  const cap = (n: number) => Math.max(-8, Math.min(8, n));
  const remedy = P[0]?.a.remedy ? 1 : 0;
  const issues = {
    plaintiff: cap(claims.reduce((t, x) => t + x.p, 0) + disputes.filter((x) => x.winner === "plaintiff").length * 2),
    defendant: cap(claims.reduce((t, x) => t + x.d, 0) + disputes.filter((x) => x.winner === "defendant").length * 2),
  };
  const statement = { plaintiff: sum(P) + remedy, defendant: sum(D) };
  const plaintiff = statement.plaintiff + issues.plaintiff - (meritless ? 6 : 0);
  const defendant = statement.defendant + issues.defendant;

  return {
    c, speeches, category, meritless, claims, disputes, agreed, statement, issues, plaintiff, defendant,
    pending: { plaintiff: asked.plaintiff, defendant: asked.defendant },
  };
}
