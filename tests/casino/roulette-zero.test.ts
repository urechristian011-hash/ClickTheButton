// The only bet that counts for the hidden feature: exactly one straight bet on 0 for the minimum stake.
import assert from "node:assert/strict";
import { ROULETTE_RULES, rouletteEngine } from "@/lib/casino/games/roulette";
import { seededRng } from "@/lib/casino/rng";

const run = (bets: Record<string, unknown>[]) => {
  let now = 1e6;
  const rng = seededRng(3);
  const ctx = () => ({ now, rng });
  const s: any = rouletteEngine.create(ctx() as any);
  (rouletteEngine as any).join(s, { id: "p", name: "p", emoji: "x" }, {}, 1e5, ctx());
  for (const b of bets) assert.equal((rouletteEngine as any).act(s, "p", b, 1e5, ctx()).ok, true);
  for (let i = 0; i < 6 && s.phase !== "result"; i++) { now = s.endsAt + 1; (rouletteEngine as any).tick(s, ctx()); }
  assert.equal(s.phase, "result");
  return (rouletteEngine as any).view(s, "p", { now }).zeroRound as number | null;
};
const min = ROULETTE_RULES.minBet;
assert.notEqual(run([{ type: "bet", kind: "straight", n: 0, amount: min }]), null, "0 for the minimum counts");
assert.equal(run([{ type: "bet", kind: "straight", n: 0, amount: min + 1 }]), null, "a bigger stake doesn't");
assert.equal(run([{ type: "bet", kind: "straight", n: 7, amount: min }]), null, "another number doesn't");
assert.equal(run([{ type: "bet", kind: "straight", n: 0, amount: min }, { type: "bet", kind: "red", amount: min }]), null, "extra bets don't");
assert.equal(run([{ type: "bet", kind: "straight", n: 0, amount: min }, { type: "bet", kind: "straight", n: 0, amount: min }]), null, "doubling up doesn't");
assert.equal(run([]), null, "no bet doesn't");
console.log("roulette zero: all assertions passed");
