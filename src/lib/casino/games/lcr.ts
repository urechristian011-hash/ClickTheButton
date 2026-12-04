// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.
import { baseTime, fail, ok } from "../engine";
import { newBotIdentity } from "../bots";

export const LCR_RULES = {
  maxHumans: 12,
  minOccupants: 5,
  ante: 50,
  startChips: 3,
  lobbyMs: 18e3,
  botTurnMs: 1600,
  humanTurnMs: 12e3,
  goneTurnMs: 700,
  afterRollMs: 1400,
  resultMs: 9e3,
};
const humansOf = (s) => Object.values(s.members).filter((m) => !m.bot && !m.gone);
const botsOf = (s) => Object.values(s.members).filter((m) => m.bot);
const holders = (s) => s.order.filter((id) => (s.chips[id] ?? 0) > 0);
function turnDelay(s, id) {
  const m = s.members[id];
  return m.bot ? LCR_RULES.botTurnMs : m.gone ? LCR_RULES.goneTurnMs : LCR_RULES.humanTurnMs;
}
function roll(s, id, ctx) {
  const n = s.order.length;
  const at = s.order.indexOf(id);
  const dice = Math.min(3, s.chips[id]);
  const faces = [];
  for (let i = 0; i < dice; i += 1) {
    const r = ctx.rng.int(6);
    const face = r === 0 ? "L" : r === 1 ? "C" : r === 2 ? "R" : "\u2022";
    faces.push(face);
    if (face === "\u2022") continue;
    s.chips[id] -= 1;
    if (face === "C") s.center += 1;
    else {
      const to = s.order[(at + (face === "L" ? n - 1 : 1)) % n];
      s.chips[to] += 1;
    }
  }
  s.lastRoll = { id, faces };
}
function startLobby(s, at) {
  s.round += 1;
  s.phase = "lobby";
  s.endsAt = at + LCR_RULES.lobbyMs;
  s.turnEndsAt = null;
  s.lobby = [];
  s.order = [];
  s.chips = {};
  s.center = 0;
  s.pot = 0;
  s.lastRoll = null;
  s.winnerId = null;
  for (const m of Object.values(s.members)) if (m.bot || m.gone) delete s.members[m.id];
}
function startGame(s, at, ctx) {
  const humans = s.lobby.filter((id) => s.members[id] && !s.members[id].gone);
  if (humans.length === 0) return false;
  const bots = [];
  const botCount = Math.max(0, LCR_RULES.minOccupants - humans.length);
  for (let i = 0; i < botCount; i += 1) {
    const identity = newBotIdentity(
      Object.values(s.members).map((m) => m.name),
      (s.botSeq += 1),
      ctx.rng,
    );
    s.members[identity.id] = { ...identity, bot: true, gone: false };
    bots.push(identity.id);
  }
  const order = [...humans, ...bots];
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = ctx.rng.int(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  s.order = order;
  s.chips = Object.fromEntries(order.map((id) => [id, LCR_RULES.startChips]));
  s.center = 0;
  s.pot = order.length * LCR_RULES.ante;
  s.turn = ctx.rng.int(order.length);
  s.lastRoll = null;
  s.winnerId = null;
  s.phase = "playing";
  s.turnEndsAt = at + turnDelay(s, order[s.turn]);
  s.endsAt = s.turnEndsAt;
  return true;
}
function advance(s, at) {
  const live = holders(s);
  if (live.length <= 1) {
    const winner = live[0] ?? s.order[0];
    s.winnerId = winner;
    s.phase = "result";
    s.turnEndsAt = null;
    s.endsAt = at + LCR_RULES.resultMs;
    return s.members[winner] && !s.members[winner].bot ? [{ playerId: winner, delta: s.pot }] : [];
  }
  const n = s.order.length;
  let next = s.turn;
  for (let i = 1; i <= n; i += 1) {
    next = (s.turn + i) % n;
    if ((s.chips[s.order[next]] ?? 0) > 0) break;
  }
  s.turn = next;
  s.turnEndsAt = at + turnDelay(s, s.order[next]);
  s.endsAt = s.turnEndsAt;
  return [];
}
export const lcrEngine = {
  id: "lcr",
  maxHumans: LCR_RULES.maxHumans,
  minOccupants: LCR_RULES.minOccupants,
  create(ctx) {
    return {
      phase: "lobby",
      round: 1,
      endsAt: ctx.now + LCR_RULES.lobbyMs,
      turnEndsAt: null,
      members: {},
      lobby: [],
      order: [],
      chips: {},
      center: 0,
      pot: 0,
      turn: 0,
      lastRoll: null,
      winnerId: null,
      botSeq: 0,
    };
  },
  join(s, who) {
    const existing = s.members[who.id];
    if (existing) {
      existing.gone = false;
      return ok();
    }
    if (humansOf(s).length >= LCR_RULES.maxHumans) return fail("This room is full.");
    s.members[who.id] = { id: who.id, name: who.name, emoji: who.emoji, bot: false, gone: false };
    return ok();
  },
  leave(s, playerId, ctx) {
    const m = s.members[playerId];
    if (!m || m.bot) return [];
    const ledger = [];
    if (s.phase === "lobby") {
      if (s.lobby.includes(playerId)) {
        s.lobby = s.lobby.filter((id) => id !== playerId);
        ledger.push({ playerId, delta: LCR_RULES.ante });
      }
      delete s.members[playerId];
    } else if (s.phase === "playing" && s.order.includes(playerId)) {
      m.gone = true;
      if (s.order[s.turn] === playerId && s.turnEndsAt !== null) {
        s.turnEndsAt = Math.min(s.turnEndsAt, ctx.now + LCR_RULES.goneTurnMs);
        s.endsAt = s.turnEndsAt;
      }
    } else if (s.phase === "result" && s.winnerId === playerId) {
      m.gone = true;
    } else delete s.members[playerId];
    return ledger;
  },
  act(s, playerId, raw, balance, ctx) {
    const m = s.members[playerId];
    if (!m || m.gone) return fail("You're not in this room.");
    const a = raw ?? {};
    if (a.type === "ante") {
      if (s.phase !== "lobby") return fail("A game is in progress \u2014 you can ante in for the next one.");
      if (s.lobby.includes(playerId)) return fail("You're already in.");
      if (balance < LCR_RULES.ante) return fail(`The ante is ${LCR_RULES.ante} clicks.`);
      s.lobby.push(playerId);
      return ok([{ playerId, delta: -LCR_RULES.ante }]);
    }
    if (a.type === "roll") {
      if (s.phase !== "playing") return fail("Not your turn.");
      if (s.order[s.turn] !== playerId) return fail("Not your turn.");
      roll(s, playerId, ctx);
      return ok(advance(s, ctx.now + LCR_RULES.afterRollMs - 0));
    }
    return fail("Unknown action.");
  },
  tick(s, ctx) {
    const ledger = [];
    for (let i = 0; i < 40; i += 1) {
      if (s.phase === "playing") {
        if (s.turnEndsAt === null || s.turnEndsAt > ctx.now) break;
        const t = baseTime(s.turnEndsAt, ctx.now);
        roll(s, s.order[s.turn], ctx);
        ledger.push(...advance(s, t));
      } else if (s.endsAt <= ctx.now) {
        const t = baseTime(s.endsAt, ctx.now);
        if (s.phase === "lobby") {
          if (!startGame(s, t, ctx)) s.endsAt = t + LCR_RULES.lobbyMs;
        } else {
          startLobby(s, t);
        }
      } else break;
    }
    return ledger;
  },
  view(s, viewerId) {
    const playing = s.phase !== "lobby";
    const me = viewerId ? s.members[viewerId] : void 0;
    const inGame = Boolean(viewerId && playing && s.order.includes(viewerId));
    const chips = viewerId ? (s.chips[viewerId] ?? 0) : 0;
    const player = (id) => ({
      id,
      name: s.members[id]?.name ?? "?",
      emoji: s.members[id]?.emoji ?? "\u{1F3B2}",
      bot: Boolean(s.members[id]?.bot),
      you: id === viewerId,
    });
    const lr = s.lastRoll;
    const winner = s.winnerId && s.members[s.winnerId] ? { ...player(s.winnerId), payout: s.pot } : null;
    const turnId = s.phase === "playing" ? s.order[s.turn] : null;
    return {
      game: "lcr",
      phase: s.phase,
      round: s.round,
      endsAt: s.phase === "playing" ? null : s.endsAt,
      turnEndsAt: s.phase === "playing" ? s.turnEndsAt : null,
      ante: LCR_RULES.ante,
      pot: s.pot,
      center: s.center,
      players: playing ? s.order.map((id) => ({ ...player(id), chips: s.chips[id] ?? 0 })) : [],
      lobbyPlayers: s.lobby.filter((id) => s.members[id]).map(player),
      turnId,
      lastRoll: lr && s.members[lr.id] ? { id: lr.id, name: s.members[lr.id].name, faces: lr.faces } : null,
      winner: s.phase === "result" ? winner : null,
      you: {
        anted: Boolean(viewerId && s.lobby.includes(viewerId)),
        inGame,
        chips,
        canRoll: Boolean(viewerId && turnId === viewerId),
        canAnte: Boolean(me && s.phase === "lobby" && !s.lobby.includes(viewerId)),
      },
      humans: humansOf(s).length,
      bots: botsOf(s).length,
    };
  },
  humanIds: (s) => humansOf(s).map((m) => m.id),
  botCount: (s) => botsOf(s).length,
  nextAt: (s) => (s.phase === "playing" ? s.turnEndsAt : s.endsAt),
};
