// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.
import {
  HIDDEN_CARD,
  evaluate5,
  evaluateBest,
  newDeck,
  pokerCategory,
  pokerHandName,
  rankOf,
  shuffle,
  suitOf,
} from "../cards";
import { NO_LIMIT } from "../limits";
import { baseTime, fail, ok } from "../engine";
import { newBotIdentity } from "../bots";

export const POKER_RULES = {
  maxHumans: 6,
  minOccupants: 4,
  smallBlind: 5,
  bigBlind: 10,
  minBuyIn: 200,
  maxBuyIn: NO_LIMIT,
  humanTurnMs: 25e3,
  botMinMs: 1100,
  botSpanMs: 1600,
  drawMs: 18e3,
  resultMs: 7500,
  idleMs: 2e3,
  rakePct: 0.05,
  rakeCap: 50,
  maxDiscards: 3,
  botStack: 1e3,
};
const STREETS = { holdem: ["Pre-flop", "Flop", "Turn", "River"], draw: ["First bet", "Draw", "Final bet"] };
const humansOf = (s) => Object.values(s.seats).filter((x) => !x.bot && !x.gone);
const botsOf = (s) => Object.values(s.seats).filter((x) => x.bot && !x.gone);
const potOf = (s) => Object.values(s.seats).reduce((a, x) => a + x.total, 0);
const live = (s) => s.players.map((id) => s.seats[id]).filter((x) => x && x.inHand && !x.folded);
const actionable = (s) => live(s).filter((x) => !x.allIn && x.stack > 0);
const eligible = (s) => s.order.map((id) => s.seats[id]).filter((x) => x && !x.gone && !x.sitOut && x.stack > 0);
function botDelay(ctx) {
  return POKER_RULES.botMinMs + ctx.rng.int(POKER_RULES.botSpanMs);
}
function preflopStrength(cards) {
  const [a, b] = cards.map(rankOf).sort((x, y) => y - x);
  const suited = suitOf(cards[0]) === suitOf(cards[1]);
  if (a === b) return 0.5 + (a / 12) * 0.4;
  let v = ((a + b) / 24) * 0.5 + (a === 12 ? 0.12 : 0) + (a >= 9 && b >= 9 ? 0.1 : 0);
  if (suited) v += 0.06;
  if (a - b <= 1) v += 0.05;
  return Math.min(0.85, v);
}
function postflopStrength(hole, board) {
  const score = evaluateBest([...hole, ...board]);
  const cat = pokerCategory(score);
  const counts = new Map();
  for (const c of [...hole, ...board]) counts.set(rankOf(c), (counts.get(rankOf(c)) ?? 0) + 1);
  const involved = hole.some((c) => (counts.get(rankOf(c)) ?? 0) >= 2);
  switch (cat) {
    case 0:
      return 0.12;
    case 1:
      return involved ? 0.46 : 0.2;
    case 2:
      return involved ? 0.72 : 0.35;
    case 3:
      return involved ? 0.8 : 0.4;
    case 4:
      return 0.88;
    case 5:
      return 0.9;
    case 6:
      return 0.95;
    default:
      return 0.99;
  }
}
function drawStrength(cards) {
  const cat = pokerCategory(evaluate5(cards));
  const high = Math.max(...cards.map(rankOf));
  if (cat === 0) return high === 12 ? 0.16 : 0.1;
  if (cat === 1)
    return (
      0.4 +
      (cards
        .map(rankOf)
        .sort((a, b) => b - a)
        .find((r, i, arr) => arr.indexOf(r) !== i) ?? 0) /
        60
    );
  if (cat === 2) return 0.7;
  if (cat === 3) return 0.8;
  return 0.92;
}
function botDecide(s, seat, ctx) {
  const strength =
    s.variant === "holdem"
      ? s.board.length === 0
        ? preflopStrength(seat.cards)
        : postflopStrength(seat.cards, s.board)
      : drawStrength(seat.cards);
  const toCall = Math.min(seat.stack, s.currentBet - seat.bet);
  const pot = potOf(s);
  const roll = ctx.rng.int(100);
  const maxTo = seat.bet + seat.stack;
  const minTo = Math.min(maxTo, s.currentBet + s.minRaise);
  const sized = (frac) =>
    Math.max(
      minTo,
      Math.min(maxTo, s.currentBet + Math.round((pot * frac) / POKER_RULES.smallBlind) * POKER_RULES.smallBlind),
    );
  if (toCall === 0) {
    if (strength > 0.65 && roll < 70) return { type: "raise", to: sized(0.5 + ctx.rng.int(30) / 100) };
    if (strength > 0.4 && roll < 25) return { type: "raise", to: sized(0.4) };
    if (roll < 4) return { type: "raise", to: sized(0.5) };
    return { type: "check" };
  }
  const odds = toCall / (pot + toCall);
  if (strength > 0.82 && roll < 50) return { type: "raise", to: sized(0.75) };
  if (strength + 0.1 >= odds || roll < 5) return { type: "call" };
  return { type: "fold" };
}
function botDiscards(cards, ctx) {
  const counts = new Map();
  for (const c of cards) counts.set(rankOf(c), (counts.get(rankOf(c)) ?? 0) + 1);
  const paired = cards.map((c, i) => ({ c, i })).filter(({ c }) => (counts.get(rankOf(c)) ?? 0) === 1);
  if (pokerCategory(evaluate5(cards)) >= 4) return [];
  const keepAll = paired.length === 0 || pokerCategory(evaluate5(cards)) >= 6;
  if (keepAll) return [];
  const sorted = [...paired].sort((a, b) => rankOf(a.c) - rankOf(b.c));
  const pairedCount = cards.length - paired.length;
  let take =
    pairedCount === 0 ? Math.min(POKER_RULES.maxDiscards, 3) : Math.min(POKER_RULES.maxDiscards, paired.length);
  if (pairedCount === 0 && ctx.rng.int(100) < 50) take = 3;
  return sorted.slice(0, take).map((x) => x.i);
}
function setTurn(s, idx, at, ctx) {
  s.turn = idx;
  const seat = s.seats[s.players[idx]];
  s.turnEndsAt = at + (seat.bot ? botDelay(ctx) : POKER_RULES.humanTurnMs);
  s.endsAt = s.turnEndsAt;
}
function nextActionableIdx(s, from) {
  const n = s.players.length;
  for (let i = 1; i <= n; i += 1) {
    const idx = (from + i) % n;
    const x = s.seats[s.players[idx]];
    if (x.inHand && !x.folded && !x.allIn && x.stack > 0) return idx;
  }
  return -1;
}
function drawCard(s) {
  return s.deck.pop();
}
function adjustBots(s, ctx) {
  const humans = humansOf(s).length;
  const wanted = humans === 0 ? 0 : Math.max(0, POKER_RULES.minOccupants - humans);
  const bots = botsOf(s);
  for (let i = bots.length - 1; i >= wanted; i -= 1) {
    const b = bots[i];
    if (b.inHand && s.phase !== "result" && s.phase !== "idle") {
      b.gone = true;
      continue;
    }
    s.botDrain += b.stack;
    delete s.seats[b.id];
    s.order = s.order.filter((id) => id !== b.id);
  }
  for (let i = botsOf(s).length; i < wanted; i += 1) {
    const identity = newBotIdentity(
      Object.values(s.seats).map((x) => x.name),
      (s.botSeq += 1),
      ctx.rng,
    );
    s.seats[identity.id] = blankSeat(identity.id, identity.name, identity.emoji, true, POKER_RULES.botStack);
    s.botMint += POKER_RULES.botStack;
    s.order.push(identity.id);
  }
}
function blankSeat(id, name, emoji, bot, stack) {
  return {
    id,
    name,
    emoji,
    bot,
    gone: false,
    stack,
    sitOut: false,
    timeouts: 0,
    cards: [],
    inHand: false,
    folded: false,
    allIn: false,
    bet: 0,
    total: 0,
    acted: false,
    drew: false,
    last: null,
    won: 0,
    handName: null,
  };
}
function goIdle(s, at) {
  s.phase = "idle";
  s.turn = -1;
  s.turnEndsAt = null;
  s.endsAt = at + POKER_RULES.idleMs;
}
function startHand(s, at, ctx) {
  for (const x of Object.values(s.seats)) {
    if (x.gone) {
      if (x.bot) s.botDrain += x.stack;
      delete s.seats[x.id];
      continue;
    }
    if (x.bot) {
      if (x.stack < POKER_RULES.bigBlind * 20) {
        s.botMint += POKER_RULES.botStack - x.stack;
        x.stack = POKER_RULES.botStack;
      } else if (x.stack > 4e3) {
        s.botDrain += x.stack - 1500;
        x.stack = 1500;
      }
    } else if (x.stack === 0) x.sitOut = true;
  }
  s.order = s.order.filter((id) => s.seats[id]);
  adjustBots(s, ctx);
  for (const x of Object.values(s.seats)) {
    Object.assign(x, {
      cards: [],
      inHand: false,
      folded: false,
      allIn: false,
      bet: 0,
      total: 0,
      acted: false,
      drew: false,
      last: null,
      won: 0,
      handName: null,
    });
  }
  const elig = eligible(s);
  if (elig.length < 2) {
    s.players = [];
    s.board = [];
    goIdle(s, at);
    return;
  }
  const ids = elig.map((x) => x.id);
  let bi = s.buttonId ? ids.indexOf(s.buttonId) : -1;
  if (bi < 0) {
    const old = s.buttonId ? s.order.indexOf(s.buttonId) : -1;
    bi = 0;
    for (let k = 1; k <= s.order.length && old >= 0; k += 1) {
      const cand = ids.indexOf(s.order[(old + k) % s.order.length]);
      if (cand >= 0) {
        bi = cand;
        break;
      }
    }
  } else bi = (bi + 1) % ids.length;
  s.buttonId = ids[bi];
  s.players = ids;
  s.buttonIdx = bi;
  s.hand += 1;
  s.street = 0;
  s.board = [];
  s.shown = false;
  s.rake = 0;
  s.deck = shuffle(newDeck(1), ctx.rng);
  const per = s.variant === "holdem" ? 2 : 5;
  for (const id of ids) {
    const x = s.seats[id];
    x.inHand = true;
    x.cards = [];
  }
  for (let r = 0; r < per; r += 1) for (const id of ids) s.seats[id].cards.push(drawCard(s));
  const n = ids.length;
  const sbIdx = n === 2 ? bi : (bi + 1) % n;
  const bbIdx = n === 2 ? (bi + 1) % n : (bi + 2) % n;
  const post = (idx2, amount, label) => {
    const x = s.seats[ids[idx2]];
    const pay = Math.min(x.stack, amount);
    x.stack -= pay;
    x.bet += pay;
    x.total += pay;
    if (x.stack === 0) x.allIn = true;
    x.last = label;
  };
  post(sbIdx, POKER_RULES.smallBlind, "Small blind");
  post(bbIdx, POKER_RULES.bigBlind, "Big blind");
  s.currentBet = POKER_RULES.bigBlind;
  s.minRaise = POKER_RULES.bigBlind;
  s.phase = "bet";
  const first = n === 2 ? sbIdx : (bbIdx + 1) % n;
  const idx = (() => {
    const x = s.seats[ids[first]];
    if (!x.allIn) return first;
    return nextActionableIdx(s, first);
  })();
  if (idx < 0 || actionable(s).length === 0) {
    closeRound(s, at, ctx);
    return;
  }
  if (actionable(s).length === 1 && actionable(s)[0].bet >= s.currentBet) {
    closeRound(s, at, ctx);
    return;
  }
  setTurn(s, idx, at, ctx);
}
function returnUncalled(s) {
  const withBets = s.players
    .map((id) => s.seats[id])
    .filter((x) => x.bet > 0)
    .sort((a, b) => b.bet - a.bet);
  if (withBets.length === 0) return;
  const top = withBets[0];
  const second = withBets[1]?.bet ?? 0;
  if (top.bet > second) {
    const back = top.bet - second;
    top.bet -= back;
    top.total -= back;
    top.stack += back;
    if (top.stack > 0) top.allIn = false;
  }
}
function awardUncontested(s, at) {
  const winner = live(s)[0];
  returnUncalled(s);
  const pot = potOf(s);
  winner.stack += pot;
  winner.won = pot;
  endHand(s, at);
}
function endHand(s, at) {
  s.phase = "result";
  s.turn = -1;
  s.turnEndsAt = null;
  s.endsAt = at + POKER_RULES.resultMs;
  for (const x of Object.values(s.seats)) {
    x.bet = 0;
    if (x.gone && !x.bot && x.stack > 0) {
      s.pending.push({ playerId: x.id, delta: x.stack });
      x.stack = 0;
    }
    if (!x.bot && x.stack === 0 && !x.gone) x.sitOut = true;
  }
}
function drain(s) {
  const out = s.pending;
  s.pending = [];
  return out;
}
function showdown(s, at) {
  returnUncalled(s);
  s.shown = true;
  const contenders = live(s);
  const score = (x) => (s.variant === "holdem" ? evaluateBest([...x.cards, ...s.board]) : evaluate5(x.cards));
  const scores = new Map(contenders.map((x) => [x.id, score(x)]));
  for (const x of contenders) x.handName = pokerHandName(scores.get(x.id));
  const everyone = s.players.map((id) => s.seats[id]);
  const levels = [...new Set(contenders.map((x) => x.total))].sort((a, b) => a - b);
  const slices = [];
  let prev = 0;
  levels.forEach((level, i) => {
    const top = i === levels.length - 1;
    const amount = everyone.reduce(
      (acc, x) =>
        acc + (top ? Math.max(0, x.total - prev) : Math.max(0, Math.min(x.total, level) - Math.min(x.total, prev))),
      0,
    );
    slices.push({ amount, eligible: contenders.filter((x) => x.total >= level) });
    prev = level;
  });
  const flopSeen = s.variant === "holdem" ? s.board.length > 0 : s.street >= 1;
  if (flopSeen && slices.length) {
    const rake = Math.min(Math.floor(potOf(s) * POKER_RULES.rakePct), POKER_RULES.rakeCap, slices[0].amount);
    slices[0].amount -= rake;
    s.rake = rake;
    s.rakeTotal += rake;
  }
  const seatOrder = (x) => (s.players.indexOf(x.id) - s.buttonIdx - 1 + s.players.length * 2) % s.players.length;
  for (const slice of slices) {
    if (slice.amount <= 0) continue;
    const best = Math.max(...slice.eligible.map((x) => scores.get(x.id)));
    const winners = slice.eligible.filter((x) => scores.get(x.id) === best).sort((a, b) => seatOrder(a) - seatOrder(b));
    const share = Math.floor(slice.amount / winners.length);
    let rem = slice.amount - share * winners.length;
    for (const w of winners) {
      const got = share + (rem > 0 ? 1 : 0);
      if (rem > 0) rem -= 1;
      w.stack += got;
      w.won += got;
    }
  }
  endHand(s, at);
}
function startDraw(s, at, ctx) {
  s.phase = "draw";
  s.street = 1;
  s.turn = -1;
  s.turnEndsAt = null;
  s.endsAt = at + POKER_RULES.drawMs;
  for (const x of live(s)) {
    x.last = null;
    x.drew = false;
    if (x.bot) {
      applyDraw(s, x, botDiscards(x.cards, ctx));
    }
  }
  if (live(s).every((x) => x.drew)) s.endsAt = at + 1200;
}
function applyDraw(s, x, discard) {
  const idx = [...new Set(discard)]
    .filter((i) => Number.isInteger(i) && i >= 0 && i < x.cards.length)
    .slice(0, POKER_RULES.maxDiscards);
  for (const i of idx) x.cards[i] = drawCard(s);
  x.drew = true;
  x.last = idx.length ? `Drew ${idx.length}` : "Stood pat";
}
function finishDraw(s, at, ctx) {
  for (const x of live(s))
    if (!x.drew) {
      x.drew = true;
      x.last = "Stood pat";
    }
  s.street = 2;
  for (const x of live(s)) {
    x.bet = 0;
    x.acted = false;
  }
  s.currentBet = 0;
  s.minRaise = POKER_RULES.bigBlind;
  s.phase = "bet";
  if (actionable(s).length < 2) {
    showdown(s, at);
    return;
  }
  setTurn(s, nextActionableIdx(s, s.buttonIdx), at, ctx);
}
function closeRound(s, at, ctx) {
  returnUncalled(s);
  for (const x of live(s)) {
    x.bet = 0;
    x.acted = false;
    if (!x.allIn) x.last = null;
  }
  s.currentBet = 0;
  s.minRaise = POKER_RULES.bigBlind;
  if (s.variant === "draw") {
    if (s.street === 0) {
      startDraw(s, at, ctx);
      return;
    }
    showdown(s, at);
    return;
  }
  if (s.street >= 3) {
    showdown(s, at);
    return;
  }
  const canBet = actionable(s).length >= 2;
  const deal = (count) => {
    for (let i = 0; i < count; i += 1) s.board.push(drawCard(s));
  };
  s.street += 1;
  deal(s.street === 1 ? 3 : 1);
  if (!canBet) {
    while (s.street < 3) {
      s.street += 1;
      deal(1);
    }
    showdown(s, at);
    return;
  }
  setTurn(s, nextActionableIdx(s, s.buttonIdx), at, ctx);
}
function roundComplete(s) {
  const act = actionable(s);
  if (act.length === 0) return true;
  if (act.length === 1) return act[0].bet >= s.currentBet;
  return act.every((x) => x.acted && x.bet === s.currentBet);
}
function applyBet(s, x, move, at, ctx) {
  const toCall = Math.min(x.stack, s.currentBet - x.bet);
  const label = (text) => {
    x.last = text;
  };
  if (move.type === "fold") {
    x.folded = true;
    label("Fold");
  } else if (move.type === "check") {
    if (toCall > 0) return fail("You can't check \u2014 call, raise or fold.");
    x.acted = true;
    label("Check");
  } else if (move.type === "call") {
    if (toCall === 0) {
      x.acted = true;
      label("Check");
    } else {
      x.stack -= toCall;
      x.bet += toCall;
      x.total += toCall;
      x.acted = true;
      label(x.stack === 0 ? "All-in" : "Call");
      if (x.stack === 0) x.allIn = true;
    }
  } else {
    const maxTo = x.bet + x.stack;
    let to = move.type === "allin" ? maxTo : Math.floor(move.to);
    if (!Number.isFinite(to)) return fail("Enter a raise amount.");
    to = Math.min(to, maxTo);
    if (to <= s.currentBet) {
      if (to === maxTo && move.type === "allin") {
        const pay = x.stack;
        x.stack = 0;
        x.bet += pay;
        x.total += pay;
        x.allIn = true;
        x.acted = true;
        label("All-in");
      } else return fail("A raise must be bigger than the current bet.");
    } else {
      const size = to - s.currentBet;
      if (size < s.minRaise && to < maxTo)
        return fail(`Minimum raise is to ${(s.currentBet + s.minRaise).toLocaleString("en-US")}.`);
      const pay = to - x.bet;
      x.stack -= pay;
      x.bet = to;
      x.total += pay;
      if (size >= s.minRaise) s.minRaise = size;
      s.currentBet = to;
      for (const o of actionable(s)) if (o.id !== x.id) o.acted = false;
      x.acted = true;
      if (x.stack === 0) {
        x.allIn = true;
        label("All-in");
      } else label(`Raise to ${to}`);
    }
  }
  if (live(s).length === 1) {
    awardUncontested(s, at);
    return ok();
  }
  if (roundComplete(s)) {
    closeRound(s, at, ctx);
    return ok();
  }
  const next = nextActionableIdx(s, s.turn);
  if (next < 0) {
    closeRound(s, at, ctx);
    return ok();
  }
  setTurn(s, next, at, ctx);
  return ok();
}
function foldOut(s, x, at, ctx) {
  if (!x.inHand || x.folded) return;
  const wasTurn = s.phase === "bet" && s.players[s.turn] === x.id;
  if (wasTurn) {
    applyBet(s, x, { type: "fold" }, at, ctx);
    return;
  }
  x.folded = true;
  x.last = "Fold";
  if (s.phase === "result" || s.phase === "idle") return;
  if (live(s).length === 1) {
    awardUncontested(s, at);
    return;
  }
  if (s.phase === "bet" && roundComplete(s)) closeRound(s, at, ctx);
  else if (s.phase === "draw" && live(s).every((y) => y.drew)) s.endsAt = Math.min(s.endsAt, at + 800);
}
function actInner(s, playerId, raw, balance, ctx) {
  const x = s.seats[playerId];
  if (!x || x.gone) return fail("You're not at this table.");
  const a = raw ?? {};
  if (a.type === "rebuy") {
    if (x.inHand && !x.folded && (s.phase === "bet" || s.phase === "draw"))
      return fail("Wait until this hand is over.");
    const amount = Math.floor(Number(a.amount));
    if (!Number.isFinite(amount) || amount <= 0) return fail("Pick a rebuy amount.");
    if (x.stack + amount > POKER_RULES.maxBuyIn)
      return fail(`Your stack can't exceed ${POKER_RULES.maxBuyIn.toLocaleString("en-US")}.`);
    if (x.stack + amount < POKER_RULES.minBuyIn)
      return fail(`You need at least ${POKER_RULES.minBuyIn.toLocaleString("en-US")} chips at the table.`);
    if (amount > balance) return fail("Not enough clicks.");
    x.stack += amount;
    x.sitOut = false;
    x.timeouts = 0;
    if (s.phase === "idle") s.endsAt = Math.min(s.endsAt, ctx.now + POKER_RULES.idleMs);
    return ok([{ playerId, delta: -amount }]);
  }
  if (a.type === "sitin") {
    if (x.stack < POKER_RULES.bigBlind) return fail("Rebuy to sit back in.");
    x.sitOut = false;
    x.timeouts = 0;
    if (s.phase === "idle") s.endsAt = Math.min(s.endsAt, ctx.now + POKER_RULES.idleMs);
    return ok();
  }
  if (a.type === "draw") {
    if (s.phase !== "draw") return fail("It isn't time to draw.");
    if (!x.inHand || x.folded) return fail("You're not in this hand.");
    if (x.drew) return fail("You already drew.");
    const discard = Array.isArray(a.discard) ? a.discard.map(Number) : [];
    if (new Set(discard).size > POKER_RULES.maxDiscards)
      return fail(`You can discard up to ${POKER_RULES.maxDiscards} cards.`);
    applyDraw(s, x, discard);
    x.timeouts = 0;
    if (live(s).every((y) => y.drew)) s.endsAt = Math.min(s.endsAt, ctx.now + 900);
    return ok();
  }
  if (s.phase !== "bet") return fail("Wait for the next hand.");
  if (s.players[s.turn] !== playerId) return fail("It's not your turn.");
  x.timeouts = 0;
  switch (a.type) {
    case "fold":
      return applyBet(s, x, { type: "fold" }, ctx.now, ctx);
    case "check":
      return applyBet(s, x, { type: "check" }, ctx.now, ctx);
    case "call":
      return applyBet(s, x, { type: "call" }, ctx.now, ctx);
    case "allin":
      return applyBet(s, x, { type: "allin" }, ctx.now, ctx);
    case "raise":
      return applyBet(s, x, { type: "raise", to: Number(a.to) }, ctx.now, ctx);
    default:
      return fail("Unknown action.");
  }
}
export function makePokerEngine(variant) {
  return {
    id: variant,
    maxHumans: POKER_RULES.maxHumans,
    minOccupants: POKER_RULES.minOccupants,
    create(ctx) {
      return {
        variant,
        phase: "idle",
        hand: 0,
        street: 0,
        board: [],
        deck: [],
        order: [],
        players: [],
        buttonId: null,
        buttonIdx: 0,
        turn: -1,
        currentBet: 0,
        minRaise: POKER_RULES.bigBlind,
        endsAt: ctx.now + POKER_RULES.idleMs,
        turnEndsAt: null,
        seats: {},
        botSeq: 0,
        shown: false,
        rake: 0,
        rakeTotal: 0,
        botMint: 0,
        botDrain: 0,
        pending: [],
      };
    },
    join(s, who, opts, balance, ctx) {
      const existing = s.seats[who.id];
      if (existing) {
        if (existing.gone) return fail("Your previous seat is finishing a hand \u2014 try again in a moment.");
        return ok();
      }
      if (humansOf(s).length >= POKER_RULES.maxHumans) return fail("This table is full.");
      const buyIn = Math.floor(Number(opts.buyIn));
      if (!Number.isFinite(buyIn) || buyIn < POKER_RULES.minBuyIn || buyIn > POKER_RULES.maxBuyIn) {
        return fail(
          `Buy in for at least ${POKER_RULES.minBuyIn.toLocaleString("en-US")} clicks.`,
        );
      }
      if (buyIn > balance) return fail("Not enough clicks for that buy-in.");
      s.seats[who.id] = blankSeat(who.id, who.name, who.emoji, false, buyIn);
      s.order.push(who.id);
      adjustBots(s, ctx);
      const seated = Object.values(s.seats).filter((x) => !x.gone);
      if (seated.length > POKER_RULES.maxHumans) {
        const bot = botsOf(s).find((b) => !b.inHand) ?? botsOf(s)[0];
        if (bot) {
          if (bot.inHand && s.phase !== "result" && s.phase !== "idle") bot.gone = true;
          else {
            s.botDrain += bot.stack;
            delete s.seats[bot.id];
            s.order = s.order.filter((i) => i !== bot.id);
          }
        }
      }
      if (s.phase === "idle") s.endsAt = Math.min(s.endsAt, ctx.now + POKER_RULES.idleMs);
      return ok([{ playerId: who.id, delta: -buyIn }]);
    },
    leave(s, playerId, ctx) {
      const x = s.seats[playerId];
      if (!x || x.bot) return [];
      const cash = x.stack;
      const ledger = cash > 0 ? [{ playerId, delta: cash }] : [];
      x.stack = 0;
      if (x.inHand && s.phase !== "result" && s.phase !== "idle") {
        x.gone = true;
        x.sitOut = true;
        foldOut(s, x, ctx.now, ctx);
      } else {
        delete s.seats[playerId];
        s.order = s.order.filter((id) => id !== playerId);
        s.players = s.players.filter((id) => id !== playerId);
      }
      adjustBots(s, ctx);
      return [...ledger, ...drain(s)];
    },
    act(s, playerId, raw, balance, ctx) {
      const res = actInner(s, playerId, raw, balance, ctx);
      if (!res.ok) return res;
      return ok([...res.ledger, ...drain(s)]);
    },
    tick(s, ctx) {
      for (let i = 0; i < 80; i += 1) {
        if (s.phase === "bet") {
          if (s.turnEndsAt === null || s.turnEndsAt > ctx.now) break;
          const t = baseTime(s.turnEndsAt, ctx.now);
          const x = s.seats[s.players[s.turn]];
          if (x.bot) {
            let move = botDecide(s, x, ctx);
            if (move.type === "raise" && move.to <= s.currentBet)
              move = { type: s.currentBet > x.bet ? "call" : "check" };
            const res = applyBet(s, x, move, t, ctx);
            if (!res.ok) applyBet(s, x, s.currentBet > x.bet ? { type: "fold" } : { type: "check" }, t, ctx);
          } else {
            x.timeouts += 1;
            if (x.timeouts >= 2) x.sitOut = true;
            applyBet(s, x, s.currentBet > x.bet ? { type: "fold" } : { type: "check" }, t, ctx);
          }
        } else if (s.phase === "draw") {
          if (s.endsAt > ctx.now) break;
          const t = baseTime(s.endsAt, ctx.now);
          for (const x of live(s))
            if (!x.drew && !x.bot) {
              x.timeouts += 1;
              if (x.timeouts >= 2) x.sitOut = true;
            }
          finishDraw(s, t, ctx);
        } else if (s.phase === "result") {
          if (s.endsAt > ctx.now) break;
          startHand(s, baseTime(s.endsAt, ctx.now), ctx);
        } else {
          if (s.endsAt > ctx.now) break;
          if (eligible(s).length >= 2) startHand(s, ctx.now, ctx);
          else {
            s.endsAt = ctx.now + POKER_RULES.idleMs;
            break;
          }
        }
      }
      return drain(s);
    },
    view(s, viewerId) {
      const me = viewerId ? s.seats[viewerId] : void 0;
      const turnId = s.phase === "bet" && s.turn >= 0 ? s.players[s.turn] : null;
      const seats = s.order
        .map((id) => s.seats[id])
        .filter((x) => Boolean(x) && (!x.gone || x.inHand))
        .map((x) => {
          const mine = x.id === viewerId;
          const reveal = s.shown && x.inHand && !x.folded;
          const showCards = mine || reveal;
          return {
            id: x.id,
            name: x.name,
            emoji: x.emoji,
            bot: x.bot,
            you: mine,
            stack: x.stack,
            bet: x.bet,
            inHand: x.inHand,
            folded: x.folded,
            allIn: x.allIn,
            sitOut: x.sitOut,
            isButton: s.buttonId === x.id,
            isTurn: turnId === x.id,
            lastAction: x.last,
            cards: x.inHand && !x.folded ? (showCards ? x.cards : x.cards.map(() => HIDDEN_CARD)) : [],
            won: x.won,
            handName: reveal || (mine && s.shown) ? x.handName : null,
          };
        });
      const canAct = Boolean(me && turnId === me.id);
      const toCall = me ? Math.min(me.stack, Math.max(0, s.currentBet - me.bet)) : 0;
      const maxTo = me ? me.bet + me.stack : 0;
      const inRound = s.phase === "bet" || s.phase === "draw";
      return {
        game: variant,
        phase: s.phase,
        street: s.street,
        streetName: STREETS[variant][s.street] ?? "",
        hand: s.hand,
        board: s.board,
        pot: potOf(s),
        currentBet: s.currentBet,
        minRaise: s.minRaise,
        endsAt: s.phase === "bet" ? s.turnEndsAt : s.endsAt,
        seats,
        you: {
          seated: Boolean(me && !me.gone),
          stack: me?.stack ?? 0,
          canAct,
          toCall,
          canCheck: canAct && toCall === 0,
          canRaise: canAct && me !== void 0 && me.stack > toCall,
          minRaiseTo: me ? Math.min(maxTo, s.currentBet + s.minRaise) : 0,
          maxRaiseTo: maxTo,
          mustDraw: Boolean(me && s.phase === "draw" && me.inHand && !me.folded && !me.drew),
          maxDiscards: variant === "draw" ? POKER_RULES.maxDiscards : 0,
          sitOut: Boolean(me?.sitOut),
          busted: Boolean(me && me.stack === 0 && !(inRound && me.inHand && !me.folded)),
        },
        rake: s.rake,
        blinds: { small: POKER_RULES.smallBlind, big: POKER_RULES.bigBlind },
        buyIn: { min: POKER_RULES.minBuyIn, max: POKER_RULES.maxBuyIn },
        humans: humansOf(s).length,
        bots: botsOf(s).length,
      };
    },
    humanIds: (s) => humansOf(s).map((x) => x.id),
    botCount: (s) => botsOf(s).length,
    nextAt: (s) => (s.phase === "bet" ? s.turnEndsAt : s.endsAt),
  };
}
export const holdemEngine = makePokerEngine("holdem");
export const drawEngine = makePokerEngine("draw");
