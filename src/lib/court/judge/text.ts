import { BREAKS, DAYS, type Lexicon, NEGATORS } from "./lexicon";

// ---------- normalising ----------
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s" };
export const tokens = (s: string): string[] => s.toLowerCase().replace(/[^a-z0-9'%$]+/g, " ").trim().split(" ").filter(Boolean);

/** Undo l33t speak and spaced-out letters ("i g n o r e", "1gn0re") so disguised words are still read. */
export function undisguise(text: string): string {
  const spaced = text.toLowerCase().replace(/\b(?:[a-z0-9@$][\s.\-_*]){3,}[a-z0-9@$]\b/g, (m) => m.replace(/[\s.\-_*]/g, ""));
  return spaced
    .split(/\s+/)
    .map((w) => {
      const letters = w.replace(/[^a-z]/g, "");
      if (letters.length >= 2 && /[0134578@$]/.test(w) && !/^\$?\d/.test(w)) return w.replace(/[01345 7@$]/g, (c) => LEET[c] ?? c);
      return w;
    })
    .join(" ");
}

export const STOP = new Set("the and but for with was were are been its has had will would can could should just very really also than too about into over after before not did does have you your his her him she they them their our this that these those there then from what when where who how why which while because since still even only more most some any all out off one two".split(" "));

/** A crude stem so "painted", "paint" and "painting" count as the same word when comparing statements. */
export function stem(w: string): string {
  let s = w;
  if (s.length > 4 && s.endsWith("ies")) s = `${s.slice(0, -3)}y`;
  else if (s.length > 3 && s.endsWith("s") && !s.endsWith("ss")) s = s.slice(0, -1);
  if (s.length > 5 && s.endsWith("ing")) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith("ed")) s = s.slice(0, -2);
  if (s.length > 4 && s.endsWith("e")) s = s.slice(0, -1);
  return s;
}
export const contentWords = (s: string): Set<string> => new Set(tokens(s).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d/.test(w)).map(stem));
export function overlap(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
}

// ---------- matching words ----------
/** Edit distance of at most one: tolerates a typo in words of five letters or more. */
export function near(a: string, b: string): boolean {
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

export type Hit = { word: string; negated: boolean };

/** Finds lexicon words in a token list (typo-tolerant) and says whether each was negated ("no proof", "didn't take it"). */
export function find(toks: string[], l: Lexicon): Hit[] {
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
export const anyHit = (toks: string[], dis: string[], l: Lexicon): boolean => find(toks, l).some((h) => !h.negated) || find(dis, l).some((h) => !h.negated);
export const hits = (toks: string[], l: Lexicon): number => find(toks, l).filter((h) => !h.negated).length;

// ---------- sentences and facts ----------
export function sentences(text: string, max = 14): string[] {
  return text.split(/(?<=[.!?])\s+|\n+|;\s*/).map((s) => s.trim()).filter((s) => tokens(s).length > 0).slice(0, max);
}

export function amountsIn(text: string): number[] {
  const out = new Set<number>();
  const clean = text.toLowerCase().replace(/\b\d{1,2}:\d{2}\b/g, " ").replace(/\b\d{1,2}\s?(am|pm)\b/g, " "); // clock times are not amounts
  for (const m of clean.matchAll(/\$?(\d[\d,]*(?:\.\d+)?)\s*(k|m)?\b/g)) {
    let n = Number(m[1].replace(/,/g, ""));
    if (!Number.isFinite(n)) continue;
    if (m[2] === "k") n *= 1000; else if (m[2] === "m") n *= 1_000_000;
    if (n >= 1) out.add(Math.round(n));
  }
  return [...out];
}
export const daysIn = (text: string): string[] => { const t = tokens(text); return DAYS.filter((d) => t.includes(d)); };
export const clockIn = (text: string): boolean => /\b\d{1,2}:\d{2}\b|\b\d{1,2}\s?(am|pm)\b|\bnoon\b|\bmidnight\b/i.test(text);
export const quotesIn = (text: string): number => (text.match(/["“”][^"“”]{4,}["“”]/g) ?? []).length;

export const list = (xs: string[]): string => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
export const snippet = (s: string, n = 90): string => { const t = s.replace(/\s+/g, " ").replace(/["“”]/g, "'").trim(); return t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, "")}…`; };
export function trimToSentence(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("."));
  return end > max * 0.5 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, "")}…`;
}
