import assert from "node:assert/strict";
import { CLICK_BONUS_PER_SQUARE, WALL, WALL_SQUARES, clickValue, decayPrice, idleSteps, quoteBatch, wallPrice } from "@/lib/wall/rules";

assert.equal(WALL_SQUARES, 24000);
assert.equal(wallPrice(0), 5); assert.equal(wallPrice(9), 5); assert.equal(wallPrice(10), 6); assert.equal(wallPrice(1000), 105); assert.equal(wallPrice(24000), 2405);
for (let n = 0; n < 24000; n += 137) assert(wallPrice(n + 1) >= wallPrice(n), "price never falls as the wall fills");
// batch: unclaimed squares raise the price as you go; takeovers don't; recolours are cheap
// the price falls while nobody buys: nothing for the first hour, then -10% per hour, never below 1
const H = 3_600_000;
assert.equal(idleSteps(0), 0); assert.equal(idleSteps(H - 1), 0); assert.equal(idleSteps(H), 1); assert.equal(idleSteps(2 * H - 1), 1); assert.equal(idleSteps(2 * H), 2);
assert.equal(decayPrice(105, H - 1), 105); assert.equal(decayPrice(105, H), 95); assert.equal(decayPrice(105, 3 * H), Math.round(Math.round(Math.round(105 * 0.9) * 0.9) * 0.9));
assert.equal(decayPrice(105, 1000 * H), 1, "bottoms out at 1"); assert.equal(decayPrice(1, 1000 * H), 1); assert.equal(decayPrice(105, NaN), 105);
for (let h = 0; h < 200; h++) assert(decayPrice(500, (h + 1) * H) <= decayPrice(500, h * H), "never rises while idle");
assert.deepEqual(quoteBatch(Array(12).fill({ owned: "none" }), 0), { cost: 10 * 5 + 2 * 6, newClaims: 12, price: 6 });
assert.deepEqual(quoteBatch([{ owned: "other" }, { owned: "other" }], 10), { cost: 12, newClaims: 0, price: 6 });
assert.deepEqual(quoteBatch([{ owned: "mine" }, { owned: "mine" }, { owned: "none" }], 0), { cost: 2 * WALL.recolorCost + 5, newClaims: 1, price: 5 });
// a batch starting from a fallen price keeps rising by the normal amount from there
assert.deepEqual(quoteBatch(Array(12).fill({ owned: "none" }), 5, 60), { cost: 5 * 60 + 7 * 61, newClaims: 12, price: 61 }, "the 10th claimed square lifts it by 1");
assert.deepEqual(quoteBatch([{ owned: "none" }, { owned: "other" }], 1000, 50), { cost: 100, newClaims: 1, price: 50 });
console.log("wall rules: all assertions passed");

// click bonus: every owned square adds 0.001 to each click
{
  assert.equal(CLICK_BONUS_PER_SQUARE, 0.001);
  assert.equal(clickValue(0), 1);
  assert.equal(clickValue(1), 1.001);
  assert.equal(clickValue(250), 1.25);
  assert.equal(clickValue(-5), 1);
  assert.equal(clickValue(Number.NaN), 1);
  console.log("click value rules ok");
}
