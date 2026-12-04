import assert from "node:assert/strict";
import { WINDOW_CAP, WINDOW_MS, decideReward } from "@/lib/games/rules";
import type { RewardState } from "@/lib/games/rules";

const fresh = (): RewardState => ({ windowStart: 0, earned: 0, last: {} });
const T = 1_000_000_000;

// pays the listed amount and never a negative one
let d = decideReward(fresh(), T, "dusk-duel", "round");
assert(d.ok && d.clicks === 50);
d = decideReward(fresh(), T, "dusk-duel", "match");
assert(d.ok && d.clicks === 1000);
d = decideReward(fresh(), T, "dustline-tanks", "kill");
assert(d.ok && d.clicks === 100);
for (const [e, n] of [["clear_easy", 200], ["clear_medium", 400], ["clear_hard", 600], ["clear_expert", 1000], ["five_star", 800]] as const) {
  d = decideReward(fresh(), T, "fret-rush", e);
  assert(d.ok && d.clicks === n, `fret-rush ${e}`);
}
// a song can't be farmed: a second clear within 50 s is refused
const fr = decideReward(fresh(), T, "fret-rush", "clear_hard");
assert(fr.ok);
const frAgain = decideReward(fr.next, T + 10000, "fret-rush", "clear_hard");
assert(!frAgain.ok && frAgain.reason === "too_fast");

for (const [e, n] of [["tasks", 300], ["win", 800], ["online", 400]] as const) {
  d = decideReward(fresh(), T, "among-c", e);
  assert(d.ok && d.clicks === n, `among-c ${e}`);
}
const ac = decideReward(fresh(), T, "among-c", "win");
assert(ac.ok && !decideReward(ac.next, T + 20000, "among-c", "win").ok, "among-c win can't be farmed");

// unknown games / events / junk pay nothing
for (const [g, e] of [["nope", "kill"], ["dusk-duel", "kill"], ["dusk-duel", "__proto__"], ["__proto__", "x"], [null, null], ["dusk-duel", 5]] as const) {
  const r = decideReward(fresh(), T, g, e);
  assert(!r.ok && r.reason === "unknown", `${String(g)}/${String(e)}`);
}

// spamming is refused until the minimum gap has passed
const first = decideReward(fresh(), T, "dustline-tanks", "kill");
assert(first.ok);
const spam = decideReward(first.next, T + 500, "dustline-tanks", "kill");
assert(!spam.ok && spam.reason === "too_fast" && spam.retryMs === 1500);
const later = decideReward(first.next, T + 2000, "dustline-tanks", "kill");
assert(later.ok && later.next.earned === 200);

// the hourly cap holds, then resets
let s = fresh();
let paid = 0;
for (let i = 0; i < 1000; i++) {
  const r = decideReward(s, T + i * 2500, "dustline-tanks", "kill");
  s = r.next;
  if (r.ok) paid += r.clicks;
}
assert(paid <= WINDOW_CAP && paid >= WINDOW_CAP - 100, `paid ${paid}`);
const capped = decideReward(s, T + 1000 * 2500, "dustline-tanks", "kill");
assert(!capped.ok && capped.reason === "cap" && (capped.retryMs ?? 0) > 0);
const reopened = decideReward(s, s.windowStart + WINDOW_MS + 5000, "dustline-tanks", "kill");
assert(reopened.ok && reopened.next.earned === 100);

// the input state is never mutated
const orig = fresh();
decideReward(orig, T, "dusk-duel", "round");
assert.deepEqual(orig, fresh());
console.log("games rewards: all assertions passed");
