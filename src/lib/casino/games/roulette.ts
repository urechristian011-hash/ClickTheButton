// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.
import { newBotIdentity } from "../bots";
import { baseTime, fail, ok } from "../engine";
import { NO_LIMIT } from "../limits";

export const ROULETTE_RULES = {
  maxHumans: 60,
  minOccupants: 6,
  betMs: 2e4,
  spinMs: 6e3,
  resultMs: 8e3,
  minBet: 5,
  maxStake: NO_LIMIT,
};
export const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const KINDS = ["straight", "red", "black", "even", "odd", "low", "high", "dozen", "column"];
export function betKey(kind, n) {
  return kind === "straight" || kind === "dozen" || kind === "column" ? `${kind}:${n}` : kind;
}
function parseKey(key) {
  const [kind, n] = key.split(":");
  return { kind, n: n === void 0 ? void 0 : Number(n) };
}
function validBet(kind, n) {
  if (typeof kind !== "string" || !KINDS.includes(kind)) return false;
  if (kind === "straight") return Number.isInteger(n) && n >= 0 && n <= 36;
  if (kind === "dozen" || kind === "column") return Number.isInteger(n) && n >= 1 && n <= 3;
  return n === void 0 || n === null;
}
export function betReturn(kind) {
  if (kind === "straight") return 36;
  if (kind === "dozen" || kind === "column") return 3;
  return 2;
}
export function betWins(kind, n, result) {
  switch (kind) {
    case "straight":
      return result === n;
    case "red":
      return result > 0 && RED_NUMBERS.has(result);
    case "black":
      return result > 0 && !RED_NUMBERS.has(result);
    case "even":
      return result > 0 && result % 2 === 0;
    case "odd":
      return result % 2 === 1;
    case "low":
      return result >= 1 && result <= 18;
    case "high":
      return result >= 19 && result <= 36;
    case "dozen":
      return result > 0 && Math.ceil(result / 12) === n;
    case "column":
      return result > 0 && ((result - 1) % 3) + 1 === n;
  }
}
const stakeOf = (seat) => Object.values(seat.bets).reduce((sum, v) => sum + v, 0);
const lastStakeOf = (seat) => Object.values(seat.last).reduce((sum, v) => sum + v, 0);
const humans = (s) => Object.values(s.seats).filter((x) => !x.bot && !x.gone);
const bots = (s) => Object.values(s.seats).filter((x) => x.bot);
function botPlaceBets(seat, ctx) {
  seat.bets = {};
  const count = 1 + ctx.rng.int(3);
  const amounts = [5, 10, 25, 50, 100, 250];
  for (let i = 0; i < count; i += 1) {
    const roll = ctx.rng.int(100);
    let key;
    if (roll < 40) key = betKey("straight", ctx.rng.int(37));
    else if (roll < 75) {
      const outside = ["red", "black", "even", "odd", "low", "high"];
      key = outside[ctx.rng.int(outside.length)];
    } else if (roll < 88) key = betKey("dozen", 1 + ctx.rng.int(3));
    else key = betKey("column", 1 + ctx.rng.int(3));
    seat.bets[key] = (seat.bets[key] ?? 0) + amounts[ctx.rng.int(amounts.length)];
  }
}
function adjustBots(s, ctx) {
  const wanted = humans(s).length === 0 ? 0 : Math.max(0, ROULETTE_RULES.minOccupants - humans(s).length);
  const current = bots(s);
  for (let i = current.length - 1; i >= wanted; i -= 1) delete s.seats[current[i].id];
  for (let i = current.length; i < wanted; i += 1) {
    const identity = newBotIdentity(
      Object.values(s.seats).map((x) => x.name),
      (s.botSeq += 1),
      ctx.rng,
    );
    const seat = { ...identity, bot: true, bets: {}, last: {}, gone: false };
    if (s.phase === "betting") botPlaceBets(seat, ctx);
    s.seats[seat.id] = seat;
  }
}
function startBetting(s, at, ctx) {
  s.round += 1;
  s.phase = "betting";
  s.endsAt = at + ROULETTE_RULES.betMs;
  s.result = null;
  s.summary = null;
  for (const seat of Object.values(s.seats)) {
    if (seat.gone) {
      delete s.seats[seat.id];
      continue;
    }
    if (stakeOf(seat) > 0) seat.last = { ...seat.bets };
    seat.bets = {};
  }
  adjustBots(s, ctx);
  for (const bot of bots(s)) botPlaceBets(bot, ctx);
}
function settle(s) {
  const result = s.result;
  const ledger = [];
  const rows = [];
  const zero = [];
  for (const seat of Object.values(s.seats)) {
    const staked = stakeOf(seat);
    if (staked === 0) continue;
    let payout = 0;
    for (const [key, amount] of Object.entries(seat.bets)) {
      const { kind, n } = parseKey(key);
      if (betWins(kind, n, result)) payout += amount * betReturn(kind);
    }
    if (!seat.bot && payout > 0) ledger.push({ playerId: seat.id, delta: payout });
    rows.push({ id: seat.id, name: seat.name, emoji: seat.emoji, bot: seat.bot, staked, payout });
    const keys = Object.keys(seat.bets);
    if (!seat.bot && keys.length === 1 && keys[0] === "straight:0" && seat.bets[keys[0]] === ROULETTE_RULES.minBet) zero.push(seat.id);
  }
  s.zero = zero;
  rows.sort((a, b) => b.payout - b.staked - (a.payout - a.staked));
  s.summary = rows.slice(0, 14);
  s.history.unshift(result);
  s.history = s.history.slice(0, 14);
  return ledger;
}
export const rouletteEngine = {
  id: "roulette",
  maxHumans: ROULETTE_RULES.maxHumans,
  minOccupants: ROULETTE_RULES.minOccupants,
  create(ctx) {
    return {
      phase: "betting",
      round: 1,
      endsAt: ctx.now + ROULETTE_RULES.betMs,
      result: null,
      history: [],
      seats: {},
      botSeq: 0,
      summary: null,
    };
  },
  join(s, who, _opts, _balance, ctx) {
    if (s.seats[who.id]) {
      s.seats[who.id].gone = false;
      return ok();
    }
    if (humans(s).length >= ROULETTE_RULES.maxHumans) return fail("This room is full.");
    s.seats[who.id] = { id: who.id, name: who.name, emoji: who.emoji, bot: false, bets: {}, last: {}, gone: false };
    adjustBots(s, ctx);
    return ok();
  },
  leave(s, playerId, ctx) {
    const seat = s.seats[playerId];
    if (!seat || seat.bot) return [];
    const ledger = [];
    const stake = stakeOf(seat);
    if (s.phase === "betting") {
      if (stake > 0) ledger.push({ playerId, delta: stake });
      delete s.seats[playerId];
    } else if (stake > 0 && s.phase === "spinning") {
      seat.gone = true;
    } else {
      delete s.seats[playerId];
    }
    adjustBots(s, ctx);
    return ledger;
  },
  act(s, playerId, raw, balance) {
    const seat = s.seats[playerId];
    if (!seat || seat.gone) return fail("You're not at this table.");
    const action = raw ?? {};
    if (s.phase !== "betting") return fail("Betting is closed \u2014 wait for the next spin.");
    if (action.type === "clear") {
      const stake = stakeOf(seat);
      seat.bets = {};
      return ok(stake > 0 ? [{ playerId, delta: stake }] : []);
    }
    if (action.type === "rebet") {
      if (stakeOf(seat) > 0) return fail("Clear your current bets first.");
      const total = lastStakeOf(seat);
      if (total === 0) return fail("No previous bets to repeat.");
      if (total > ROULETTE_RULES.maxStake) return fail("Those bets exceed the table limit.");
      if (total > balance) return fail("Not enough clicks to repeat your last bets.");
      seat.bets = { ...seat.last };
      return ok([{ playerId, delta: -total }]);
    }
    if (action.type === "bet") {
      if (!validBet(action.kind, action.n)) return fail("That isn't a valid bet.");
      const amount = Math.floor(Number(action.amount));
      if (!Number.isFinite(amount) || amount < ROULETTE_RULES.minBet) {
        return fail(`Minimum bet is ${ROULETTE_RULES.minBet} clicks.`);
      }
      if (stakeOf(seat) + amount > ROULETTE_RULES.maxStake) {
        return fail(`Table limit is ${ROULETTE_RULES.maxStake.toLocaleString("en-US")} clicks per spin.`);
      }
      if (amount > balance) return fail("Not enough clicks.");
      const key = betKey(action.kind, action.n);
      seat.bets[key] = (seat.bets[key] ?? 0) + amount;
      return ok([{ playerId, delta: -amount }]);
    }
    return fail("Unknown action.");
  },
  tick(s, ctx) {
    const ledger = [];
    for (let i = 0; i < 20 && s.endsAt <= ctx.now; i += 1) {
      const t = baseTime(s.endsAt, ctx.now);
      if (s.phase === "betting") {
        s.result = ctx.rng.int(37);
        s.phase = "spinning";
        s.endsAt = t + ROULETTE_RULES.spinMs;
      } else if (s.phase === "spinning") {
        ledger.push(...settle(s));
        for (const seat of Object.values(s.seats)) if (seat.gone) delete s.seats[seat.id];
        s.phase = "result";
        s.endsAt = t + ROULETTE_RULES.resultMs;
      } else {
        startBetting(s, t, ctx);
      }
    }
    return ledger;
  },
  view(s, viewerId) {
    const me = viewerId ? s.seats[viewerId] : void 0;
    const tableBets = Object.values(s.seats)
      .filter((seat) => !seat.gone && stakeOf(seat) > 0)
      .sort((a, b) => stakeOf(b) - stakeOf(a))
      .slice(0, 10)
      .map((seat) => ({
        name: seat.name,
        emoji: seat.emoji,
        bot: seat.bot,
        staked: stakeOf(seat),
        you: seat.id === viewerId,
      }));
    const summary =
      s.phase === "result" && s.summary
        ? s.summary.map((row) => ({
            name: row.name,
            emoji: row.emoji,
            bot: row.bot,
            staked: row.staked,
            payout: row.payout,
            you: row.id === viewerId,
          }))
        : null;
    const mine = s.summary?.find((row) => row.id === viewerId);
    return {
      game: "roulette",
      phase: s.phase,
      round: s.round,
      endsAt: s.endsAt,
      result: s.phase === "betting" ? null : s.result,
      history: s.history,
      yourBets: me ? { ...me.bets } : {},
      yourStake: me ? stakeOf(me) : 0,
      canRebet: Boolean(me && stakeOf(me) === 0 && lastStakeOf(me) > 0),
      tableBets,
      humans: humans(s).length,
      bots: bots(s).length,
      summary,
      yourPayout: s.phase === "result" && mine ? mine.payout : null,
      zeroRound: s.phase === "result" && viewerId && Array.isArray(s.zero) && s.zero.includes(viewerId) ? s.round : null,
      limits: { minBet: ROULETTE_RULES.minBet, maxStake: ROULETTE_RULES.maxStake },
    };
  },
  humanIds: (s) => humans(s).map((x) => x.id),
  botCount: (s) => bots(s).length,
  nextAt: (s) => s.endsAt,
};
