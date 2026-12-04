import assert from "node:assert/strict";
import { applyBanter, dueChat } from "@/lib/casino/banter";

const rng = { int: (n: number) => 0 }; // always rolls low → every chance passes, first pick chosen
let view: any;
const engine = { view: () => view };
const state: any = {};
const bot = { name: "LuckyLou", emoji: "🦊", bot: true };
const me = { name: "Sam", emoji: "🔥", bot: false };

// first look at a table: a bot greets the human by name, delayed so it "types"
view = { game: "blackjack", phase: "betting", round: 1, others: [{ ...bot, hands: [] }, { ...me, hands: [] }] };
applyBanter(state, "blackjack", engine, 1000, rng);
assert.equal(state.talk.chat.length, 1);
assert.match(state.talk.chat[0].text, /Sam|\{name\}/); assert(!state.talk.chat[0].text.includes("{name}"));
assert.equal(state.talk.chat[0].name, "LuckyLou");
assert(state.talk.chat[0].at > 1000);
assert.equal(dueChat(state, 1000).length, 0);
assert.equal(dueChat(state, 5000).length, 1);

// the same phase polled again says nothing new
applyBanter(state, "blackjack", engine, 1100, rng);
assert.equal(state.talk.chat.length, 1);

// the round ends and the human busted: a taunt aimed at them
view = { game: "blackjack", phase: "result", round: 1, others: [{ ...bot, hands: [{ outcome: "win" }] }, { ...me, hands: [{ outcome: "bust" }] }] };
applyBanter(state, "blackjack", engine, 20000, rng);
assert.equal(state.talk.chat.length, 2);
assert.equal(state.talk.chat[1].to, "Sam");
assert(state.talk.chat[1].text.includes("Sam"));
applyBanter(state, "blackjack", engine, 20500, rng); // result polled again: no duplicates
assert.equal(state.talk.chat.length, 2);

// a human win draws a sore-loser line
view = { game: "blackjack", phase: "result", round: 2, others: [{ ...bot, hands: [{ outcome: "lose" }] }, { ...me, hands: [{ outcome: "win" }] }] };
applyBanter(state, "blackjack", engine, 40000, rng);
assert(state.talk.chat.length >= 3);

// other games' shapes don't throw and produce a taunt on a loss
const shapes: Record<string, any> = {
  threecard: { phase: "result", round: 1, others: [{ ...bot, net: 10 }, { ...me, net: -10 }] },
  roulette: { phase: "result", round: 1, tableBets: [{ ...bot }], summary: [{ ...me, staked: 10, payout: 0 }] },
  lcr: { phase: "result", round: 1, players: [{ ...bot }, { ...me }], winner: { ...bot } },
  holdem: { phase: "result", hand: 1, seats: [{ ...bot, won: 50 }, { ...me, won: 0, inHand: true }] },
};
for (const [game, v] of Object.entries(shapes)) {
  const st: any = { talk: { key: "x", phase: "bet", seq: 0, chat: [] } };
  applyBanter(st, game as any, { view: () => v }, 1000, rng);
  assert.equal(st.talk.chat.length, 1, game);
  assert.equal(st.talk.chat[0].to, "Sam", game);
}

// no humans or no bots → silence; a broken view never throws
const quiet: any = {};
applyBanter(quiet, "blackjack", { view: () => ({ phase: "betting", round: 1, others: [{ ...bot, hands: [] }] }) }, 0, rng);
assert.equal((quiet.talk?.chat ?? []).length, 0);
applyBanter({}, "blackjack", { view: () => { throw new Error("boom"); } }, 0, rng);

// chat is capped
const cap: any = { talk: { key: "x", phase: "bet", seq: 0, chat: [] } };
for (let i = 0; i < 30; i += 1) applyBanter(cap, "threecard", { view: () => ({ phase: "result", round: i, others: [{ ...bot, net: 1 }, { ...me, net: -1 }] }) }, i * 100000, { int: () => 0 });
assert(cap.talk.chat.length <= 12);
console.log("banter: all assertions passed");
