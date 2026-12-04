// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.
import { HIDDEN_CARD, evaluate3, newDeck, rankOf, shuffle, threeCardCategory, threeCardHandName } from "../cards";
import { baseTime, fail, ok } from "../engine";
import { NO_LIMIT } from "../limits";
import { newBotIdentity } from "../bots";

export const TC_RULES = {
  maxHumans: 6,
  minOccupants: 4,
  betMs: 14e3,
  decideMs: 15e3,
  resultMs: 7e3,
  minBet: 5,
  maxAnte: NO_LIMIT,
  maxPairPlus: NO_LIMIT,
};
const humansOf = (s) => Object.values(s.seats).filter((x) => !x.bot && !x.gone);
const botsOf = (s) => Object.values(s.seats).filter((x) => x.bot);
const staked = (x) => x.ante + x.pairPlus + x.playBet;
const dealt = (x) => x.cards.length === 3;
export function dealerQualifies(cards) {
  const score = evaluate3(cards);
  if (threeCardCategory(score) > 0) return true;
  return Math.max(...cards.map(rankOf)) >= 10;
}
export function shouldPlay(cards) {
  const score = evaluate3(cards);
  if (threeCardCategory(score) > 0) return true;
  const r = cards.map(rankOf).sort((a, b) => b - a);
  if (r[0] > 10) return true;
  if (r[0] < 10) return false;
  return r[1] > 4 || (r[1] === 4 && r[2] >= 2);
}
const PAIR_PLUS = { 1: 1, 2: 4, 3: 6, 4: 30, 5: 40 };
const ANTE_BONUS = { 3: 1, 4: 4, 5: 5 };
function adjustBots(s, ctx) {
  const humans = humansOf(s).length;
  const wanted = humans === 0 ? 0 : Math.max(0, TC_RULES.minOccupants - humans);
  const current = botsOf(s);
  for (let i = current.length - 1; i >= wanted; i -= 1) if (!dealt(current[i])) delete s.seats[current[i].id];
  for (let i = botsOf(s).length; i < wanted; i += 1) {
    const identity = newBotIdentity(
      Object.values(s.seats).map((x) => x.name),
      (s.botSeq += 1),
      ctx.rng,
    );
    s.seats[identity.id] = {
      ...identity,
      bot: true,
      ante: 0,
      pairPlus: 0,
      playBet: 0,
      cards: [],
      decision: null,
      net: null,
      payout: null,
      gone: false,
    };
    if (s.phase === "betting") botBets(s, ctx);
  }
}
function botBets(s, ctx) {
  for (const bot of botsOf(s)) {
    if (bot.ante > 0) continue;
    bot.ante = [10, 25, 50, 100][ctx.rng.int(4)];
    bot.pairPlus = ctx.rng.int(100) < 40 ? [5, 10, 25][ctx.rng.int(3)] : 0;
  }
}
function startBetting(s, at, ctx) {
  s.round += 1;
  s.phase = "betting";
  s.endsAt = at + TC_RULES.betMs;
  s.dealer = [];
  for (const x of Object.values(s.seats)) {
    if (x.gone) {
      delete s.seats[x.id];
      continue;
    }
    Object.assign(x, { ante: 0, pairPlus: 0, playBet: 0, cards: [], decision: null, net: null, payout: null });
  }
  adjustBots(s, ctx);
  botBets(s, ctx);
}
function allDecided(s) {
  return Object.values(s.seats).every((x) => !dealt(x) || x.decision !== null);
}
function deal(s, at, ctx) {
  const players = Object.values(s.seats).filter((x) => x.ante > 0);
  if (players.length === 0) return false;
  const deck = shuffle(newDeck(1), ctx.rng);
  for (const x of players) x.cards = [deck.pop(), deck.pop(), deck.pop()];
  s.dealer = [deck.pop(), deck.pop(), deck.pop()];
  for (const bot of players.filter((x) => x.bot)) {
    if (shouldPlay(bot.cards)) {
      bot.decision = "play";
      bot.playBet = bot.ante;
    } else bot.decision = "fold";
  }
  s.phase = "deciding";
  s.endsAt = at + TC_RULES.decideMs;
  if (allDecided(s)) s.endsAt = at + 1500;
  return true;
}
function settle(s) {
  const ledger = [];
  const dScore = evaluate3(s.dealer);
  const qualifies = dealerQualifies(s.dealer);
  for (const x of Object.values(s.seats)) {
    if (!dealt(x)) continue;
    if (x.decision === null) x.decision = "fold";
    const score = evaluate3(x.cards);
    const cat = threeCardCategory(score);
    let payout = 0;
    if (x.pairPlus > 0 && PAIR_PLUS[cat]) payout += x.pairPlus * (PAIR_PLUS[cat] + 1);
    if (x.decision === "play") {
      if (ANTE_BONUS[cat]) payout += x.ante * ANTE_BONUS[cat];
      if (!qualifies) payout += x.ante * 2 + x.playBet;
      else if (score > dScore) payout += (x.ante + x.playBet) * 2;
      else if (score === dScore) payout += x.ante + x.playBet;
    }
    x.payout = payout;
    x.net = payout - staked(x);
    if (!x.bot && payout > 0) ledger.push({ playerId: x.id, delta: payout });
  }
  return ledger;
}
export const threeCardEngine = {
  id: "threecard",
  maxHumans: TC_RULES.maxHumans,
  minOccupants: TC_RULES.minOccupants,
  create(ctx) {
    return { phase: "betting", round: 1, endsAt: ctx.now + TC_RULES.betMs, dealer: [], seats: {}, botSeq: 0 };
  },
  join(s, who, _o, _b, ctx) {
    const existing = s.seats[who.id];
    if (existing) {
      existing.gone = false;
      return ok();
    }
    if (humansOf(s).length >= TC_RULES.maxHumans) return fail("This table is full.");
    const bots = botsOf(s);
    if (humansOf(s).length + bots.length >= TC_RULES.maxHumans && bots.length) delete s.seats[bots[0].id];
    s.seats[who.id] = {
      id: who.id,
      name: who.name,
      emoji: who.emoji,
      bot: false,
      ante: 0,
      pairPlus: 0,
      playBet: 0,
      cards: [],
      decision: null,
      net: null,
      payout: null,
      gone: false,
    };
    adjustBots(s, ctx);
    return ok();
  },
  leave(s, playerId, ctx) {
    const x = s.seats[playerId];
    if (!x || x.bot) return [];
    const ledger = [];
    if (s.phase === "betting") {
      const back = x.ante + x.pairPlus;
      if (back > 0) ledger.push({ playerId, delta: back });
      delete s.seats[playerId];
    } else if (dealt(x) && s.phase === "deciding") {
      x.gone = true;
      if (x.decision === null) x.decision = "fold";
      if (allDecided(s)) s.endsAt = Math.min(s.endsAt, ctx.now);
    } else delete s.seats[playerId];
    adjustBots(s, ctx);
    return ledger;
  },
  act(s, playerId, raw, balance, ctx) {
    const x = s.seats[playerId];
    if (!x || x.gone) return fail("You're not at this table.");
    const a = raw ?? {};
    if (a.type === "ante" || a.type === "pairplus" || a.type === "clear") {
      if (s.phase !== "betting") return fail("Betting is closed \u2014 wait for the next hand.");
      if (a.type === "clear") {
        const back = x.ante + x.pairPlus;
        x.ante = 0;
        x.pairPlus = 0;
        return ok(back > 0 ? [{ playerId, delta: back }] : []);
      }
      const amount = Math.floor(Number(a.amount));
      if (!Number.isFinite(amount) || amount < 1) return fail("Pick a bet amount.");
      if (amount > balance) return fail("Not enough clicks.");
      if (a.type === "ante") {
        if (x.ante + amount > TC_RULES.maxAnte) return fail(`Ante max is ${TC_RULES.maxAnte.toLocaleString("en-US")}.`);
        if (x.ante + amount < TC_RULES.minBet) return fail(`Minimum ante is ${TC_RULES.minBet}.`);
        x.ante += amount;
      } else {
        if (x.ante === 0) return fail("Place your ante first.");
        if (x.pairPlus + amount > TC_RULES.maxPairPlus)
          return fail(`Pair Plus max is ${TC_RULES.maxPairPlus.toLocaleString("en-US")}.`);
        if (x.pairPlus + amount < TC_RULES.minBet) return fail(`Minimum Pair Plus is ${TC_RULES.minBet}.`);
        x.pairPlus += amount;
      }
      return ok([{ playerId, delta: -amount }]);
    }
    if (a.type === "play" || a.type === "fold") {
      if (s.phase !== "deciding" || !dealt(x)) return fail("There's no decision to make right now.");
      if (x.decision) return fail("You've already decided.");
      let ledger = [];
      if (a.type === "play") {
        if (x.ante > balance) return fail("Not enough clicks to play \u2014 you can fold instead.");
        x.decision = "play";
        x.playBet = x.ante;
        ledger = [{ playerId, delta: -x.ante }];
      } else x.decision = "fold";
      if (allDecided(s)) s.endsAt = Math.min(s.endsAt, ctx.now + 1200);
      return ok(ledger);
    }
    return fail("Unknown action.");
  },
  tick(s, ctx) {
    const ledger = [];
    for (let i = 0; i < 20 && s.endsAt <= ctx.now; i += 1) {
      const t = baseTime(s.endsAt, ctx.now);
      if (s.phase === "betting") {
        if (!deal(s, t, ctx)) s.endsAt = t + TC_RULES.betMs;
      } else if (s.phase === "deciding") {
        ledger.push(...settle(s));
        s.phase = "result";
        s.endsAt = t + TC_RULES.resultMs;
      } else startBetting(s, t, ctx);
    }
    return ledger;
  },
  view(s, viewerId) {
    const reveal = s.phase === "result";
    const seatView = (x) => {
      const mine = x.id === viewerId;
      const show = reveal || mine;
      return {
        id: x.id,
        name: x.name,
        emoji: x.emoji,
        bot: x.bot,
        you: mine,
        ante: x.ante,
        pairPlus: x.pairPlus,
        playBet: x.playBet,
        cards: dealt(x) ? (show ? x.cards : x.cards.map(() => HIDDEN_CARD)) : [],
        decision: x.decision,
        handName: dealt(x) && show ? threeCardHandName(evaluate3(x.cards)) : null,
        net: reveal ? x.net : null,
        payout: reveal ? x.payout : null,
      };
    };
    const seats = Object.values(s.seats).filter((x) => !x.gone || dealt(x));
    return {
      game: "threecard",
      phase: s.phase,
      round: s.round,
      endsAt: s.endsAt,
      dealer: s.dealer.length ? (reveal ? s.dealer : s.dealer.map(() => HIDDEN_CARD)) : [],
      dealerHand: reveal && s.dealer.length ? threeCardHandName(evaluate3(s.dealer)) : null,
      dealerQualifies: reveal && s.dealer.length ? dealerQualifies(s.dealer) : null,
      others: seats.filter((x) => x.id !== viewerId).map(seatView),
      you: viewerId && s.seats[viewerId] ? seatView(s.seats[viewerId]) : null,
      humans: humansOf(s).length,
      bots: botsOf(s).length,
      limits: { minBet: TC_RULES.minBet, maxAnte: TC_RULES.maxAnte, maxPairPlus: TC_RULES.maxPairPlus },
    };
  },
  humanIds: (s) => humansOf(s).map((x) => x.id),
  botCount: (s) => botsOf(s).length,
  nextAt: (s) => s.endsAt,
};
