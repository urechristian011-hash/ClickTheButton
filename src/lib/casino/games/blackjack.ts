// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.
import { HIDDEN_CARD, blackjackCardValue, blackjackValue, newDeck, shuffle } from "../cards";
import { baseTime, fail, ok } from "../engine";
import { NO_LIMIT } from "../limits";
import { newBotIdentity } from "../bots";

export const BJ_RULES = {
  maxHumans: 6,
  minOccupants: 4,
  betMs: 14e3,
  playMs: 22e3,
  dealerMs: 2500,
  resultMs: 6e3,
  minBet: 5,
  maxBet: NO_LIMIT,
  decks: 6,
  reshuffleBelow: 80,
  maxHands: 4,
};
const humansOf = (s) => Object.values(s.seats).filter((x) => !x.bot && !x.gone);
const botsOf = (s) => Object.values(s.seats).filter((x) => x.bot);
const isNatural = (h) => !h.fromSplit && h.cards.length === 2 && blackjackValue(h.cards).total === 21;
const tableBet = (seat) => (seat.hands.length ? seat.hands.reduce((a, h) => a + h.bet, 0) : seat.bet);
function draw(s, ctx) {
  if (s.shoe.length === 0) s.shoe = shuffle(newDeck(BJ_RULES.decks), ctx.rng);
  return s.shoe.pop();
}
function allDone(s) {
  return Object.values(s.seats).every((seat) => seat.hands.every((h) => h.done));
}
function autoFinish(hand) {
  const v = blackjackValue(hand.cards).total;
  if (v >= 21) hand.done = true;
}
function playBot(seat, s, ctx) {
  const dealerUp = blackjackCardValue(s.dealer[0]);
  for (const hand of seat.hands) {
    for (let guard = 0; guard < 12 && !hand.done; guard += 1) {
      const { total, soft } = blackjackValue(hand.cards);
      if (total >= 21) break;
      const standAt = soft ? 18 : dealerUp >= 7 ? 17 : 12;
      if (total >= standAt) break;
      hand.cards.push(draw(s, ctx));
    }
    hand.done = true;
  }
}
function adjustBots(s, ctx) {
  const humans = humansOf(s).length;
  const wanted = humans === 0 ? 0 : Math.max(0, BJ_RULES.minOccupants - humans);
  const current = botsOf(s);
  for (let i = current.length - 1; i >= wanted; i -= 1) {
    if (s.phase === "betting" || current[i].hands.length === 0) delete s.seats[current[i].id];
  }
  const have = botsOf(s).length;
  for (let i = have; i < wanted; i += 1) {
    const identity = newBotIdentity(
      Object.values(s.seats).map((x) => x.name),
      (s.botSeq += 1),
      ctx.rng,
    );
    const bet = [10, 25, 50, 100, 250][ctx.rng.int(5)];
    s.seats[identity.id] = {
      ...identity,
      bot: true,
      bet: s.phase === "betting" ? bet : 0,
      hands: [],
      gone: false,
      results: [],
    };
  }
}
function startBetting(s, at, ctx) {
  s.round += 1;
  s.phase = "betting";
  s.endsAt = at + BJ_RULES.betMs;
  s.dealer = [];
  for (const seat of Object.values(s.seats)) {
    if (seat.gone) {
      delete s.seats[seat.id];
      continue;
    }
    seat.hands = [];
    seat.results = [];
    seat.bet = 0;
  }
  adjustBots(s, ctx);
  for (const bot of botsOf(s)) bot.bet = [10, 25, 50, 100, 250][ctx.rng.int(5)];
  if (s.shoe.length < BJ_RULES.reshuffleBelow) s.shoe = shuffle(newDeck(BJ_RULES.decks), ctx.rng);
}
function deal(s, at, ctx) {
  const bettors = Object.values(s.seats).filter((x) => x.bet > 0);
  if (bettors.length === 0) return false;
  for (const seat of bettors) {
    seat.hands = [{ cards: [], bet: seat.bet, done: false, fromSplit: false, doubled: false }];
    seat.bet = 0;
  }
  for (let pass = 0; pass < 2; pass += 1) {
    for (const seat of bettors) seat.hands[0].cards.push(draw(s, ctx));
    s.dealer.push(draw(s, ctx));
  }
  for (const seat of bettors) autoFinish(seat.hands[0]);
  const up = blackjackCardValue(s.dealer[0]);
  const dealerNatural = (up === 10 || up === 11) && blackjackValue(s.dealer).total === 21;
  if (dealerNatural) {
    for (const seat of bettors) seat.hands[0].done = true;
  } else {
    for (const bot of bettors.filter((x) => x.bot)) playBot(bot, s, ctx);
  }
  if (allDone(s)) {
    startDealer(s, at, ctx);
  } else {
    s.phase = "playing";
    s.endsAt = at + BJ_RULES.playMs;
  }
  return true;
}
function startDealer(s, at, ctx) {
  const anyLive = Object.values(s.seats).some((seat) =>
    seat.hands.some((h) => blackjackValue(h.cards).total <= 21 && !isNatural(h)),
  );
  if (anyLive) {
    for (let guard = 0; guard < 20; guard += 1) {
      if (blackjackValue(s.dealer).total >= 17) break;
      s.dealer.push(draw(s, ctx));
    }
  }
  for (const seat of Object.values(s.seats)) for (const h of seat.hands) h.done = true;
  s.phase = "dealer";
  s.endsAt = at + BJ_RULES.dealerMs;
}
function settle(s) {
  const ledger = [];
  const dv = blackjackValue(s.dealer).total;
  const dealerNatural = s.dealer.length === 2 && dv === 21;
  for (const seat of Object.values(s.seats)) {
    seat.results = [];
    for (const h of seat.hands) {
      const v = blackjackValue(h.cards).total;
      let outcome;
      let payout = 0;
      if (v > 21) outcome = "bust";
      else if (isNatural(h)) {
        if (dealerNatural) {
          outcome = "push";
          payout = h.bet;
        } else {
          outcome = "blackjack";
          payout = Math.floor(h.bet * 2.5);
        }
      } else if (dealerNatural) outcome = "lose";
      else if (dv > 21 || v > dv) {
        outcome = "win";
        payout = h.bet * 2;
      } else if (v === dv) {
        outcome = "push";
        payout = h.bet;
      } else outcome = "lose";
      seat.results.push({ outcome, payout });
      if (!seat.bot && payout > 0) ledger.push({ playerId: seat.id, delta: payout });
    }
  }
  return ledger;
}
export const blackjackEngine = {
  id: "blackjack",
  maxHumans: BJ_RULES.maxHumans,
  minOccupants: BJ_RULES.minOccupants,
  create(ctx) {
    return {
      phase: "betting",
      round: 1,
      endsAt: ctx.now + BJ_RULES.betMs,
      shoe: shuffle(newDeck(BJ_RULES.decks), ctx.rng),
      dealer: [],
      seats: {},
      botSeq: 0,
    };
  },
  join(s, who, _o, _b, ctx) {
    const existing = s.seats[who.id];
    if (existing) {
      existing.gone = false;
      return ok();
    }
    if (humansOf(s).length >= BJ_RULES.maxHumans) return fail("This table is full.");
    const bots = botsOf(s);
    if (humansOf(s).length + bots.length >= BJ_RULES.maxHumans && bots.length) delete s.seats[bots[0].id];
    s.seats[who.id] = {
      id: who.id,
      name: who.name,
      emoji: who.emoji,
      bot: false,
      bet: 0,
      hands: [],
      gone: false,
      results: [],
    };
    adjustBots(s, ctx);
    return ok();
  },
  leave(s, playerId, ctx) {
    const seat = s.seats[playerId];
    if (!seat || seat.bot) return [];
    const ledger = [];
    if (s.phase === "betting") {
      if (seat.bet > 0) ledger.push({ playerId, delta: seat.bet });
      delete s.seats[playerId];
    } else if (seat.hands.length && s.phase !== "result") {
      seat.gone = true;
      for (const h of seat.hands) h.done = true;
    } else {
      delete s.seats[playerId];
    }
    adjustBots(s, ctx);
    if (s.phase === "playing" && allDone(s)) s.endsAt = Math.min(s.endsAt, ctx.now);
    return ledger;
  },
  act(s, playerId, raw, balance, ctx) {
    const seat = s.seats[playerId];
    if (!seat || seat.gone) return fail("You're not at this table.");
    const a = raw ?? {};
    if (a.type === "bet" || a.type === "clear") {
      if (s.phase !== "betting") return fail("Betting is closed \u2014 wait for the next hand.");
      if (a.type === "clear") {
        const refund = seat.bet;
        seat.bet = 0;
        return ok(refund > 0 ? [{ playerId, delta: refund }] : []);
      }
      const amount = Math.floor(Number(a.amount));
      if (!Number.isFinite(amount) || amount < 1) return fail("Pick a bet amount.");
      if (seat.bet + amount > BJ_RULES.maxBet)
        return fail(`Table max is ${BJ_RULES.maxBet.toLocaleString("en-US")} clicks.`);
      if (seat.bet + amount < BJ_RULES.minBet) return fail(`Minimum bet is ${BJ_RULES.minBet} clicks.`);
      if (amount > balance) return fail("Not enough clicks.");
      seat.bet += amount;
      return ok([{ playerId, delta: -amount }]);
    }
    if (!["hit", "stand", "double", "split"].includes(String(a.type))) return fail("Unknown action.");
    if (s.phase !== "playing") return fail("It isn't time to play a hand.");
    const idx = a.hand === void 0 ? seat.hands.findIndex((h) => !h.done) : Number(a.hand);
    const hand = seat.hands[idx];
    if (!hand || hand.done) return fail("No hand to play.");
    let ledger = [];
    if (a.type === "stand") hand.done = true;
    else if (a.type === "hit") {
      hand.cards.push(draw(s, ctx));
      autoFinish(hand);
    } else if (a.type === "double") {
      if (hand.cards.length !== 2) return fail("You can only double on your first two cards.");
      if (hand.bet > balance) return fail("Not enough clicks to double.");
      ledger = [{ playerId, delta: -hand.bet }];
      hand.bet *= 2;
      hand.doubled = true;
      hand.cards.push(draw(s, ctx));
      hand.done = true;
    } else {
      const same = hand.cards.length === 2 && blackjackCardValue(hand.cards[0]) === blackjackCardValue(hand.cards[1]);
      if (!same) return fail("You can only split a pair.");
      if (seat.hands.length >= BJ_RULES.maxHands) return fail("Too many hands.");
      if (hand.bet > balance) return fail("Not enough clicks to split.");
      ledger = [{ playerId, delta: -hand.bet }];
      const second = hand.cards.pop();
      const aces = blackjackCardValue(second) === 11;
      const next = { cards: [second], bet: hand.bet, done: false, fromSplit: true, doubled: false };
      hand.fromSplit = true;
      hand.cards.push(draw(s, ctx));
      next.cards.push(draw(s, ctx));
      seat.hands.splice(idx + 1, 0, next);
      for (const h of [hand, next]) {
        autoFinish(h);
        if (aces) h.done = true;
      }
    }
    if (allDone(s)) s.endsAt = Math.min(s.endsAt, ctx.now + 1e3);
    return ok(ledger);
  },
  tick(s, ctx) {
    const ledger = [];
    for (let i = 0; i < 20 && s.endsAt <= ctx.now; i += 1) {
      const t = baseTime(s.endsAt, ctx.now);
      if (s.phase === "betting") {
        if (!deal(s, t, ctx)) s.endsAt = t + BJ_RULES.betMs;
      } else if (s.phase === "playing") {
        startDealer(s, t, ctx);
      } else if (s.phase === "dealer") {
        ledger.push(...settle(s));
        s.phase = "result";
        s.endsAt = t + BJ_RULES.resultMs;
      } else {
        startBetting(s, t, ctx);
      }
    }
    return ledger;
  },
  view(s, viewerId) {
    const reveal = s.phase === "dealer" || s.phase === "result";
    const dealer = s.dealer.map((c, i) => (i === 1 && !reveal ? HIDDEN_CARD : c));
    const seatView = (seat) => {
      const hands = seat.hands.map((h, i) => {
        const { total, soft } = blackjackValue(h.cards);
        const res = s.phase === "result" ? seat.results[i] : void 0;
        const live = s.phase === "playing" && !h.done && seat.id === viewerId;
        return {
          cards: h.cards,
          bet: h.bet,
          value: total,
          soft,
          done: h.done,
          outcome: res?.outcome ?? null,
          payout: res ? res.payout : null,
          canHit: live,
          canDouble: live && h.cards.length === 2,
          canSplit:
            live &&
            h.cards.length === 2 &&
            seat.hands.length < BJ_RULES.maxHands &&
            blackjackCardValue(h.cards[0]) === blackjackCardValue(h.cards[1]),
        };
      });
      return {
        id: seat.id,
        name: seat.name,
        emoji: seat.emoji,
        bot: seat.bot,
        you: seat.id === viewerId,
        bet: tableBet(seat),
        hands,
      };
    };
    const seats = Object.values(s.seats).filter((x) => !x.gone || x.hands.length);
    return {
      game: "blackjack",
      phase: s.phase,
      round: s.round,
      endsAt: s.endsAt,
      dealer,
      dealerValue: reveal && s.dealer.length ? blackjackValue(s.dealer).total : null,
      others: seats.filter((x) => x.id !== viewerId).map(seatView),
      you: viewerId && s.seats[viewerId] ? seatView(s.seats[viewerId]) : null,
      humans: humansOf(s).length,
      bots: botsOf(s).length,
      limits: { minBet: BJ_RULES.minBet, maxBet: BJ_RULES.maxBet },
    };
  },
  humanIds: (s) => humansOf(s).map((x) => x.id),
  botCount: (s) => botsOf(s).length,
  nextAt: (s) => s.endsAt,
};
