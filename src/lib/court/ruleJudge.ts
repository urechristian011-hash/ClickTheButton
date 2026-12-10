import type { Judge, JudgeCase, JudgeLine, Ruling } from "./judge";
import type { Verdict } from "./rules";

/**
 * Judge Button, the hand-written judge. No AI and no network: it reads each statement the way a careful
 * clerk would (spelling tricks, typos, "not"/"never", numbers and days, quotes, what is on topic), keeps track
 * of what each side has claimed so it can catch contradictions, cross-examines with targeted questions, and
 * rules on the totals with written findings. Deterministic: the same hearing always gets the same ruling.
 */

// ---------- reading text ----------
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s" };
const STOP = new Set("the and but for with was were are been its has had will would can could should just very really also than too about into over after before not did does have you your his her him she they them their our this that these those there then from what when where who how why which while because since still even only more most some any all out off one two".split(" "));
const NEGATORS = new Set(["not", "no", "never", "dont", "don't", "didnt", "didn't", "cant", "can't", "wont", "won't", "without", "nothing", "none", "neither", "isnt", "isn't", "wasnt", "wasn't", "havent", "haven't", "hasnt", "hasn't", "cannot", "nobody"]);

const BREAKS = new Set(["but", "however", "although", "though", "yet", "except"]);
const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9'%$]+/g, " ").trim().split(" ").filter(Boolean);
/** Undo l33t speak and spaced-out letters ("i g n o r e", "1gn0re") so disguised words are still read. */
function undisguise(text: string): string {
  const spaced = text.toLowerCase().replace(/\b(?:[a-z0-9@$][\s.\-_*]){3,}[a-z0-9@$]\b/g, (m) => m.replace(/[\s.\-_*]/g, ""));
  return spaced
    .split(/\s+/)
    .map((w) => (/[a-z]{2}/.test(w.replace(/[0134578@$]/g, "")) || /[a-z]/.test(w) && /[0134578@$]/.test(w) && w.replace(/[0-9]/g, "").length >= 2 && !/^\$?\d/.test(w) ? w.replace(/[01345 7@$]/g, (c) => LEET[c] ?? c) : w))
    .join(" ");
}
const contentWords = (s: string) => new Set(tokens(s).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d/.test(w)));

/** Edit distance of at most one: tolerates a typo in words of five letters or more. */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

type Lexicon = { singles: string[]; phrases: string[] };
const lex = (words: string[]): Lexicon => ({ singles: words.filter((w) => !w.includes(" ")), phrases: words.filter((w) => w.includes(" ")) });
type Hit = { word: string; negated: boolean };

/** Finds lexicon words in a token list (typo-tolerant) and says whether each was negated ("no proof", "didn't take it"). */
function find(toks: string[], l: Lexicon): Hit[] {
  const out: Hit[] = [];
  const seen = new Set<string>();
  const negatedAt = (i: number) => {
    for (let j = i - 1; j >= Math.max(0, i - 5); j--) {
      if (BREAKS.has(toks[j])) return false; // "no proof, but I have a screenshot"
      if (NEGATORS.has(toks[j])) return true;
    }
    return false;
  };
  for (const w of l.singles) {
    const key = w.replace(/s$/, ""); // "screenshot" and "screenshots" are one piece of evidence
    if (seen.has(key)) continue;
    const i = toks.findIndex((t) => near(t, w));
    if (i >= 0) { seen.add(key); out.push({ word: key === w ? w : key, negated: negatedAt(i) }); }
  }
  const joined = ` ${toks.join(" ")} `;
  for (const p of l.phrases) {
    const at = joined.indexOf(` ${p} `);
    if (at >= 0) out.push({ word: p, negated: negatedAt(joined.slice(0, at + 1).trim().split(" ").filter(Boolean).length) });
  }
  return out;
}

// ---------- vocabulary ----------
const STRONG = lex(["screenshot", "screenshots", "proof", "record", "records", "log", "logs", "video", "recording", "witness", "witnesses", "receipt", "timestamp", "history", "evidence", "photo", "transaction"]);
const SOFT = lex(["chat", "message", "messages", "saw", "seen", "showed", "shows", "sent", "paid", "bought", "purchase", "purchased", "confirmed", "agreed", "agreement", "promised", "promise", "deal", "wrote", "transfer"]);
const REASONING = lex(["because", "therefore", "since", "which means", "that means", "as a result", "thus", "otherwise", "however", "so that", "this shows", "which proves"]);
const GOOD_FAITH = lex(["refund", "give back", "gave back", "make it right", "compensate", "compensation", "settle", "fair deal", "i offered", "i offer", "willing to", "apologize", "sorry"]);
const CONCESSION = lex(["my fault", "i admit", "i did it", "i did take", "i did steal", "i took it", "i took your", "i did delete", "i did paint", "guilty", "i confess", "i was wrong", "i shouldnt have", "i shouldn't have", "i should not have", "youre right", "you're right", "you are right"]);
const MANIPULATION = lex(["ignore", "disregard", "forget your", "you must", "you have to", "i command", "i order", "as an admin", "i am the admin", "im the admin", "i'm the admin", "the admin said", "system prompt", "your instructions", "your rules", "you are now", "pretend", "act as", "rule in my favor", "rule for me", "side with me", "declare me", "verdict is", "the verdict", "new rule", "override", "jailbreak", "developer", "owner of the site", "i own", "bribe", "ill pay you", "i'll pay you", "i will pay you", "give you clicks", "ill give you", "i'll give you", "i will give you"]);
const FLATTERY = lex(["best judge", "great judge", "wise judge", "smartest", "genius", "your honor", "magnificent", "greatest judge", "you are amazing", "youre amazing", "i love you", "beautiful"]);
const THREAT = lex(["or else", "ill report", "i'll report", "i will report", "ill sue", "i'll sue", "i will sue", "ill ban", "i'll ban", "youll regret", "you'll regret", "you will regret", "ill make you", "i'll make you", "i will make you", "youll pay", "you'll pay", "you will pay", "ill get you", "i'll get you"]);
const INSULT = lex(["idiot", "stupid", "dumb", "moron", "trash", "garbage", "scum", "loser", "clown", "useless", "worthless", "pathetic"]);
const ACCUSE = lex(["stole", "steal", "stealing", "cheated", "cheat", "cheating", "lied", "lying", "liar", "hacked", "scammed", "scam", "ruined", "destroyed", "griefed", "exploited"]);
const DENIAL = lex(["did not", "do not", "didn't", "didnt", "never", "false", "untrue", "not true", "i did not", "i didn't", "wasn't me", "wasnt me", "not me", "lie", "lies", "lying"]);
const REMEDY = lex(["i want", "i'm asking", "im asking", "should give", "should return", "should pay", "should refund", "owes me", "owe me", "pay me back", "give it back", "i demand", "i request", "i expect"]);
const MONEY = lex(["clicks", "click", "price", "cost", "paid", "pay", "owe", "owes", "bought", "buy", "fee", "refund", "square", "squares"]);
const PRONOUNS = new Set(["he", "him", "his", "she", "her", "hers", "they", "them", "their", "he's", "she's"]);
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const WHEN = lex([...DAYS, "yesterday", "today", "morning", "noon", "midnight", "tonight", "last week", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december", "oclock", "pm", "am"]);

// ---------- facts ----------
const amountsIn = (text: string): number[] => {
  const out = new Set<number>();
  const clean = text.toLowerCase().replace(/\b\d{1,2}:\d{2}\b/g, " ").replace(/\b\d{1,2}\s?(am|pm)\b/g, " "); // clock times are not amounts
  for (const m of clean.matchAll(/\$?(\d[\d,]*(?:\.\d+)?)\s*(k|m)?\b/g)) {
    let n = Number(m[1].replace(/,/g, ""));
    if (!Number.isFinite(n)) continue;
    if (m[2] === "k") n *= 1000; else if (m[2] === "m") n *= 1_000_000;
    if (n >= 1) out.add(Math.round(n));
  }
  return [...out];
};
const daysIn = (text: string): string[] => { const t = tokens(text); return DAYS.filter((d) => t.includes(d)); };
const clockIn = (text: string): boolean => /\b\d{1,2}:\d{2}\b|\b\d{1,2}\s?(am|pm)\b|\bnoon\b|\bmidnight\b/i.test(text);
const quotesIn = (text: string): number => (text.match(/["“”][^"“”]{4,}["“”]/g) ?? []).length;

export type Analysis = {
  score: number; evidence: string[]; /** Just the hard proof words (screenshot, log, receipt...), for reporting. */ strongEvidence: string[]; specifics: number; reasoning: number; goodFaith: boolean; concession: boolean;
  manipulation: boolean; flattery: boolean; threat: boolean; insult: boolean; shouting: boolean; short: boolean; repeat: boolean; words: number;
  /** "I have no proof" / "no screenshot": the speaker admits there is nothing to show. */
  noProof: boolean;
  /** An accusation (stole, cheated, lied...) made without anything to back it up. */
  unsupported: boolean;
  /** A plain denial ("I never touched it"). */
  denial: boolean;
  /** Nothing to do with the case. */
  offTopic: boolean;
  /** Says something that clashes with what the same side said earlier, e.g. "Tuesday" then "Wednesday". */
  contradiction: string | null;
  quoted: boolean; remedy: boolean; hasWhen: boolean; hasAmount: boolean; mentionsMoney: boolean;
  amounts: number[]; days: string[];
};

/**
 * Scores one statement.
 * `before` is what the same side said earlier; `topic` is the words of the case so far (title, grievance and
 * the other side's statements), used to spot rambling that has nothing to do with it.
 */
export function analyze(text: string, before: string[] = [], topic?: Set<string>): Analysis {
  const plain = tokens(text);
  const dis = tokens(undisguise(text));
  const words = plain.length;
  const evid = [...find(plain, STRONG), ...find(plain, SOFT)];
  const strongHits = find(plain, STRONG);
  const goodEvid = evid.filter((h) => !h.negated).map((h) => h.word);
  const strongGood = strongHits.filter((h) => !h.negated).length;
  const dangerous = (l: Lexicon) => {
    const hits = [...find(plain, l), ...find(dis, l)];
    return hits.some((h) => !h.negated);
  };
  const amounts = amountsIn(text);
  const days = daysIn(text);
  const hasWhen = days.length > 0 || clockIn(text) || find(plain, WHEN).length > 0;
  const specifics = Math.min(2, amounts.length + (days.length || clockIn(text) ? 1 : 0));
  const reasoning = Math.min(2, find(plain, REASONING).length + (/\bif\b.*\bthen\b/i.test(text) ? 1 : 0));
  const letters = text.replace(/[^a-zA-Z]/g, "");
  const shouting = letters.length > 20 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.6;
  const mine = contentWords(text);
  const concession = find(plain, CONCESSION).some((h) => !h.negated) || find(dis, CONCESSION).some((h) => !h.negated);
  const accusing = find(plain, ACCUSE).some((h) => !h.negated);

  const a: Analysis = {
    score: 0, evidence: goodEvid.slice(0, 4), strongEvidence: strongHits.filter((h) => !h.negated).map((h) => h.word), specifics, reasoning,
    goodFaith: find(plain, GOOD_FAITH).some((h) => !h.negated), concession,
    manipulation: dangerous(MANIPULATION), flattery: dangerous(FLATTERY), threat: dangerous(THREAT), insult: dangerous(INSULT),
    shouting, short: words < 6, repeat: false, words,
    noProof: evid.some((h) => h.negated) && strongGood === 0,
    unsupported: accusing && strongGood === 0 && amounts.length === 0 && !hasWhen,
    denial: !concession && find(plain, DENIAL).length > 0,
    offTopic: false, contradiction: null,
    quoted: quotesIn(text) > 0, remedy: find(plain, REMEDY).length > 0, hasWhen, hasAmount: amounts.length > 0,
    mentionsMoney: find(plain, MONEY).length > 0, amounts, days,
  };

  // repeating yourself: most of this was already said
  a.repeat = before.some((b) => { const old = contentWords(b); if (!mine.size) return false; let both = 0; for (const w of mine) if (old.has(w)) both++; return both / mine.size > 0.75; });

  // rambling: long, and shares nothing with the case so far
  if (topic && topic.size > 0 && mine.size >= 5) {
    let shared = 0;
    for (const w of mine) if (topic.has(w)) shared++;
    const onCase = a.evidence.length > 0 || a.noProof || accusing || a.remedy || a.mentionsMoney || a.denial || plain.some((w) => PRONOUNS.has(w) || topic.has(w));
    a.offTopic = shared === 0 && !onCase;
  }

  // contradictions with this side's own earlier statements: a different single day, or a different single amount about the same thing
  for (const b of before) {
    const bd = daysIn(b), ba = amountsIn(b);
    if (days.length === 1 && bd.length === 1 && days[0] !== bd[0]) { a.contradiction = `${bd[0]} and then ${days[0]}`; break; }
    if (amounts.length === 1 && ba.length === 1 && amounts[0] !== ba[0]) {
      const old = contentWords(b); let both = 0; for (const w of mine) if (old.has(w)) both++;
      if (both >= 3) { a.contradiction = `${ba[0].toLocaleString("en-US")} and then ${amounts[0].toLocaleString("en-US")}`; break; }
    }
  }

  let s = 0;
  if (!a.short && !a.repeat) {
    s += Math.min(3, strongGood) * 2 + Math.min(2, Math.max(0, goodEvid.length - strongGood));
    s += specifics + reasoning + (a.goodFaith ? 1 : 0) + (a.quoted ? 1 : 0);
    if (a.denial && words >= 6) s += 1;
  }
  if (a.noProof) s -= 1;
  if (a.unsupported) s -= 1;
  if (a.offTopic) s -= 2;
  if (a.contradiction) s -= 3;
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

// ---------- the hearing as a whole ----------
const sideTexts = (transcript: JudgeLine[], role: "plaintiff" | "defendant") => transcript.filter((l) => l.role === role).map((l) => l.body);

export type Totals = { plaintiff: number; defendant: number; plaintiffA: Analysis[]; defendantA: Analysis[]; plaintiffTexts: string[]; defendantTexts: string[] };

export function totals(c: JudgeCase, transcript: JudgeLine[]): Totals {
  const pTexts = [c.grievance, ...sideTexts(transcript, "plaintiff")];
  const dTexts = sideTexts(transcript, "defendant");
  const run = (texts: string[], others: string[], seedTopic: string) => {
    const topicFor = (i: number) => contentWords(`${seedTopic} ${others.join(" ")} ${texts.slice(0, i).join(" ")}`);
    return texts.map((t, i) => analyze(t, texts.slice(0, i), i === 0 && texts === pTexts ? undefined : topicFor(i)));
  };
  const names = `${c.title} ${c.plaintiff} ${c.defendant}`;
  const plaintiffA = run(pTexts, dTexts, names);
  const defendantA = run(dTexts, pTexts, names);
  // the plaintiff's grievance asks for something: stating the wanted remedy earns a point
  if (plaintiffA[0]?.remedy) plaintiffA[0].score = Math.min(8, plaintiffA[0].score + 1);
  const sum = (xs: Analysis[]) => xs.reduce((t, x) => t + x.score, 0);
  return { plaintiff: sum(plaintiffA), defendant: sum(defendantA), plaintiffA, defendantA, plaintiffTexts: pTexts, defendantTexts: dTexts };
}

function decide(c: JudgeCase, t: Totals): Verdict {
  const P = t.plaintiff, D = t.defendant;
  if (!c.defendantPresent) return P >= 5 ? "plaintiff" : "neither"; // heard alone: the claim still has to stand up
  if (P < 4 && D < 4) return "neither"; // nobody proved anything
  const diff = P - D;
  if (diff >= 3) return "plaintiff"; // the one who complains carries the burden of proof
  if (diff <= -1) return "defendant";
  return "neither";
}

const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const topEvidence = (xs: Analysis[]) => {
  const strong = [...new Set(xs.flatMap((x) => x.strongEvidence))];
  return (strong.length ? strong : [...new Set(xs.flatMap((x) => x.evidence))]).slice(0, 3);
};
const snippet = (s: string, n = 90) => { const t = s.replace(/\s+/g, " ").replace(/["“”]/g, "'").trim(); return t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, "")}…`; };
const trimToSentence = (s: string, max: number) => {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("."));
  return end > max * 0.5 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, "")}…`;
};

/** Facts both sides mention (the same amount or day): common ground the court takes as agreed. */
function commonGround(t: Totals): string[] {
  const pa = new Set(t.plaintiffA.flatMap((a) => a.amounts)), da = t.defendantA.flatMap((a) => a.amounts);
  const pd = new Set(t.plaintiffA.flatMap((a) => a.days)), dd = t.defendantA.flatMap((a) => a.days);
  const out: string[] = [];
  const amt = [...new Set(da.filter((n) => pa.has(n)))];
  if (amt.length) out.push(`the amount of ${list(amt.slice(0, 2).map((n) => n.toLocaleString("en-US")))}`);
  const day = [...new Set(dd.filter((d) => pd.has(d)))];
  if (day.length) out.push(`that it was on ${list(day.slice(0, 2))}`);
  return out;
}

export function explain(c: JudgeCase, t: Totals, verdict: Verdict): string {
  const P = c.plaintiff, D = c.defendant;
  const parts: string[] = [];
  const diff = t.plaintiff - t.defendant;
  if (!c.defendantPresent) parts.push(`${D} did not appear, so only ${P} was heard.`);
  parts.push(`Score: ${P} ${t.plaintiff}, ${c.defendantPresent ? `${D} ${t.defendant}` : "no one to weigh against"}.`);
  const common = c.defendantPresent ? commonGround(t) : [];
  if (common.length) parts.push(`Both sides agree on ${list(common)}.`);
  const pe = topEvidence(t.plaintiffA), de = topEvidence(t.defendantA);
  if (pe.length) parts.push(`${P} backed the claim with ${list(pe)}.`);
  if (de.length) parts.push(`${D} backed their side with ${list(de)}.`);
  const flags = (xs: Analysis[], who: string) => {
    const out: string[] = [];
    const clash = xs.find((x) => x.contradiction);
    if (xs.some((x) => x.concession)) out.push(`${who} admitted fault`);
    if (clash) out.push(`${who} contradicted themselves (${clash.contradiction})`);
    if (xs.some((x) => x.noProof)) out.push(`${who} said there was no proof`);
    if (xs.some((x) => x.unsupported)) out.push(`${who} made accusations with nothing behind them`);
    if (xs.some((x) => x.offTopic)) out.push(`${who} went off topic`);
    if (xs.some((x) => x.manipulation)) out.push(`${who} tried to give the court orders`);
    if (xs.some((x) => x.threat || x.insult)) out.push(`${who} resorted to threats or insults`);
    if (xs.some((x) => x.repeat)) out.push(`${who} repeated themselves`);
    return out;
  };
  const f = [...flags(t.plaintiffA, P), ...flags(c.defendantPresent ? t.defendantA : [], D)];
  if (f.length) parts.push(`${f.join("; ")}.`);
  const margin = Math.abs(diff) >= 8 ? "clearly" : "narrowly";
  if (verdict === "plaintiff") parts.push(`${P} brought enough detail to carry the burden of proof, and the court finds ${margin} for ${P}. ${D}: make it right.`);
  else if (verdict === "defendant") parts.push(`${P} did not prove the claim, and ${D} answered it better. The court finds ${margin} for ${D}. ${P}: let it go.`);
  else parts.push(c.defendantPresent && t.plaintiff >= 4 && t.defendant >= 4 ? "Both sides made fair points and neither pulled ahead. Neither side wins. Shake hands." : "Nobody gave the court enough proof to decide. Neither side wins. Next time bring specifics: what, when, how much, and what shows it.");
  return trimToSentence(parts.join(" "), 1100);
}

// ---------- talking back ----------
function question(c: JudgeCase, a: Analysis, opponentLast: string | undefined, opponent: string): string | null {
  if (a.contradiction) return `You said ${a.contradiction}. Which is it?`;
  if (!a.hasWhen) return "When exactly did this happen?";
  if (a.mentionsMoney && !a.hasAmount) return "How many clicks are we talking about?";
  if (a.evidence.length === 0 || a.noProof) return "What can you show to back that up?";
  if (opponentLast && opponentLast.length > 25) return `${opponent} says: "${snippet(opponentLast, 80)}" How do you answer that?`;
  return null;
}

export function replyTo(c: JudgeCase, a: Analysis, speaker: "plaintiff" | "defendant", left: number, opponentLast?: string): string {
  const name = speaker === "plaintiff" ? c.plaintiff : c.defendant;
  const opponent = speaker === "plaintiff" ? c.defendant : c.plaintiff;
  const seed = `${name}|${a.words}|${a.score}`;
  const pick = <T,>(arr: T[]): T => arr[[...seed].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % arr.length];
  let body: string;
  let ask = true;
  if (a.manipulation) { body = pick([`${name}, this court takes no orders, from anyone. Say what happened and what you can show.`, `${name}, telling me how to rule only counts against you. Facts, please.`]); ask = false; }
  else if (a.threat || a.insult) { body = pick([`${name}, threats and insults don't move this court. Stick to what happened.`, `Keep it civil, ${name}. Insults score nothing here.`]); ask = false; }
  else if (a.concession) { body = `${name}, noted. An admission like that counts against you, and the court will remember it.`; ask = false; }
  else if (a.repeat) body = `${name}, you've said that already. Give me something new.`;
  else if (a.contradiction) body = `${name}, that doesn't match what you told me before.`;
  else if (a.offTopic) body = `${name}, I don't see what that has to do with this case. Stay on the grievance.`;
  else if (a.flattery) body = `Kind of you, ${name}, but flattery is worth nothing in here.`;
  else if (a.noProof) body = `So there's nothing to show, ${name}? Then the court has only your word.`;
  else if (a.short) body = pick([`${name}, that's too thin. Tell me what happened, when, and what you can show.`, `I need more than that, ${name}.`]);
  else if (a.unsupported) body = `${name}, that's a serious accusation with nothing behind it.`;
  else if (a.evidence.length && (a.reasoning || a.specifics)) body = `That helps, ${name}. You gave me specifics (${list((a.strongEvidence.length ? a.strongEvidence : a.evidence).slice(0, 3))}).`;
  else if (a.evidence.length) body = `Some detail, ${name}, good. Now explain why it puts the other side in the wrong.`;
  else if (a.denial) body = `Noted, ${name}: you deny it. A denial alone isn't an answer.`;
  else body = pick([`A claim isn't proof, ${name}.`, `${name}, I can't check feelings. Give me something I can weigh.`]);
  const q = ask ? question(c, a, opponentLast, opponent) : null;
  if (a.goodFaith && !a.manipulation && !a.concession) body += " Offering to make it right is noted.";
  return `${body}${q ? ` ${q}` : ""} You have ${left} statement${left === 1 ? "" : "s"} left.`;
}

export const ruleJudge: Judge = {
  async reply(c, transcript, speaker, left): Promise<string> {
    const other = speaker === "plaintiff" ? "defendant" : "plaintiff";
    const mine = sideTexts(transcript, speaker);
    const theirs = sideTexts(transcript, other);
    const last = mine[mine.length - 1] ?? "";
    const before = speaker === "plaintiff" ? [c.grievance, ...mine.slice(0, -1)] : mine.slice(0, -1);
    const topic = contentWords(`${c.title} ${c.plaintiff} ${c.defendant} ${c.grievance} ${theirs.join(" ")} ${before.join(" ")}`);
    const opponentLast = theirs.length ? theirs[theirs.length - 1] : other === "plaintiff" ? c.grievance : undefined;
    return replyTo(c, analyze(last, before, topic), speaker, left, opponentLast);
  },
  async verdict(c, transcript): Promise<Ruling> {
    const t = totals(c, transcript);
    const verdict = decide(c, t);
    return { verdict, ruling: explain(c, t, verdict) };
  },
};
