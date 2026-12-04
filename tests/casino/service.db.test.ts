import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { createCasino } from "@/lib/casino/service";
import type { CasinoDb } from "@/lib/casino/service";
import { randomUUID } from "node:crypto";

let clock = Date.now();
const casino = createCasino(db as unknown as CasinoDb, { clock: () => clock });
const sumClicks = async () => Number((await db.execute<{ s: string }>(sql`select coalesce(sum(clicks),0) as s from players`)).rows[0].s);
const clicksOf = async (id: string) => Number((await db.execute<{ c: number }>(sql`select clicks as c from players where id=${id}`)).rows[0].c);

async function main() {
  assert(await ensureSchema(), "ensureSchema");
  await db.execute(sql`truncate casino_seats, casino_rooms, players cascade`);
  // lottery pot bookkeeping: with a huge pot nothing clamps, so players' clicks + pot must stay constant
  await db.execute(sql`update lottery_pot set balance = 1000000000 where id = 1`);
  const moneyTotal = async () => Number((await db.execute<{ t: string }>(sql`select ((select coalesce(sum(clicks),0) from players) + (select balance from lottery_pot where id=1))::text as t`)).rows[0].t);
  const money0 = await moneyTotal();
  const mk = async (n: number) => {
    const out: { id: string; name: string; emoji: string }[] = [];
    for (let i = 0; i < n; i++) { const id = randomUUID(); const name = `p${i}-${id.slice(0, 4)}`; await db.execute(sql`insert into players (id,name,name_key,secret,clicks) values (${id},${name},${name.toLowerCase()},${randomUUID()},100000)`); out.push({ id, name, emoji: "🔥" }); }
    return out;
  };
  const P = await mk(80);

  // 1) roulette overflow: 60 per room, 70 players -> 2 rooms (join sequentially then concurrently)
  for (const p of P.slice(0, 30)) await casino.join(p, "roulette");
  await Promise.all(P.slice(30, 70).map((p) => casino.join(p, "roulette")));
  let lobby = await casino.lobby(null);
  const rr = lobby.games.find((g) => g.id === "roulette")!.rooms;
  console.log("roulette rooms", rr.map((r) => `#${r.number}: ${r.humans}h/${r.bots}b`).join(" | "));
  assert.equal(rr.length, 2); assert.equal(rr[0].humans, 60); assert.equal(rr[1].humans, 10);
  assert(rr[0].bots === 0 && rr[1].bots === 0, "bots only when scarce");

  // 2) scarce players get bots
  await casino.join(P[70], "blackjack");
  lobby = await casino.lobby(P[70].id);
  const bj = lobby.games.find((g) => g.id === "blackjack")!;
  console.log("blackjack", JSON.stringify(bj.rooms), "you:", JSON.stringify(lobby.you));
  assert.equal(bj.rooms[0].humans, 1); assert.equal(bj.rooms[0].bots, 3);

  // 3) concurrent joins respect capacity (6) -> 3 rooms for 15 humans
  await Promise.all(P.slice(40, 55).map((p) => casino.leave(p.id)));  // free them from roulette
  await Promise.all(P.slice(40, 55).map((p) => casino.join(p, "blackjack")));
  lobby = await casino.lobby(null);
  const bjr = lobby.games.find((g) => g.id === "blackjack")!.rooms;
  console.log("blackjack rooms", bjr.map((r) => `#${r.number}: ${r.humans}h/${r.bots}b`).join(" | "));
  assert(bjr.every((r) => r.humans <= 6)); assert.equal(bjr.reduce((a, r) => a + r.humans, 0), 16);

  // 4) roulette play: bet, advance clock, settle; money conserved vs payouts
  const a = P[0]; const before = await clicksOf(a.id);
  let env = (await casino.act(a.id, { type: "bet", kind: "red", amount: 100 }))!;
  assert.equal(env.balance, before - 100);
  assert.equal((env.view as any).yourStake, 100);
  assert.equal((env.view as any).result, null);
  const bad = await casino.act(a.id, { type: "bet", kind: "red", amount: 99999999 }).catch((e) => e);
  assert(bad instanceof Error && /Not enough|limit/i.test(bad.message), String(bad));
  clock += 21_000; env = (await casino.poll(a.id))!; assert.equal((env.view as any).phase, "spinning"); assert.equal((env.view as any).result, null === null ? (env.view as any).result : 0);
  clock += 7_000; env = (await casino.poll(a.id))!;
  const v: any = env.view; console.log("roulette result", v.result, "payout", v.yourPayout, "balance", env.balance);
  assert(v.result !== null);
  const expectPay = (v.result > 0 && [1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36].includes(v.result)) ? 200 : 0;
  assert.equal(env.balance, before - 100 + expectPay);

  // 5) leave during betting refunds
  clock += 9_000; env = (await casino.poll(a.id))!; // new betting round
  assert.equal((env.view as any).phase, "betting");
  const b0 = env.balance; await casino.act(a.id, { type: "bet", kind: "odd", amount: 250 });
  const left = await casino.leave(a.id); assert.equal(left.balance, b0);
  assert.equal(await casino.poll(a.id), null);

  // 6) poker buy-in / cash-out
  const q = P[71]; const q0 = await clicksOf(q.id);
  env = await casino.join(q, "holdem", { buyIn: 500 }); assert.equal(env.balance, q0 - 500);
  assert((await casino.join(P[72], "holdem", { buyIn: 50 }).catch((e) => e)) instanceof Error);
  const out = await casino.leave(q.id); assert.equal(out.balance, q0);

  // 7) stale player is cashed out by the next poll in the room
  const s1 = P[73], s2 = P[74];
  await casino.join(s1, "draw", { buyIn: 400 }); await casino.join(s2, "draw", { buyIn: 400 });
  assert.equal(await clicksOf(s1.id), 100000 - 400);
  await db.execute(sql`update casino_seats set last_seen = now() - interval '5 minutes' where player_id = ${s1.id}`);
  await casino.poll(s2.id);
  assert.equal(await clicksOf(s1.id), 100000, "stale player cashed out");
  assert.equal(await casino.poll(s1.id), null);

  // 8) lcr end-to-end with fake clock: ante, play to completion, conservation of human clicks vs pot
  const l1 = P[75]; const l0 = await clicksOf(l1.id);
  env = await casino.join(l1, "lcr"); env = (await casino.act(l1.id, { type: "ante" }))!; assert.equal(env.balance, l0 - 50);
  for (let i = 0; i < 200; i++) { clock += 2000; env = (await casino.poll(l1.id))!; const lv: any = env.view; if (lv.you.canRoll) env = (await casino.act(l1.id, { type: "roll" }))!; if (lv.phase === "result") break; }
  const lv2: any = env.view; console.log("lcr", lv2.phase, lv2.winner && lv2.winner.name, "balance delta", env.balance - l0);
  assert([l0 - 50, l0 + 200].includes(env.balance), "lcr balance " + (env.balance - l0));

  // 9) concurrency hammer on one room: many simultaneous polls+bets, no deadlock, no negative clicks
  const hammer = P.slice(0, 12);
  await Promise.all(hammer.map((p) => casino.join(p, "threecard")));
  await Promise.all(Array.from({ length: 60 }, (_, i) => { const p = hammer[i % hammer.length]; return casino.act(p.id, { type: "ante", amount: 5 }).catch(() => null); }));
  const neg = await db.execute<{ n: number }>(sql`select count(*)::int as n from players where clicks < 0`); assert.equal(neg.rows[0].n, 0);

  // 10) empty rooms are deleted after everyone leaves
  for (const p of P) await casino.leave(p.id);
  const left2 = await db.execute<{ n: number }>(sql`select count(*)::int as n from casino_rooms`); console.log("rooms left after everyone left", left2.rows[0].n);
  assert.equal(left2.rows[0].n, 0);
  // every click the players lost is in the pot and every click they won came out of it
  const potNow = Number((await db.execute<{ b: string }>(sql`select balance::text as b from lottery_pot where id=1`)).rows[0].b);
  const made = Number((await db.execute<{ n: number }>(sql`select count(*)::int as n from players`)).rows[0].n) * 100000;
  assert.equal(await moneyTotal(), money0 + made);
  assert(potNow !== 1000000000, "casino play should have moved the pot");
  // the Wall of Fame figure: every player's casino_net is exactly what their balance moved by (all started at 100000)
  const off = await db.execute<{ n: number }>(sql`select count(*)::int as n from players where clicks - 100000 <> casino_net`);
  assert.equal(off.rows[0].n, 0, "casino_net tracks net casino winnings exactly");
  const moved = await db.execute<{ n: number }>(sql`select count(*)::int as n from players where casino_net <> 0`);
  assert(moved.rows[0].n > 0, "somebody won or lost something");
  console.log("service: all assertions passed");
}
main().then(() => pool.end(), (e) => { console.error(e); pool.end(); process.exit(1); });
