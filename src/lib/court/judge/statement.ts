import {
  ACCUSE, CHEAT, CONCESSION, DEFLECT, DECEPTION, DENIAL, FLATTERY, GOOD_FAITH, HARASS, HEARSAY, HEDGE, INSULT, JUSTIFY, MANIPULATION, MONEY,
  PRESENT, PRONOUNS, PROMISE, REASONING, REMEDY, SOFT, STRONG, THREAT, WHEN, type Lexicon,
} from "./lexicon";
import { amountsIn, anyHit, clockIn, contentWords, daysIn, find, hits, overlap, quotesIn, sentences, tokens, undisguise } from "./text";

/** What the judge asked a side last, so the next statement can be checked for an answer. */
export type AskKind = "when" | "amount" | "proof" | "which" | "dispute" | "deny" | "rule" | "sure";

/** One sentence, read on its own. */
export type Sent = {
  text: string; stems: Set<string>; words: number;
  strong: string[]; soft: string[]; negEvidence: boolean; presents: boolean; specific: boolean;
  accuse: boolean; deny: boolean; concede: boolean; justify: boolean; promise: boolean; deception: boolean; harass: boolean; cheat: boolean;
  hedge: number; hearsay: boolean; deflect: boolean; remedy: boolean; reasoning: boolean;
  amounts: number[]; days: string[]; clock: boolean; quoted: boolean;
  /** How much this sentence is worth as evidence, 0-3. */
  weight: number;
};

export function readSentence(text: string): Sent {
  const plain = tokens(text);
  const dis = tokens(undisguise(text));
  const strongHits = find(plain, STRONG);
  const softHits = find(plain, SOFT);
  const strong = strongHits.filter((h) => !h.negated).map((h) => h.word);
  const soft = softHits.filter((h) => !h.negated).map((h) => h.word);
  const amounts = amountsIn(text);
  const days = daysIn(text);
  const clock = clockIn(text);
  const quoted = quotesIn(text) > 0;
  const has = (l: Lexicon) => anyHit(plain, dis, l);
  const concede = has(CONCESSION);
  const hearsay = has(HEARSAY);
  const s: Sent = {
    text, stems: contentWords(text), words: plain.length,
    strong, soft, negEvidence: [...strongHits, ...softHits].some((h) => h.negated) && strong.length === 0,
    presents: has(PRESENT), specific: amounts.length > 0 || days.length > 0 || clock || quoted,
    accuse: find(plain, ACCUSE).some((h) => !h.negated), deny: !concede && find(plain, DENIAL).length > 0, concede,
    justify: has(JUSTIFY), promise: has(PROMISE), deception: has(DECEPTION), harass: has(HARASS), cheat: has(CHEAT),
    hedge: find(plain, HEDGE).length, hearsay, deflect: has(DEFLECT), remedy: find(plain, REMEDY).length > 0,
    reasoning: find(plain, REASONING).some((h) => !h.negated) || /\bif\b.*\bthen\b/i.test(text),
    amounts, days, clock, quoted, weight: 0,
  };
  let w = 0;
  if (strong.length) w += (s.presents ? 2 : 1) + (s.specific ? 1 : 0);
  else if (soft.length && !hearsay) w += s.presents || s.specific ? 1 : 0.5;
  if (quoted) w += 1;
  if (hearsay) w = Math.max(0, w - 1);
  s.weight = Math.min(3, w);
  return s;
}

export type Analysis = {
  score: number; evidence: string[]; /** Just the hard proof words (screenshot, log, receipt...), for reporting. */ strongEvidence: string[];
  specifics: number; reasoning: number; goodFaith: boolean; concession: boolean;
  manipulation: boolean; flattery: boolean; threat: boolean; insult: boolean; shouting: boolean; short: boolean; repeat: boolean; words: number;
  /** "I have no proof" / "no screenshot": the speaker admits there is nothing to show. */
  noProof: boolean;
  /** An accusation (stole, cheated, lied...) made without anything to back it up. */
  unsupported: boolean;
  denial: boolean;
  offTopic: boolean;
  /** Says something that clashes with what the same side said earlier, e.g. "Tuesday" then "Wednesday". */
  contradiction: string | null;
  quoted: boolean; remedy: boolean; hasWhen: boolean; hasAmount: boolean; mentionsMoney: boolean;
  amounts: number[]; days: string[];
  // ---- added by the deeper reading ----
  /** "Screenshot screenshot proof proof": proof words with nothing behind them. */
  stuffing: boolean;
  /** How many "I think / maybe / probably" there were. */
  hedges: number;
  hearsay: boolean;
  /** "But you also...": changing the subject instead of answering. */
  deflect: boolean;
  justify: boolean; promise: boolean; deception: boolean; harass: boolean; cheat: boolean;
  /** The judge asked a question last time and this statement didn't answer it. */
  evasion: AskKind | null;
  /** ...and this one did. */
  responsive: boolean;
  sents: Sent[];
};

export const answers = (kind: AskKind, a: Analysis): boolean => {
  switch (kind) {
    case "when": return a.hasWhen;
    case "amount": return a.hasAmount;
    case "proof": case "dispute": return a.strongEvidence.length > 0 || a.quoted;
    case "which": return a.days.length === 1 || a.amounts.length === 1;
    case "deny": return a.denial || a.concession || a.justify || a.strongEvidence.length > 0;
    case "rule": return a.promise || a.deception || a.harass || a.cheat;
    case "sure": return a.hedges === 0 && a.words >= 4;
  }
};

const PROOF_WORDS = new Set([...STRONG.singles, ...SOFT.singles]);

/**
 * Scores one statement, sentence by sentence.
 * `before` is what the same side said earlier; `topic` is the words of the case so far; `asked` is what the judge asked this side last.
 */
export function analyze(text: string, before: string[] = [], topic?: Set<string>, asked: AskKind[] = []): Analysis {
  const plain = tokens(text);
  const dis = tokens(undisguise(text));
  const words = plain.length;
  const sents = sentences(text).map(readSentence);
  const any = (f: (s: Sent) => boolean) => sents.some(f);
  const evidenceWords = [...new Set(sents.flatMap((s) => [...s.strong, ...s.soft]))];
  const strongWords = [...new Set(sents.flatMap((s) => s.strong))];
  const amounts = [...new Set(sents.flatMap((s) => s.amounts))];
  const days = [...new Set(sents.flatMap((s) => s.days))];
  const clock = any((s) => s.clock);
  const hasWhen = days.length > 0 || clock || find(plain, WHEN).length > 0;
  const specifics = Math.min(2, amounts.length + (days.length || clock ? 1 : 0));
  const reasoning = Math.min(2, sents.filter((s) => s.reasoning).length);
  const letters = text.replace(/[^a-zA-Z]/g, "");
  const shouting = letters.length > 20 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.6;
  const mine = contentWords(text);
  const concession = any((s) => s.concede);
  const accusing = any((s) => s.accuse);
  const hedges = sents.reduce((n, s) => n + s.hedge, 0);

  // proof words piled up with no story around them
  const proofTokens = plain.filter((t) => PROOF_WORDS.has(t));
  const tally = new Map<string, number>();
  for (const t of proofTokens) tally.set(t, (tally.get(t) ?? 0) + 1);
  const stuffing = words >= 6 && (proofTokens.length / words > 0.5 || Math.max(0, ...tally.values()) >= 4);

  const a: Analysis = {
    score: 0, evidence: evidenceWords.slice(0, 4), strongEvidence: strongWords, specifics, reasoning,
    goodFaith: find(plain, GOOD_FAITH).some((h) => !h.negated), concession,
    manipulation: anyHit(plain, dis, MANIPULATION), flattery: anyHit(plain, dis, FLATTERY), threat: anyHit(plain, dis, THREAT), insult: anyHit(plain, dis, INSULT),
    shouting, short: words < 6, repeat: false, words,
    noProof: any((s) => s.negEvidence) && strongWords.length === 0,
    unsupported: accusing && strongWords.length === 0 && amounts.length === 0 && !hasWhen,
    denial: !concession && any((s) => s.deny),
    offTopic: false, contradiction: null,
    quoted: any((s) => s.quoted), remedy: any((s) => s.remedy), hasWhen, hasAmount: amounts.length > 0,
    mentionsMoney: find(plain, MONEY).length > 0, amounts, days,
    stuffing, hedges, hearsay: any((s) => s.hearsay), deflect: any((s) => s.deflect),
    justify: any((s) => s.justify), promise: any((s) => s.promise), deception: any((s) => s.deception), harass: any((s) => s.harass), cheat: any((s) => s.cheat),
    evasion: null, responsive: false, sents,
  };

  // repeating yourself: most of this was already said
  a.repeat = before.some((b) => { const old = contentWords(b); return mine.size > 0 && overlap(mine, old) / mine.size > 0.75; });

  // rambling: long, and shares nothing with the case so far
  if (topic && topic.size > 0 && mine.size >= 5) {
    const onCase = a.evidence.length > 0 || a.noProof || accusing || a.remedy || a.mentionsMoney || a.denial || plain.some((w) => PRONOUNS.has(w) || topic.has(w));
    a.offTopic = overlap(mine, topic) === 0 && !onCase;
  }

  // contradictions with this side's own earlier statements
  for (const b of before) {
    const bd = daysIn(b), ba = amountsIn(b);
    if (days.length === 1 && bd.length === 1 && days[0] !== bd[0]) { a.contradiction = `${bd[0]} and then ${days[0]}`; break; }
    if (amounts.length === 1 && ba.length === 1 && amounts[0] !== ba[0] && overlap(mine, contentWords(b)) >= 3) { a.contradiction = `${ba[0].toLocaleString("en-US")} and then ${amounts[0].toLocaleString("en-US")}`; break; }
  }

  // did they answer what the judge asked?
  const missed = asked.find((k) => !answers(k, a));
  if (missed) a.evasion = missed;
  else if (asked.length) a.responsive = true;

  let s = 0;
  if (!a.short && !a.repeat) {
    if (!stuffing) s += Math.min(6, Math.round(sents.reduce((t, x) => t + x.weight, 0)));
    s += specifics + reasoning + (a.goodFaith ? 1 : 0);
    if (a.denial && words >= 6) s += 1;
    if (a.responsive) s += 1;
  }
  if (stuffing) s -= 4;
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
  s -= Math.min(2, hedges);
  if (a.hearsay) s -= 1;
  if (a.deflect) s -= 1;
  if (a.evasion) s -= 1;
  a.score = Math.max(-8, Math.min(8, s));
  return a;
}
