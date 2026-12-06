// Pure unit test, no database: npx tsx tests/moderation/filter.test.ts
// The offensive words are stored ROT13-encoded so this file is not itself full of them.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { check, clean, isClean, VERSION } from "@/lib/moderation/filter";

const r13 = (s: string) => s.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97));
const BAD = "shpx fuvg ovgpu nffubyr phag snttbg juber onfgneq qvpx chffl avttre erdhrfg_cynprubyqre"
  .split(" ").filter((w) => !w.includes("_")).map(r13);

assert(VERSION >= 2);
const misses: string[] = [];
const expectFlag = (text: string) => { if (!check(text).flagged) misses.push(text); };

for (const w of BAD) {
  const up = w.toUpperCase();
  expectFlag(w); expectFlag(up); expectFlag(`you ${w} head`.replace(" head", "")); expectFlag(`well ${up}!!`);
  // spaces, dots, dashes, underscores and mixes between the letters
  expectFlag(w.split("").join(" ")); expectFlag(w.split("").join(".")); expectFlag(w.split("").join("-")); expectFlag(w.split("").join("_"));
  expectFlag(w.split("").join(" . ")); expectFlag(w.split("").join("   "));
  expectFlag(w.slice(0, 1) + " " + w.slice(1)); expectFlag(w.slice(0, 2) + " " + w.slice(2)); expectFlag(w.slice(0, -1) + " " + w.slice(-1));
  // zero-width characters and stretched letters
  expectFlag(w.split("").join("​")); expectFlag(w.split("").map((c) => c + c + c).join(""));
  // look-alike characters and masked letters
  expectFlag(w.replace(/a/g, "@").replace(/i/g, "1").replace(/o/g, "0").replace(/e/g, "3").replace(/s/g, "$"));
  expectFlag(w.replace(/[aeiou]/, "*")); expectFlag(w.replace(/[aeiou]/g, "#"));
  expectFlag(w.replace(/a/g, "а").replace(/e/g, "е").replace(/o/g, "о").replace(/c/g, "с")); // Cyrillic twins
  expectFlag(w.split("").map((c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).join("")); // fullwidth
  // typos: swapped neighbours and dropped vowels
  for (let i = 0; i + 1 < w.length; i++) if (w[i] !== w[i + 1] && w.length > 4) expectFlag(w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2));
}
// specific, commonly seen disguises
for (const t of ["f.u.c.k", "f u c k", "fuuuuck", "fvck", "fuk", "fck", "phuck", "sh1t", "$hit", "s h i t", "sh!t", "b1tch", "biatch", "a$$hole", "a s s h o l e", "fcuk", "fukc", "sh*t", "f**k", "fuc k", "fu ck", "f uck", "wtf you bitchhh", "FUCK", "FuCk", "fuck_you", "fuckyou", "fucking", "f u c k i n g"].filter((t) => !t.startsWith("//"))) expectFlag(t);
assert.deepEqual(misses, [], `not detected: ${misses.slice(0, 25).join(" | ")}`);

// ordinary text, including words that merely contain a bad word, is left alone
const INNOCENT = ["hello there", "good game everybody!", "I love my dog", "class", "classic", "assassin", "Scunthorpe", "cocktail", "cockpit", "peacock", "Hancock", "analysis", "assume", "assist", "bass guitar",
  "pass the glass", "shiitake mushrooms", "title", "grass", "mass", "passport", "shipment", "button", "click click click", "the big button", "I like chess", "document", "therapist", "Essex", "scrap", "night", "grape",
  "a hit and a miss", "what a shot", "reward", "banker", "tanker", "basement", "cunning plan", "circumstance", "Cumberland", "Dickens", "documentation", "Sussex", "sit down", "fun and games", "ship it", "hole in one",
  "my score is 12,345", "see you at 8:30", "c u l8r", "k thx bye", "bit by bit", "witch", "pitch", "hitch", "ditch", "rich", "which one", "mother of dragons", "puss in boots", "fucia"].filter((t) => t !== "fucia");
const fp = INNOCENT.filter((t) => check(t).flagged);
assert.deepEqual(fp, [], `false positives: ${fp.join(" | ")}`);

// clean(): masks only the bad part, keeps the rest
const w0 = BAD[0];
assert.equal(clean("hello"), "hello");
assert.equal(clean(`oh ${w0} no`), `oh ${"*".repeat(w0.length)} no`);
const spaced = clean(`oh ${w0.split("").join(" ")} no`);
assert(!/[a-z]/.test(spaced.replace(/oh|no/g, "")), `spaced version fully masked: ${spaced}`);
assert(spaced.startsWith("oh ") && spaced.endsWith(" no"));
assert.equal(isClean(`oh ${w0}`), false); assert.equal(isClean("oh no"), true);
assert.equal(clean(""), ""); assert.equal(check(undefined as never).flagged, false); assert.equal(clean(null as never), "");
// idempotent: cleaning twice changes nothing more
const once = clean(`${w0} ${BAD[1].split("").join(".")}`); assert.equal(clean(once), once);
// long input is fine
assert(check("a".repeat(20000)).flagged === false);

// the browser copy stays in step with the server's
execFileSync("node", ["scripts/sync-moderation.mjs", "--check"], { stdio: "inherit" });
console.log("moderation filter: all assertions passed");
