// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.
import strict from "node:assert/strict";
import { drawEngine, holdemEngine } from "@/lib/casino/games/poker";
import { seededRng } from "@/lib/casino/rng";
import { HIDDEN_CARD } from "@/lib/casino/cards";

function run(engine, seed, steps) {
  const rng = seededRng(seed);
  let now = 2e7;
  const ctx = () => ({ now, rng });
  const s = engine.create(ctx());
  const ids = ["h1", "h2", "h3"];
  const bal = Object.fromEntries(ids.map((i) => [i, 5e4]));
  let humanNet = 0;
  const seated = new Set();
  const apply = (l) => {
    for (const x of l) {
      bal[x.playerId] += x.delta;
      humanNet += x.delta;
      (0, strict)(bal[x.playerId] >= 0, "neg bal");
    }
  };
  let hands = 0,
    showdowns = 0,
    lastHand = 0;
  const check = (tag) => {
    const seats = Object.values(s.seats);
    const stacks = seats.reduce((a, x) => a + x.stack, 0);
    const pot = s.phase === "bet" || s.phase === "draw" ? seats.reduce((a, x) => a + x.total, 0) : 0;
    strict.equal(
      stacks + pot + s.rakeTotal + s.botDrain - s.botMint + humanNet,
      0,
      `conservation ${tag} phase=${s.phase}`,
    );
    for (const x of seats) (0, strict)(x.stack >= 0 && x.bet >= 0, "negative");
  };
  for (let i = 0; i < steps; i++) {
    now += 400 + rng.int(3e3);
    for (const id of ids) {
      if (!seated.has(id) && rng.int(100) < 10) {
        const o = engine.join(s, { id, name: id, emoji: "x" }, { buyIn: 200 + rng.int(1800) }, bal[id], ctx());
        if (o.ok) {
          apply(o.ledger);
          seated.add(id);
        }
      } else if (seated.has(id) && rng.int(100) < 2) {
        apply(engine.leave(s, id, ctx()));
        seated.delete(id);
      }
    }
    apply(engine.tick(s, ctx()));
    check("tick");
    for (const id of ids) {
      if (!seated.has(id)) continue;
      const v = engine.view(s, id, { now });
      for (const seat of v.seats)
        if (!seat.you && seat.cards.length && !(s.shown && !seat.folded))
          (0, strict)(
            seat.cards.every((c) => c === HIDDEN_CARD),
            "leak",
          );
      if (v.phase === "result" && !s.shown) {
        for (const seat of v.seats)
          if (!seat.you)
            (0, strict)(
              seat.cards.every((c) => c === HIDDEN_CARD),
              "leak2",
            );
      }
      if (v.you.busted && v.phase !== "bet") {
        const o = engine.act(s, id, { type: "rebuy", amount: 500 }, bal[id], ctx());
        if (o.ok) apply(o.ledger);
      }
      if (v.you.sitOut && v.you.stack >= 10) engine.act(s, id, { type: "sitin" }, bal[id], ctx());
      if (v.you.mustDraw) {
        const d = [0, 1, 2, 3, 4].filter(() => rng.int(100) < 40).slice(0, 3);
        const o = engine.act(s, id, { type: "draw", discard: d }, bal[id], ctx());
        (0, strict)(o.ok, "draw " + o.error);
      }
      if (v.you.canAct && rng.int(100) < 70) {
        const r = rng.int(100);
        let a;
        if (r < 15) a = { type: "fold" };
        else if (r < 50) a = { type: v.you.canCheck ? "check" : "call" };
        else if (r < 85 && v.you.canRaise)
          a = { type: "raise", to: v.you.minRaiseTo + rng.int(Math.max(1, v.you.maxRaiseTo - v.you.minRaiseTo + 1)) };
        else if (v.you.canRaise) a = { type: "allin" };
        else a = { type: "call" };
        const o = engine.act(s, id, a, bal[id], ctx());
        if (!o.ok) {
          const o2 = engine.act(s, id, { type: v.you.canCheck ? "check" : "call" }, bal[id], ctx());
          (0, strict)(o2.ok, "fallback " + o2.error + " after " + o.error);
        } else apply(o.ledger);
        check("act");
      }
    }
    if (s.hand !== lastHand) {
      hands++;
      lastHand = s.hand;
    }
    if (s.shown) showdowns++;
  }
  for (const id of [...seated]) apply(engine.leave(s, id, ctx()));
  for (let k = 0; k < 30; k++) {
    now += 2e4;
    apply(engine.tick(s, ctx()));
    check("end");
  }
  strict.equal(engine.humanIds(s).length, 0);
  const humanTotal = Object.values(bal).reduce((a, b) => a + b, 0);
  return { hands, showdowns, net: humanTotal - 15e4, rake: s.rakeTotal };
}
for (const [name, eng] of [
  ["holdem", holdemEngine],
  ["draw", drawEngine],
]) {
  for (const seed of [1, 2, 3, 4, 5]) {
    const r = run(eng, seed, 4e3);
    console.log(name, seed, JSON.stringify(r));
    (0, strict)(r.hands > 50);
  }
}
console.log("poker: all assertions passed");
