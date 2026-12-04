/** Shapes the casino API sends to the browser (the engines' `view()` outputs). Type-only. */
export type CasinoGameId = "blackjack" | "roulette" | "lcr" | "holdem" | "draw" | "threecard";

export type LobbyGame = {
  id: CasinoGameId;
  name: string;
  emoji: string;
  blurb: string;
  capacity: number;
  rooms: { id: string; number: number; humans: number; bots: number }[];
  minBuyIn?: number;
  maxBuyIn?: number;
};
export type LobbyPayload = { games: LobbyGame[]; you: { roomId: string; game: CasinoGameId; number: number } | null };

export type Person = { id: string; name: string; emoji: string; bot: boolean; you: boolean };

export type BjHandView = {
  cards: number[]; bet: number; value: number; soft: boolean; done: boolean;
  outcome: "win" | "lose" | "push" | "blackjack" | "bust" | null; payout: number | null;
  canHit: boolean; canDouble: boolean; canSplit: boolean;
};
export type BjSeatView = Person & { bet: number; hands: BjHandView[] };
export type BlackjackView = {
  game: "blackjack"; phase: "betting" | "playing" | "dealer" | "result"; round: number; endsAt: number;
  dealer: number[]; dealerValue: number | null; others: BjSeatView[]; you: BjSeatView | null;
  humans: number; bots: number; limits: { minBet: number; maxBet: number };
};

export type TcSeatView = Person & {
  ante: number; pairPlus: number; playBet: number; cards: number[]; decision: "play" | "fold" | null;
  handName: string | null; net: number | null; payout: number | null;
};
export type ThreeCardView = {
  game: "threecard"; phase: "betting" | "deciding" | "result"; round: number; endsAt: number;
  dealer: number[]; dealerHand: string | null; dealerQualifies: boolean | null;
  others: TcSeatView[]; you: TcSeatView | null; humans: number; bots: number;
  limits: { minBet: number; maxAnte: number; maxPairPlus: number };
};

export type LcrView = {
  game: "lcr"; phase: "lobby" | "playing" | "result"; round: number; endsAt: number | null; turnEndsAt: number | null;
  ante: number; pot: number; center: number;
  players: (Person & { chips: number })[]; lobbyPlayers: Person[]; turnId: string | null;
  lastRoll: { id: string; name: string; faces: string[] } | null;
  winner: (Person & { payout: number }) | null;
  you: { anted: boolean; inGame: boolean; chips: number; canRoll: boolean; canAnte: boolean };
  humans: number; bots: number;
};

export type RouletteView = {
  game: "roulette"; phase: "betting" | "spinning" | "result"; round: number; endsAt: number;
  result: number | null; history: number[]; yourBets: Record<string, number>; yourStake: number; canRebet: boolean;
  tableBets: { name: string; emoji: string; bot: boolean; staked: number; you: boolean }[];
  humans: number; bots: number;
  summary: { name: string; emoji: string; bot: boolean; staked: number; payout: number; you: boolean }[] | null;
  yourPayout: number | null; limits: { minBet: number; maxStake: number };
};

export type PokerSeatView = Person & {
  stack: number; bet: number; inHand: boolean; folded: boolean; allIn: boolean; sitOut: boolean;
  isButton: boolean; isTurn: boolean; lastAction: string | null; cards: number[]; won: number | null; handName: string | null;
};
export type PokerView = {
  game: "holdem" | "draw"; phase: string; street: number; streetName: string; hand: number; board: number[];
  pot: number; currentBet: number; minRaise: number; endsAt: number; seats: PokerSeatView[];
  you: {
    seated: boolean; stack: number; canAct: boolean; toCall: number; canCheck: boolean; canRaise: boolean;
    minRaiseTo: number; maxRaiseTo: number; mustDraw: boolean; maxDiscards: number; sitOut: boolean; busted: boolean;
  };
  rake: number; blinds: { small: number; big: number }; buyIn: { min: number; max: number };
  humans: number; bots: number;
};

export type AnyCasinoView = BlackjackView | ThreeCardView | LcrView | RouletteView | PokerView;
export type RoomEnvelope = {
  roomId: string; game: CasinoGameId; number: number; serverNow: number; balance: number; view: AnyCasinoView;
  /** Bot table talk that is due, oldest first. */
  chat: { id: number; at: number; name: string; emoji: string; text: string; to?: string }[];
};
export type CasinoAction = Record<string, unknown> & { type: string };
