// Bot trash talk. Runs inside the room transaction after every tick/action: it looks at the
// table's spectator view, notices when a round starts or ends, and has a bot at the table
// say something to a human. Lines are stored in `state.talk.chat`; each carries an `at` time
// slightly in the future so bots seem to "type" and the client only shows what's due.
type CasinoGameId = "blackjack" | "roulette" | "lcr" | "holdem" | "draw" | "threecard";

type Rng = { int: (maxExclusive: number) => number };
type Person = { name: string; emoji: string };
type Chat = { id: number; at: number; name: string; emoji: string; text: string; to?: string };
type Talk = { key: string; phase: string; seq: number; chat: Chat[] };
type Outcome = "won" | "lost" | null;
type Snapshot = { round: string; phase: string; bots: Person[]; humans: (Person & { outcome: Outcome })[] };

const MAX_CHAT = 12;

const LINES = {
  lost: [
    "Ouch, {name}. That one's gonna sting.",
    "Thanks for the clicks, {name}!",
    "Better luck next time, {name}. Or don't. I like your clicks.",
    "Is that all you've got, {name}?",
    "Don't quit your day job, {name}.",
    "I'd say it was close, {name}, but it wasn't.",
    "My grandma plays better than that, {name}. And she's a toaster.",
    "Sit down, {name}, you're done.",
    "Careful, {name}, you're leaking clicks.",
    "{name}, even the dealer feels bad for you.",
    "Another one bites the dust.",
    "Was that your plan, {name}? Bold. Wrong, but bold.",
  ],
  won: [
    "Lucky streak, {name}. Enjoy it while it lasts.",
    "Beginner's luck, {name}.",
    "Ugh, fine. Take your clicks, {name}. I'll win them back.",
    "That was a fluke and we both know it, {name}.",
    "I'm calling a recount, {name}.",
    "Don't get cocky, {name}.",
    "Even a broken clock, {name}.",
    "Enjoy it, {name}. I'm just getting warmed up.",
  ],
  opener: [
    "Place your bets, {name}... if you dare.",
    "Back for more, {name}? Brave.",
    "I smell fresh clicks. Hi, {name}.",
    "Hope you brought extra clicks, {name}.",
    "Feeling lucky, {name}? You shouldn't.",
    "{name} sits down. Everyone check your wallets.",
    "Let's dance, {name}.",
    "Nice to see you, {name}. Your clicks are about to be mine.",
  ],
} as const;

const GAME_LINES: Record<CasinoGameId, { lost: string[]; won: string[]; opener: string[] }> = {
  blackjack: {
    lost: ["Hit on 20, {name}? Kidding. You still lost though.", "Twenty-one is a number, {name}. You should try reaching it."],
    won: ["The dealer let you have that one, {name}."],
    opener: ["Cards are hot tonight, {name}. For me."],
  },
  roulette: {
    lost: ["The wheel loves me, not you, {name}.", "Red, black, wrong. Classic {name}."],
    won: ["The ball got confused, {name}. It happens."],
    opener: ["Spin it, {name}. Zero's feeling hungry."],
  },
  lcr: {
    lost: ["Pass me those chips, {name}.", "Left, center, right... and straight into my pocket, {name}."],
    won: ["The dice are broken, {name}. Obviously."],
    opener: ["Roll 'em, {name}. I'll take what falls my way."],
  },
  holdem: {
    lost: ["Nice bluff, {name}. Oh, that was your real hand?", "You call that a poker face, {name}?"],
    won: ["You hit a miracle river, {name}. Don't let it go to your head."],
    opener: ["Deal the cards. {name}, I can see your tells from here."],
  },
  draw: {
    lost: ["Drew three and still lost, {name}. Impressive.", "You call that a poker face, {name}?"],
    won: ["You drew a miracle, {name}. Don't let it go to your head."],
    opener: ["Swap whatever you like, {name}. It won't help."],
  },
  threecard: {
    lost: ["Folding already, {name}? Smart. Still lost though.", "Three cards and none of them good, {name}."],
    won: ["Queen high wins sometimes, {name}. Don't let it go to your head."],
    opener: ["Ante up, {name}. The dealer's smiling."],
  },
};

function pick<T>(items: readonly T[], rng: Rng): T {
  return items[rng.int(items.length)];
}

function line(game: CasinoGameId, kind: "lost" | "won" | "opener", name: string, rng: Rng): string {
  const pool = [...LINES[kind], ...(GAME_LINES[game]?.[kind] ?? [])];
  return pick(pool, rng).replaceAll("{name}", name);
}

/** What happened at the table, in a game-independent shape. */
function snapshot(game: CasinoGameId, v: any): Snapshot | null {
  if (!v) return null;
  const phase = String(v.phase ?? "");
  const round = String(v.round ?? v.hand ?? "0");
  const bots: Person[] = [];
  const humans: (Person & { outcome: Outcome })[] = [];
  const add = (p: any, outcome: Outcome) => {
    if (!p || !p.name) return;
    if (p.bot) bots.push({ name: p.name, emoji: p.emoji });
    else humans.push({ name: p.name, emoji: p.emoji, outcome });
  };
  switch (game) {
    case "blackjack":
      for (const s of v.others ?? []) {
        const outs = (s.hands ?? []).map((h: any) => h.outcome);
        add(s, outs.some((o: string) => o === "win" || o === "blackjack") ? "won" : outs.some((o: string) => o === "lose" || o === "bust") ? "lost" : null);
      }
      break;
    case "threecard":
      for (const s of v.others ?? []) add(s, typeof s.net === "number" ? (s.net > 0 ? "won" : s.net < 0 ? "lost" : null) : null);
      break;
    case "roulette": {
      for (const s of v.tableBets ?? []) if (s.bot) add(s, null);
      const seen = new Set<string>();
      for (const s of v.summary ?? []) {
        if (s.bot || seen.has(s.name)) continue;
        seen.add(s.name);
        add(s, s.payout > s.staked ? "won" : s.staked > 0 && s.payout < s.staked ? "lost" : null);
      }
      for (const s of v.tableBets ?? []) if (!s.bot && !seen.has(s.name)) add(s, null);
      break;
    }
    case "lcr":
      for (const p of v.players ?? []) {
        const winnerHuman = v.winner && !v.winner.bot;
        add(p, v.winner ? (v.winner.name === p.name ? "won" : p.bot ? null : winnerHuman ? "lost" : "lost") : null);
      }
      break;
    default:
      for (const s of v.seats ?? []) add(s, s.won > 0 ? "won" : s.inHand || s.folded ? "lost" : null);
  }
  return { round, phase, bots, humans };
}

/** Call after the engine has run; mutates `state.talk`. Never throws. */
export function applyBanter(state: any, game: CasinoGameId, engine: any, now: number, rng: Rng): void {
  try {
    const snap = snapshot(game, engine.view(state, null, { now }));
    if (!snap) return;
    const talk: Talk = state.talk ?? { key: "", phase: "", seq: 0, chat: [] };
    const newRound = snap.round !== talk.key;
    const enteredResult = snap.phase === "result" && (talk.phase !== "result" || newRound);
    const prevKey = talk.key;
    talk.key = snap.round;
    talk.phase = snap.phase;
    state.talk = talk;
    if (snap.bots.length === 0 || snap.humans.length === 0) return;
    // the very first look at a table (prevKey empty) is a greeting, not a result
    const say = (kind: "lost" | "won" | "opener", target: { name: string }, delayMs: number) => {
      const bot = pick(snap.bots, rng);
      talk.seq += 1;
      talk.chat.push({ id: talk.seq, at: now + delayMs, name: bot.name, emoji: bot.emoji, text: line(game, kind, target.name, rng), to: target.name });
      if (talk.chat.length > MAX_CHAT) talk.chat.splice(0, talk.chat.length - MAX_CHAT);
    };
    if (enteredResult) {
      const lost = snap.humans.filter((h) => h.outcome === "lost");
      const won = snap.humans.filter((h) => h.outcome === "won");
      if (lost.length && rng.int(100) < 75) say("lost", pick(lost, rng), 700 + rng.int(1200));
      if (won.length && rng.int(100) < 60) say("won", pick(won, rng), 1500 + rng.int(1500));
    } else if (newRound && snap.phase !== "result" && (prevKey === "" || rng.int(100) < 45)) {
      say("opener", pick(snap.humans, rng), 500 + rng.int(1500));
    }
  } catch (error) {
    console.error("casino banter failed", error);
  }
}

/** The lines due by `now`, newest last. */
export function dueChat(state: any, now: number): Chat[] {
  const chat: Chat[] = state?.talk?.chat ?? [];
  return chat.filter((c) => c.at <= now).slice(-8);
}
