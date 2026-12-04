// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.
import strict from "node:assert/strict";
import { dealerQualifies, shouldPlay, threeCardEngine } from "@/lib/casino/games/threecard";
import { lcrEngine } from "@/lib/casino/games/lcr";
import { seededRng } from "@/lib/casino/rng";
import { HIDDEN_CARD } from "@/lib/casino/cards";

let now = 9e6;
const rng = seededRng(3);
const ctx = () => ({ now, rng });
const bal = { a: 1e6, b: 1e6 };
const start = 2e6;
const apply = (l) => {
  for (const x of l) {
    bal[x.playerId] += x.delta;
    (0, strict)(bal[x.playerId] >= 0);
  }
};
const s = threeCardEngine.create(ctx());
for (const id of ["a", "b"]) (0, strict)(threeCardEngine.join(s, { id, name: id, emoji: "x" }, {}, bal[id], ctx()).ok);
let net = 0;
const t0 = bal.a + bal.b;
for (let i = 0; i < 3e3; i++) {
  let v = threeCardEngine.view(s, "a", { now });
  if (v.phase === "betting") {
    for (const id of ["a", "b"]) {
      let o = threeCardEngine.act(s, id, { type: "ante", amount: 10 }, bal[id], ctx());
      (0, strict)(o.ok);
      apply(o.ledger);
      o = threeCardEngine.act(s, id, { type: "pairplus", amount: 5 }, bal[id], ctx());
      (0, strict)(o.ok);
      apply(o.ledger);
    }
  }
  now += 1e3;
  apply(threeCardEngine.tick(s, ctx()));
  v = threeCardEngine.view(s, "a", { now });
  if (v.phase === "deciding") {
    (0, strict)(v.dealer.every((c) => c === HIDDEN_CARD));
    (0, strict)(v.others.every((o) => o.cards.every((c) => c === HIDDEN_CARD)));
    for (const id of ["a", "b"]) {
      const me = threeCardEngine.view(s, id, { now }).you;
      if (me.decision) continue;
      const o = threeCardEngine.act(s, id, { type: shouldPlay(me.cards) ? "play" : "fold" }, bal[id], ctx());
      if (!o.ok) console.log("FAIL", o.error, i, v.phase);
      (0, strict)(o.ok);
      apply(o.ledger);
    }
  }
}
for (let k = 0; k < 10; k++) {
  now += 3e4;
  apply(threeCardEngine.tick(s, ctx()));
}
console.log("threecard net (2 players,3000 rounds)", bal.a + bal.b - t0);
(0, strict)(dealerQualifies([10, 11, 12]) && !dealerQualifies([0, 14, 29]));
let totalPaid = 0;
const bal2 = { a: 1e6, b: 1e6 };
let games = 0;
const apply2 = (l) => {
  for (const x of l) {
    bal2[x.playerId] += x.delta;
    totalPaid += x.delta;
  }
};
const g = lcrEngine.create(ctx());
for (const id of ["a", "b"]) lcrEngine.join(g, { id, name: id, emoji: "x" }, {}, 0, ctx());
for (let i = 0; i < 5e3; i++) {
  let v = lcrEngine.view(g, "a", { now });
  if (v.phase === "lobby") {
    for (const id of ["a", "b"])
      if (lcrEngine.view(g, id, { now }) && lcrEngine.view(g, id, { now }).you.canAnte) {
        const o = lcrEngine.act(g, id, { type: "ante" }, bal2[id], ctx());
        if (!o.ok) console.log("ANTE FAIL", o.error, i);
        (0, strict)(o.ok);
        apply2(o.ledger);
      }
  }
  if (v.phase === "playing")
    for (const id of ["a", "b"]) {
      if (lcrEngine.view(g, id, { now }).you.canRoll) {
        const o = lcrEngine.act(g, id, { type: "roll" }, 0, ctx());
        (0, strict)(o.ok);
        apply2(o.ledger);
      }
    }
  const before = v.phase;
  now += 700;
  apply2(lcrEngine.tick(g, ctx()));
  v = lcrEngine.view(g, "a", { now });
  if (before === "playing") {
    const chipSum = v.players.reduce((x, p) => x + p.chips, 0) + v.center;
    strict.equal(chipSum, v.players.length * 3 + 0 - 0);
  }
  if (v.phase === "result" && v.winner) games++;
}
console.log("lcr games finished", games, "human net", bal2.a + bal2.b - 2e6);
console.log("threecard+lcr: all assertions passed");
