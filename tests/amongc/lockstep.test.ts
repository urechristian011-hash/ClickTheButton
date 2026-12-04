/* Determinism test for Among C online: several simulated machines, each with its own copy of the wasm
   simulation, exchange inputs through a laggy, jittery fake network. They must all end up in identical states. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { Lockstep } = require("../../public/games/among-c/net.js");

const wasmBytes = readFileSync("public/games/among-c/among.wasm");
const module = new WebAssembly.Module(wasmBytes);

type Sim = Record<string, (...a: number[]) => number> & { memory: WebAssembly.Memory };
function makeSim(): Sim {
  const inst = new WebAssembly.Instance(module, {});
  return inst.exports as unknown as Sim;
}

let seedState = 12345;
function rnd() { seedState = (seedState * 1664525 + 1013904223) >>> 0; return seedState / 4294967296; }

type Node = { slot: number; sim: Sim; ls: InstanceType<typeof Lockstep>; keys: number; alive: boolean; inbox: { at: number; from: number; p: unknown }[] };

function setup(humans: number[], seed: number, delay = 20) {
  const nodes: Node[] = [];
  const mask = humans.reduce((m, s) => m | (1 << s), 0);
  for (const slot of humans) {
    const sim = makeSim();
    sim.init(seed);
    sim.net_start(seed, mask, 1, slot);
    const node: Node = { slot, sim, keys: 0, alive: true, inbox: [], ls: null as never };
    node.ls = new Lockstep({
      sim, slot, humans, delay, now: () => clock,
      localKeys: () => node.keys,
      applyText(s: number, type: number, arg: number, txt: string) {
        const buf = sim.ev_buf();
        const bytes = new TextEncoder().encode(txt.slice(0, 40));
        new Uint8Array(sim.memory.buffer, buf, 64).fill(0);
        new Uint8Array(sim.memory.buffer, buf, 64).set(bytes);
        sim.apply_event(s, type, arg, buf);
      },
    });
    nodes.push(node);
  }
  return nodes;
}

let clock = 0;
function runNetwork(nodes: Node[], ms: number, opts: { latency: [number, number]; loss?: number; deadAt?: Record<number, number> }) {
  const end = clock + ms;
  let lastSync = -1000;
  while (clock < end) {
    clock += 4; // 4ms of wall time
    for (const n of nodes) {
      if (!n.alive) continue;
      if (opts.deadAt && opts.deadAt[n.slot] !== undefined && clock >= opts.deadAt[n.slot]) { n.alive = false; continue; }
      // a few ticks per 4ms is more than the real 60/s; throttle to real time
      const target = Math.floor(clock / (1000 / 60));
      const ranBefore = n.ls.t;
      if (ranBefore < target) n.ls.pump(Math.min(3, target - ranBefore));
      // random player behaviour
      if (rnd() < 0.02) n.keys = Math.floor(rnd() * 16);
      const st = n.sim.game_state();
      if (rnd() < 0.01) {
        if (st === 2) {
          const pick = ["E", "Q", "R", "V", "L"][Math.floor(rnd() * 5)];
          n.ls.queueEvent(1, pick.charCodeAt(0), "");
        }
        if (st === 5) {
          if (rnd() < 0.5) n.ls.queueEvent(2, Math.floor(rnd() * 9) - 1, "");
          else n.ls.queueEvent(3, 0, "I SAW RED NEAR ELECTRICAL");
        }
        if (st === 2 && rnd() < 0.3) n.ls.queueEvent(4, Math.floor(rnd() * 5), "");
      }
    }
    // every 100 ms each machine syncs with the relay
    if (clock - lastSync >= 100) {
      lastSync = clock;
      for (const a of nodes) {
        if (!a.alive) continue;
        const out = JSON.parse(JSON.stringify(a.ls.outgoing()));
        for (const b of nodes) {
          if (b === a || !b.alive) continue;
          if (opts.loss && rnd() < opts.loss) continue;
          const lat = opts.latency[0] + rnd() * (opts.latency[1] - opts.latency[0]);
          b.inbox.push({ at: clock + lat, from: a.slot, p: out });
        }
      }
    }
    for (const n of nodes) {
      if (!n.alive) continue;
      const due = n.inbox.filter((m) => m.at <= clock).sort((x, y) => x.at - y.at);
      n.inbox = n.inbox.filter((m) => m.at > clock);
      for (const m of due) n.ls.incoming(m.from, m.p);
    }
  }
}

function compare(nodes: Node[], label: string) {
  const live = nodes.filter((n) => n.alive);
  // compare at the same tick: pump until all have the same t isn't possible; compare checkpoint hashes instead
  const common = Math.min(...live.map((n) => n.ls.t));
  const stamp = Math.floor(common / 60) * 60;
  const hs = live.map((n) => n.ls.hashes[stamp]);
  assert.ok(stamp > 0, `${label}: ran at least one second (ran ${common} ticks)`);
  for (const n of live) assert.equal(n.ls.mismatch, false, `${label}: slot ${n.slot} reported a desync`);
  for (const h of hs) assert.equal(h, hs[0], `${label}: checkpoint ${stamp} hashes agree`);
  return stamp;
}

// 1. two people + 6 bots, lagging network
{
  const nodes = setup([0, 3], 777);
  runNetwork(nodes, 60000, { latency: [60, 220] });
  const stamp = compare(nodes, "2 humans");
  console.log(`ok 2 humans: ${stamp} ticks in sync, states reached: ${nodes.map((n) => n.sim.game_state()).join(",")}`);
}
// 2. five humans, heavy jitter, some loss of whole sync packets (later packets carry everything again)
{
  const nodes = setup([0, 1, 2, 4, 6], 4242);
  runNetwork(nodes, 90000, { latency: [30, 450], loss: 0.15 });
  const stamp = compare(nodes, "5 humans");
  console.log(`ok 5 humans with loss: ${stamp} ticks in sync, adaptive delay: ${nodes.map((n) => n.ls.delay).join(",")}`);
}
// 3. a player vanishes mid-match: the others must agree on when they become a bot and keep going
{
  const nodes = setup([1, 2, 5], 99);
  runNetwork(nodes, 45000, { latency: [40, 200], deadAt: { 2: clock + 12000 } });
  const live = nodes.filter((n) => n.alive);
  assert.equal(live.length, 2);
  const stamp = compare(nodes, "dropout");
  for (const n of live) assert.ok(n.ls.t > 1500, "kept playing after the dropout (t=" + n.ls.t + ")");
  assert.equal(live[0].ls.dropAt[2], live[1].ls.dropAt[2], "same drop tick everywhere");
  console.log(`ok dropout: slot 2 became a bot at tick ${live[0].ls.dropAt[2]}, ${stamp} ticks in sync`);
}
// 4. solo: no network at all
{
  const nodes = setup([0], 5, 0);
  for (let i = 0; i < 600; i++) { clock += 17; nodes[0].ls.pump(2); }
  assert.ok(nodes[0].ls.t >= 600);
  console.log(`ok solo: ${nodes[0].ls.t} ticks`);
}
console.log("among-c lockstep tests passed");
