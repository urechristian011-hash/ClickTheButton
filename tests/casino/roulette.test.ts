// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.
import strict from "node:assert/strict";
import { ROULETTE_RULES, betReturn, betWins, rouletteEngine } from "@/lib/casino/games/roulette";
import { seededRng } from "@/lib/casino/rng";

const kinds = [
  ["red", void 0],
  ["black", void 0],
  ["even", void 0],
  ["odd", void 0],
  ["low", void 0],
  ["high", void 0],
  ["dozen", 1],
  ["dozen", 2],
  ["dozen", 3],
  ["column", 1],
  ["column", 2],
  ["column", 3],
  ["straight", 17],
];
for (const [k, n] of kinds) {
  let ret = 0;
  for (let r = 0; r <= 36; r++) if (betWins(k, n, r)) ret += betReturn(k);
  strict.equal(ret, 36, `${k}:${n} total return ${ret}`);
}
let now = 1e6;
const rng = seededRng(7);
const ctx = () => ({ now, rng });
const s = rouletteEngine.create(ctx());
const bal = { a: 1e4, b: 1e4 };
const apply = (l) => {
  for (const x of l) {
    bal[x.playerId] += x.delta;
    (0, strict)(bal[x.playerId] >= 0);
  }
};
for (const id of ["a", "b"]) (0, strict)(rouletteEngine.join(s, { id, name: id, emoji: "x" }, {}, bal[id], ctx()).ok);
(0, strict)(rouletteEngine.botCount(s) === ROULETTE_RULES.minOccupants - 2, "bots fill");
let out = rouletteEngine.act(s, "a", { type: "bet", kind: "red", amount: 100 }, bal.a, ctx());
(0, strict)(out.ok);
apply(out.ledger);
out = rouletteEngine.act(s, "a", { type: "bet", kind: "straight", n: 40, amount: 100 }, bal.a, ctx());
(0, strict)(!out.ok);
out = rouletteEngine.act(s, "a", { type: "bet", kind: "red", amount: 99999 }, bal.a, ctx());
(0, strict)(!out.ok);
strict.equal(rouletteEngine.view(s, "a", { now }).result, null);
strict.equal(JSON.stringify(rouletteEngine.view(s, "a", { now })).includes('"result":' + s.result), true);
out = rouletteEngine.act(s, "b", { type: "bet", kind: "odd", amount: 50 }, bal.b, ctx());
apply(out.ledger);
out = rouletteEngine.act(s, "b", { type: "clear" }, bal.b, ctx());
apply(out.ledger);
strict.equal(bal.b, 1e4);
let total0 = bal.a + bal.b;
for (let i = 0; i < 400; i++) {
  now += ROULETTE_RULES.betMs + 1;
  apply(rouletteEngine.tick(s, ctx()));
  const v = rouletteEngine.view(s, "a", { now });
  if (v.phase === "betting") {
    const o = rouletteEngine.act(s, "a", { type: "bet", kind: "black", amount: 10 }, bal.a, ctx());
    if (o.ok) apply(o.ledger);
    const r = rouletteEngine.act(s, "a", { type: "bet", kind: "straight", n: 5, amount: 5 }, bal.a, ctx());
    if (r.ok) apply(r.ledger);
  }
  if (v.phase === "betting") strict.equal(v.result, null);
}
console.log("a:", bal.a, "b:", bal.b, "bots:", rouletteEngine.botCount(s));
now += 1e5;
apply(rouletteEngine.tick(s, ctx()));
while (rouletteEngine.view(s, "a", { now }).phase !== "betting") {
  now += 7e3;
  apply(rouletteEngine.tick(s, ctx()));
}
const before = bal.a;
out = rouletteEngine.act(s, "a", { type: "bet", kind: "red", amount: 200 }, bal.a, ctx());
apply(out.ledger);
apply(rouletteEngine.leave(s, "a", ctx()));
strict.equal(bal.a, before);
apply(rouletteEngine.leave(s, "b", ctx()));
strict.equal(rouletteEngine.humanIds(s).length, 0);
strict.equal(rouletteEngine.botCount(s), 0);
console.log("roulette: all assertions passed");
