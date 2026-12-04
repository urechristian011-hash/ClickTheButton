// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.
import strict from "node:assert/strict";
import {
  blackjackValue,
  evaluate3,
  evaluate5,
  evaluateBest,
  pokerHandName,
  threeCardHandName,
} from "@/lib/casino/cards";

const R = { "2": 0, "3": 1, "4": 2, "5": 3, "6": 4, "7": 5, "8": 6, "9": 7, "10": 8, T: 8, J: 9, Q: 10, K: 11, A: 12 };
const S = { c: 0, d: 1, h: 2, s: 3 };
const h = (str) =>
  str
    .trim()
    .split(/\s+/)
    .map((t) => R[t.slice(0, -1)] + 13 * S[t.slice(-1)]);
const name5 = (s) => pokerHandName(evaluateBest(h(s)));
strict.equal(name5("As Ks Qs Js 10s"), "Royal flush");
strict.equal(name5("9h 8h 7h 6h 5h"), "Straight flush");
strict.equal(name5("Ac 2d 3h 4s 5c"), "Straight");
strict.equal(name5("9c 9d 9h 9s 2c"), "Four of a kind");
strict.equal(name5("Kc Kd Kh 4s 4c"), "Full house");
strict.equal(name5("2h 9h Jh Kh 4h"), "Flush");
strict.equal(name5("5c 6d 7h 8s 9c"), "Straight");
strict.equal(name5("Qc Qd Qh 4s 9c"), "Three of a kind");
strict.equal(name5("Qc Qd 4h 4s 9c"), "Two pair");
strict.equal(name5("Qc Qd 3h 4s 9c"), "Pair");
strict.equal(name5("Qc 2d 3h 4s 9c"), "High card");
const gt = (a, b) => strict.ok(evaluateBest(h(a)) > evaluateBest(h(b)), `${a} should beat ${b}`);
const eq = (a, b) => strict.equal(evaluateBest(h(a)), evaluateBest(h(b)), `${a} should tie ${b}`);
gt("6c 5d 4h 3s 2c", "Ac 2d 3h 4s 5c");
gt("Ac Kd 3h 4s 9c", "Qc Jd 3h 4s 9d");
gt("Ac Ad 3h 4s 9c", "Kc Kd Qh Js 9d");
gt("Ac Ad Kh 4s 9c", "Ac Ad Qh 4s 9d");
gt("Ac Ad 5h 5s 9c", "Kc Kd Qh Qs Jd");
gt("Kc Kd Kh 4s 4c", "Qc Qd Qh As Ac");
gt("2c 3c 4c 5c 7c", "Ac Kd Qh Js 9c");
eq("Ac Kd Qh Js 9c", "Ah Ks Qd Jc 9d");
strict.equal(name5("As Kd 2c 3c 4h 5d 9s"), "Straight");
strict.equal(name5("As Ks 2s 7s 9s 3d 3c"), "Flush");
strict.equal(name5("Ah Ad Ac Kh Kd 2s 3c"), "Full house");
strict.ok(evaluateBest(h("2c 3d 4h 5s 6c 6d 6h")) >= evaluate5(h("2c 3d 4h 5s 6c")));
const n3 = (s) => threeCardHandName(evaluate3(h(s)));
strict.equal(n3("As Ks Qs"), "Straight flush");
strict.equal(n3("Ac 2c 3c"), "Straight flush");
strict.equal(n3("7c 7d 7h"), "Three of a kind");
strict.equal(n3("Qc Kd Ah"), "Straight");
strict.equal(n3("Ac 2d 3h"), "Straight");
strict.equal(n3("Kc Ad 2h"), "High card");
strict.equal(n3("2c 9c Kc"), "Flush");
strict.equal(n3("9c 9d Kh"), "Pair");
strict.equal(n3("2c 9d Kh"), "High card");
const g3 = (a, b) => strict.ok(evaluate3(h(a)) > evaluate3(h(b)), `${a} > ${b}`);
g3("7c 7d 7h", "Qc Kd Ah");
g3("Qc Kd Ah", "2c 9c Kc");
g3("2c 9c Kc", "Ac Ad 2h");
g3("Ac Ad 2h", "Kc Kd Qh");
g3("Ac Ad Kh", "Ac Ad Qh");
g3("Qc Kd Ah", "Jc Qd Kh");
g3("Jc Qd Kh", "Ac 2d 3h");
strict.deepEqual(blackjackValue(h("As Kd")), { total: 21, soft: true });
strict.deepEqual(blackjackValue(h("As Ad 9c")), { total: 21, soft: true });
strict.deepEqual(blackjackValue(h("As Ad Kc 9c")), { total: 21, soft: false });
strict.deepEqual(blackjackValue(h("Kc Qd 5h")), { total: 25, soft: false });
strict.deepEqual(blackjackValue(h("7c 8d")), { total: 15, soft: false });
console.log("cards: all assertions passed");
