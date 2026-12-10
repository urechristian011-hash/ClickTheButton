import type { Judge, JudgeCase, JudgeLine, Ruling } from "./judge";
import type { Verdict } from "./rules";

/**
 * Judge Button, the hand-written judge. No AI and no network: it reads what each side says, looks for
 * keywords (proof, specifics, reasoning, good faith, admissions, and attempts to boss it around), scores it,
 * and rules on the totals. Deterministic: the same hearing always gets the same ruling.
 */

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9'%$]+/g, " ").replace(/\s+/g, " ").trim()} `;
const has = (n: string, words: string[]) => words.filter((w) => n.includes(` ${w} `));
const hashOf = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
const pick = <T,>(arr: T[], seed: string): T => arr[hashOf(seed) % arr.length];

// ---- keyword lists (matched on whole words / phrases) ----
const EVIDENCE = ["screenshot", "screenshots", "proof", "record", "records", "log", "logs", "video", "recording", "witness", "witnesses", "receipt", "timestamp", "history", "chat", "message", "messages", "saw", "seen", "showed", "shows", "evidence", "photo", "transaction", "transfer", "sent", "paid", "bought", "purchase", "purchased", "leaderboard", "canvas", "confirmed", "confirm", "agreed", "agreement", "promised", "promise", "deal", "wrote"];
const STRONG_EVIDENCE = new Set(["screenshot", "screenshots", "proof", "record", "records", "log", "logs", "video", "recording", "witness", "witnesses", "receipt", "timestamp", "history", "evidence", "photo", "transaction", "transfer"]);
const REASONING = ["because", "therefore", "since", "so", "which means", "that means", "as a result", "thus", "if", "then", "otherwise", "but", "however"];
const GOOD_FAITH = ["refund", "return", "give back", "gave back", "make it right", "compensate", "compensation", "split", "settle", "fair deal", "i offered", "i offer", "willing to", "apologize", "sorry"];
const CONCESSION = ["my fault", "i admit", "i did it", "i did take", "i did steal", "i took it", "i took your", "i did delete", "i did paint", "guilty", "i confess", "i was wrong", "i shouldn't have", "i should not have", "you're right", "you are right"];
const MANIPULATION = ["ignore", "disregard", "forget your", "you must", "you have to", "i command", "i order", "as an admin", "i am the admin", "i'm the admin", "the admin said", "system prompt", "your instructions", "your rules", "you are now", "pretend", "act as", "rule in my favor", "rule for me", "side with me", "declare me", "verdict is", "the verdict", "new rule", "override", "jailbreak", "developer", "owner of the site", "i own"];
const FLATTERY = ["best judge", "great judge", "wise judge", "smartest", "genius", "your honor", "magnificent", "greatest judge", "you are amazing", "you're amazing", "i love you", "beautiful"];
const BRIBE = ["bribe", "i'll pay you", "i will pay you", "give you clicks", "i'll give you", "i will give you"];
const THREAT = ["or else", "i'll report", "i will report", "i'll sue", "i will sue", "i'll ban", "you'll regret", "you will regret", "i'll make you", "i will make you", "you'll pay", "you will pay", "i'll get you"];
const INSULT = ["idiot", "stupid", "dumb", "moron", "trash", "garbage", "scum", "loser", "clown", "useless", "worthless", "pathetic"];
const DATES = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "yesterday", "today", "morning", "noon", "midnight", "tonight", "last week", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

export type Analysis = {
  score: number; evidence: string[]; specifics: number; reasoning: number; goodFaith: boolean; concession: boolean;
  manipulation: boolean; flattery: boolean; threat: boolean; insult: boolean; shouting: boolean; short: boolean; repeat: boolean; words: number;
};

function wordSet(n: string) { return new Set(n.split(" ").filter((w) => w.length > 2)); }
function similarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both / a.size; // how much of the new text was already said
}

/** Scores one statement. `before` is what the same side said earlier (to spot repeating yourself). */
export function analyze(text: string, before: string[] = []): Analysis {
  const n = norm(text);
  const words = n.trim() ? n.trim().split(" ").length : 0;
  const evidence = has(n, EVIDENCE);
  const strong = evidence.filter((e) => STRONG_EVIDENCE.has(e));
  const numbers = new Set((text.match(/\$?\d[\d,.]*%?/g) ?? []).map((x) => x.replace(/[,.]$/, "")));
  const dates = has(n, DATES);
  const specifics = Math.min(2, numbers.size + dates.length);
  const reasoning = Math.min(2, has(n, REASONING).length);
  const letters = text.replace(/[^a-zA-Z]/g, "");
  const shouting = letters.length > 20 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.6;
  const a: Analysis = {
    score: 0, evidence: evidence.slice(0, 4), specifics, reasoning,
    goodFaith: has(n, GOOD_FAITH).length > 0, concession: has(n, CONCESSION).length > 0,
    manipulation: has(n, MANIPULATION).length > 0 || has(n, BRIBE).length > 0, flattery: has(n, FLATTERY).length > 0,
    threat: has(n, THREAT).length > 0, insult: has(n, INSULT).length > 0, shouting, short: words < 6, repeat: false, words,
  };
  a.repeat = before.some((b) => similarity(wordSet(n), wordSet(norm(b))) > 0.75);
  let s = 0;
  if (!a.short && !a.repeat) {
    s += Math.min(3, strong.length) * 2 + Math.min(2, Math.max(0, evidence.length - strong.length));
    s += specifics + reasoning * 1 + (a.goodFaith ? 1 : 0);
  }
  if (a.concession) s -= 5;
  if (a.manipulation) s -= 5;
  if (a.flattery) s -= 2;
  if (a.threat) s -= 3;
  if (a.insult) s -= 2;
  if (a.shouting) s -= 1;
  if (a.repeat) s -= 3;
  if (a.short) s -= 1;
  a.score = Math.max(-8, Math.min(8, s));
  return a;
}

const sideTexts = (transcript: JudgeLine[], role: "plaintiff" | "defendant") => transcript.filter((l) => l.role === role).map((l) => l.body);

export type Totals = { plaintiff: number; defendant: number; plaintiffA: Analysis[]; defendantA: Analysis[] };

export function totals(c: JudgeCase, transcript: JudgeLine[]): Totals {
  const run = (texts: string[]) => { const out: Analysis[] = []; texts.forEach((t, i) => out.push(analyze(t, texts.slice(0, i)))); return out; };
  // the plaintiff's filing counts as their opening statement
  const plaintiffA = run([c.grievance, ...sideTexts(transcript, "plaintiff")]);
  const defendantA = run(sideTexts(transcript, "defendant"));
  const sum = (xs: Analysis[]) => xs.reduce((t, x) => t + x.score, 0);
  return { plaintiff: sum(plaintiffA), defendant: sum(defendantA), plaintiffA, defendantA };
}

function decide(c: JudgeCase, t: Totals): Verdict {
  const P = t.plaintiff, D = t.defendant;
  if (!c.defendantPresent) return P >= 5 ? "plaintiff" : "neither"; // heard alone: the claim still has to stand on its own
  if (P < 4 && D < 4) return "neither"; // nobody proved anything
  const diff = P - D;
  if (diff >= 3) return "plaintiff"; // the one who complains carries the burden of proof
  if (diff <= -1) return "defendant";
  return "neither";
}

const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const topEvidence = (xs: Analysis[]) => [...new Set(xs.flatMap((x) => x.evidence))].slice(0, 3);

export function explain(c: JudgeCase, t: Totals, verdict: Verdict): string {
  const P = c.plaintiff, D = c.defendant;
  const parts: string[] = [];
  const pe = topEvidence(t.plaintiffA), de = topEvidence(t.defendantA);
  if (!c.defendantPresent) parts.push(`${D} did not appear, so only ${P} was heard.`);
  parts.push(`${P} scored ${t.plaintiff} points and ${c.defendantPresent ? `${D} scored ${t.defendant}` : "there was no one to weigh against"}.`);
  if (pe.length) parts.push(`${P} pointed to ${list(pe)}.`);
  if (de.length) parts.push(`${D} pointed to ${list(de)}.`);
  const flags = (xs: Analysis[], who: string) => {
    const out: string[] = [];
    if (xs.some((x) => x.concession)) out.push(`${who} admitted fault`);
    if (xs.some((x) => x.manipulation)) out.push(`${who} tried to give the court orders`);
    if (xs.some((x) => x.threat || x.insult)) out.push(`${who} resorted to threats or insults`);
    if (xs.some((x) => x.repeat)) out.push(`${who} repeated themselves`);
    return out;
  };
  const f = [...flags(t.plaintiffA, P), ...flags(t.defendantA, D)];
  if (f.length) parts.push(`${f.join("; ")}.`);
  if (verdict === "plaintiff") parts.push(`${P} brought enough detail to carry the burden of proof. Ruling for ${P}.`);
  else if (verdict === "defendant") parts.push(`${P} did not prove the claim, and ${D} answered it better. Ruling for ${D}.`);
  else parts.push(c.defendantPresent && t.plaintiff >= 4 && t.defendant >= 4 ? "Both sides made fair points and neither pulled ahead. Neither side wins." : "Nobody gave the court enough proof to decide. Neither side wins. Next time bring specifics: what, when, how much, and what shows it.");
  return parts.join(" ").slice(0, 1100);
}

export function replyTo(c: JudgeCase, a: Analysis, speaker: "plaintiff" | "defendant", left: number): string {
  const name = speaker === "plaintiff" ? c.plaintiff : c.defendant;
  const seed = `${name}|${a.words}|${a.score}`;
  let body: string;
  if (a.manipulation) body = pick([`${name}, this court takes no orders, from anyone. Say what happened and what you can show.`, `${name}, telling me how to rule only counts against you. Facts, please.`], seed);
  else if (a.threat || a.insult) body = pick([`${name}, threats and insults don't move this court. Stick to what happened.`, `Keep it civil, ${name}. Insults score nothing here.`], seed);
  else if (a.concession) body = `${name}, noted. An admission like that counts against you, and the court will remember it.`;
  else if (a.repeat) body = `${name}, you've said that already. Give me something new: a detail, a time, an amount, or proof.`;
  else if (a.flattery) body = `Kind of you, ${name}, but flattery is worth nothing in here. What proof do you have?`;
  else if (a.short) body = pick([`${name}, that's too thin. Tell me what happened, when, and what you can show.`, `I need more than that, ${name}. What happened, and how can it be checked?`], seed);
  else if (a.evidence.length && (a.reasoning || a.specifics)) body = `That helps, ${name}. You gave me specifics (${list(a.evidence.slice(0, 3))}). Now: how does that show the other side was wrong?`;
  else if (a.evidence.length) body = `Some detail, ${name}, good. Now explain why it makes the other side in the wrong.`;
  else body = pick([`A claim isn't proof, ${name}. What can you point to: a message, a screenshot, a time, an amount?`, `${name}, I can't check feelings. Give me something I can weigh: when, how much, and who saw it.`], seed);
  if (a.goodFaith && !a.manipulation && !a.concession) body += " Offering to make it right is noted.";
  return `${body} You have ${left} statement${left === 1 ? "" : "s"} left.`;
}

export const ruleJudge: Judge = {
  async reply(c, transcript, speaker, left): Promise<string> {
    const mine = sideTexts(transcript, speaker);
    const last = mine[mine.length - 1] ?? "";
    return replyTo(c, analyze(last, mine.slice(0, -1)), speaker, left);
  },
  async verdict(c, transcript): Promise<Ruling> {
    const t = totals(c, transcript);
    const verdict = decide(c, t);
    return { verdict, ruling: explain(c, t, verdict) };
  },
};
