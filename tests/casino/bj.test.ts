// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.
import strict from "node:assert/strict";
import { BJ_RULES, blackjackEngine } from "@/lib/casino/games/blackjack";
import { seededRng } from "@/lib/casino/rng";
import { HIDDEN_CARD } from "@/lib/casino/cards";

let now = 5e6;
const rng = seededRng(11);
const ctx = () => ({ now, rng });
const s = blackjackEngine.create(ctx());
const bal = { a: 1e6, b: 1e6 };
const apply = (l) => {
  for (const x of l) {
    bal[x.playerId] += x.delta;
    (0, strict)(bal[x.playerId] >= 0);
  }
};
for (const id of ["a", "b"]) (0, strict)(blackjackEngine.join(s, { id, name: id, emoji: "x" }, {}, bal[id], ctx()).ok);
strict.equal(blackjackEngine.botCount(s), BJ_RULES.minOccupants - 2);
const start = bal.a + bal.b;
let hands = 0;
const seen = new Set();
for (let i = 0; i < 3e3; i++) {
  let v = blackjackEngine.view(s, "a", { now });
  if (v.phase === "betting") {
    for (const id of ["a", "b"]) {
      const o = blackjackEngine.act(s, id, { type: "bet", amount: 10 }, bal[id], ctx());
      (0, strict)(o.ok);
      apply(o.ledger);
    }
  }
  now += 1e3;
  apply(blackjackEngine.tick(s, ctx()));
  v = blackjackEngine.view(s, "a", { now });
  if (v.phase === "playing") {
    strict.equal(v.dealer[1], HIDDEN_CARD);
    strict.equal(v.dealerValue, null);
    for (let g = 0; g < 10; g++) {
      for (const id of ["a", "b"]) {
        const me = blackjackEngine.view(s, id, { now }).you;
        const h = me?.hands.findIndex((x) => !x.done);
        if (h === void 0 || h < 0) continue;
        const hand = me.hands[h];
        let t =
          hand.canSplit && hand.value % 2 === 0 && g % 2
            ? "split"
            : hand.value < 12 && hand.canDouble
              ? "double"
              : hand.value < 17
                ? "hit"
                : "stand";
        const o = blackjackEngine.act(s, id, { type: t, hand: h }, bal[id], ctx());
        if (o.ok) apply(o.ledger);
        else {
          const o2 = blackjackEngine.act(s, id, { type: "stand", hand: h }, bal[id], ctx());
          (0, strict)(o2.ok);
        }
      }
    }
  }
  if (v.phase === "result") {
    for (const h of v.you?.hands ?? []) seen.add(h.outcome);
    hands++;
  }
}
for (let k = 0; k < 20; k++) {
  now += 3e4;
  apply(blackjackEngine.tick(s, ctx()));
}
console.log("rounds", hands, "outcomes", [...seen], "net a+b", bal.a + bal.b - start);
apply(blackjackEngine.leave(s, "a", ctx()));
apply(blackjackEngine.leave(s, "b", ctx()));
for (let k = 0; k < 20; k++) {
  now += 3e4;
  apply(blackjackEngine.tick(s, ctx()));
}
strict.equal(blackjackEngine.humanIds(s).length, 0);
console.log("blackjack: all assertions passed");
