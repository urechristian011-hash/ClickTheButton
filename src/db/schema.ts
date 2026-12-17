import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * One row per clicker. `secret` is a random token handed to the browser so a
 * client can only increment its own score.
 */
export const players = pgTable(
  "players",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    // lowercased name, used to keep account names unique
    nameKey: text("name_key").notNull().unique(),
    // scrypt hash stored as "salt:hash" (hex)
    passwordHash: text("password_hash").notNull(),
    // random session token handed to the browser after login, used to sign clicks
    secret: text("secret").notNull(),
    // 🕶️ / 😎 marks an admin. Never selectable from the sign-up UI — only
    // ever set by an operator editing the database directly.
    emoji: text("emoji").notNull().default("🔥"),
    clicks: bigint("clicks", { mode: "number" }).notNull().default(0),
    // client-reported rolling clicks/sec, kept only if it's a new high
    highestCps: doublePrecision("highest_cps").notNull().default(0),
    // accumulated seconds spent actively clicking, used to derive avg cps
    activeSeconds: doublePrecision("active_seconds").notNull().default(0),
    clickFrac: doublePrecision("click_frac").notNull().default(0),
    // lifetime net winnings from the casino (can be negative); feeds the Wall of Fame
    casinoNet: bigint("casino_net", { mode: "number" }).notNull().default(0),
    boostUntil: timestamp("boost_until", { withTimezone: true }),
    boostPendingAt: timestamp("boost_pending_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("players_clicks_idx").on(table.clicks.desc())],
);

export type Player = typeof players.$inferSelect;

/**
 * In-app messages an admin sends to a specific player. `readAt` is null
 * until the recipient's client acknowledges it; the inbox endpoint only
 * ever returns unread rows.
 */
export const adminMessages = pgTable(
  "admin_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recipientId: uuid("recipient_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    fromName: text("from_name").notNull().default("Admin"),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (table) => [index("admin_messages_recipient_idx").on(table.recipientId, table.readAt)],
);

export type AdminMessage = typeof adminMessages.$inferSelect;

/** Messages from play testers to the admins (see src/lib/support). */
export const adminInbox = pgTable(
  "admin_inbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    senderId: uuid("sender_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    handledAt: timestamp("handled_at", { withTimezone: true }),
  },
  (table) => [index("admin_inbox_open_idx").on(table.handledAt, table.createdAt)],
);

/**
 * A club players can join. `ownerId` always points at a current member
 * (ownership transfers or the club is deleted when the owner leaves — see
 * /api/clubs/leave). Public clubs can be joined directly; private clubs
 * require an invite (club_invites below).
 */
export const clubs = pgTable(
  "clubs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    nameKey: text("name_key").notNull().unique(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    isPublic: boolean("is_public").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

export type Club = typeof clubs.$inferSelect;

/**
 * Membership is one-row-per-player: `playerId` is unique, so a player can
 * belong to at most one club at a time. That keeps "combined clicks" a
 * simple, always-accurate sum with no risk of double-counting a member
 * across two clubs.
 */
export const clubMembers = pgTable(
  "club_members",
  {
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    playerId: uuid("player_id")
      .notNull()
      .unique()
      .references(() => players.id, { onDelete: "cascade" }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("club_members_club_idx").on(table.clubId)],
);

export type ClubMemberRow = typeof clubMembers.$inferSelect;

/** A pending invite to a private (or public) club, resolved by accept/decline. */
export const clubInvites = pgTable(
  "club_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    invitedBy: text("invited_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("club_invites_player_idx").on(table.playerId),
    index("club_invites_club_idx").on(table.clubId),
  ],
);

export type ClubInviteRow = typeof clubInvites.$inferSelect;

/** A poll an admin broadcasts to every player (not just one recipient). */
export const polls = pgTable("polls", {
  id: uuid("id").primaryKey().defaultRandom(),
  question: text("question").notNull(),
  options: text("options").array().notNull(),
  createdBy: text("created_by").notNull().default("Admin"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Poll = typeof polls.$inferSelect;

/** One vote per player per poll — voting again just changes your pick. */
export const pollVotes = pgTable(
  "poll_votes",
  {
    pollId: uuid("poll_id")
      .notNull()
      .references(() => polls.id, { onDelete: "cascade" }),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    optionIndex: integer("option_index").notNull(),
    votedAt: timestamp("voted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.pollId, table.playerId] }),
    index("poll_votes_poll_idx").on(table.pollId),
  ],
);

export type PollVote = typeof pollVotes.$inferSelect;


/**
 * Credited clicks bucketed per minute (all players combined). Powers the
 * "worldwide clicks per second, last 24h" graph. Rows older than ~48h are
 * pruned opportunistically by the clicks endpoint.
 */
export const clickBuckets = pgTable("click_buckets", {
  bucket: timestamp("bucket", { withTimezone: true }).primaryKey(),
  clicks: bigint("clicks", { mode: "number" }).notNull().default(0),
});

export const wallState = pgTable("wall_state", {
  id: integer("id").primaryKey(),
  lastBuyMs: bigint("last_buy_ms", { mode: "number" }).notNull(),
  /** Price at the last purchase, before any quiet-time drop (null: use the list price). */
  price: bigint("price", { mode: "number" }),
});

export const pixelWall = pgTable(
  "pixel_wall",
  {
    x: smallint("x").notNull(),
    y: smallint("y").notNull(),
    ownerId: uuid("owner_id").references(() => players.id, { onDelete: "set null" }),
    color: smallint("color").notNull().default(0),
    price: integer("price").notNull().default(5),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.x, table.y] })],
);

/** A shared casino table: its whole game state lives in `state`, ticked lazily under a row lock. */
export const casinoRooms = pgTable(
  "casino_rooms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    game: text("game").notNull(),
    number: integer("number").notNull(),
    state: jsonb("state").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("casino_rooms_game_number_unique").on(table.game, table.number)],
);

/** Who is sitting where. `lastSeen` is the presence heartbeat; stale seats are cashed out. */
export const casinoSeats = pgTable(
  "casino_seats",
  {
    playerId: uuid("player_id")
      .primaryKey()
      .references(() => players.id, { onDelete: "cascade" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => casinoRooms.id, { onDelete: "cascade" }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("casino_seats_room_idx").on(table.roomId)],
);

/** Per-player budget for clicks earned by playing the embedded games (see src/lib/games/rules.ts). */
export const gameRewards = pgTable("game_rewards", {
  playerId: uuid("player_id")
    .primaryKey()
    .references(() => players.id, { onDelete: "cascade" }),
  windowStart: bigint("window_start", { mode: "number" }).notNull().default(0),
  earned: integer("earned").notNull().default(0),
  last: jsonb("last").notNull().default({}),
});

/** A player's request to join the play test. Approved players (and admins) can open the Games tab. */
export const playtestApplications = pgTable(
  "playtest_applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    playerId: uuid("player_id")
      .notNull()
      .unique()
      .references(() => players.id, { onDelete: "cascade" }),
    answers: jsonb("answers").notNull().default({}),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedBy: text("decided_by"),
  },
  (table) => [index("playtest_status_idx").on(table.status)],
);

/** The public pot: every click lost to the casino (and every ticket sold) lands here until the weekly draw. */
export const lotteryPot = pgTable("lottery_pot", {
  id: integer("id").primaryKey(),
  balance: bigint("balance", { mode: "number" }).notNull().default(0),
});

export const lotteryTickets = pgTable("lottery_tickets", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  playerId: uuid("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
  drawAt: timestamp("draw_at", { withTimezone: true }).notNull(),
  qty: integer("qty").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const lotteryDraws = pgTable("lottery_draws", {
  drawAt: timestamp("draw_at", { withTimezone: true }).primaryKey(),
  winnerId: uuid("winner_id").references(() => players.id, { onDelete: "set null" }),
  winnerName: text("winner_name").notNull(),
  winnerEmoji: text("winner_emoji").notNull().default(""),
  prize: bigint("prize", { mode: "number" }).notNull(),
  tickets: integer("tickets").notNull(),
  entrants: integer("entrants").notNull(),
  drawnAt: timestamp("drawn_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Gifts of clicks between players. */
export const clickTransfers = pgTable("click_transfers", {
  id: uuid("id").primaryKey().defaultRandom(),
  fromId: uuid("from_id").references(() => players.id, { onDelete: "set null" }),
  toId: uuid("to_id").references(() => players.id, { onDelete: "set null" }),
  amount: bigint("amount", { mode: "number" }).notNull(),
  note: text("note").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Live presence for the online games (see src/lib/room). Unlogged in the real database: it's throwaway data. */
export const roomPeers = pgTable(
  "room_peers",
  {
    room: text("room").notNull(),
    peer: text("peer").notNull(),
    presence: jsonb("presence").notNull().default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.room, t.peer] })],
);

/** Wall of Fame: each player's best single Fret Rush run. */
export const fameFret = pgTable("fame_fret", {
  playerId: uuid("player_id").primaryKey().references(() => players.id, { onDelete: "cascade" }),
  score: integer("score").notNull(),
  song: text("song").notNull(),
  diff: text("diff").notNull(),
  stars: integer("stars").notNull().default(1),
  achievedAt: timestamp("achieved_at", { withTimezone: true }).notNull().defaultNow(),
  lastSubmitAt: timestamp("last_submit_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Players an admin has removed from the Wall of Fame. */
export const fameBanned = pgTable("fame_banned", {
  playerId: uuid("player_id").primaryKey().references(() => players.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Cached top-three boosts (+3 / +2 / +1 clicks per click), rebuilt by the fame service. */
export const fameBoost = pgTable("fame_boost", {
  playerId: uuid("player_id").primaryKey().references(() => players.id, { onDelete: "cascade" }),
  bonus: integer("bonus").notNull(),
});

export const fameState = pgTable("fame_state", {
  id: integer("id").primaryKey(),
  refreshedAt: timestamp("refreshed_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Dusk Duel: each player's best score against the bot (recomputed server-side from raw match stats). */
export const duelScores = pgTable("duel_scores", {
  playerId: uuid("player_id").primaryKey().references(() => players.id, { onDelete: "cascade" }),
  best: integer("best").notNull(),
  bestAt: timestamp("best_at", { withTimezone: true }).notNull().defaultNow(),
  matches: integer("matches").notNull().default(1),
  lastReportAt: timestamp("last_report_at", { withTimezone: true }).notNull().defaultNow(),
});

/** The Dusk Duel World Cup: a single row (id 1). */
export const duelCup = pgTable("duel_cup", {
  id: integer("id").primaryKey(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  status: text("status").notNull().default("open"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  championId: uuid("champion_id"),
});

export const duelEntrants = pgTable("duel_entrants", {
  playerId: uuid("player_id").primaryKey().references(() => players.id, { onDelete: "cascade" }),
  registeredAt: timestamp("registered_at", { withTimezone: true }).notNull().defaultNow(),
  seed: integer("seed"),
  seedScore: integer("seed_score"),
});

export const duelMatches = pgTable(
  "duel_matches",
  {
    id: serial("id").primaryKey(),
    round: integer("round").notNull(),
    slot: integer("slot").notNull(),
    aId: uuid("a_id"),
    bId: uuid("b_id"),
    winnerId: uuid("winner_id"),
    status: text("status").notNull().default("waiting"),
    aReport: uuid("a_report"),
    bReport: uuid("b_report"),
    firstReportAt: timestamp("first_report_at", { withTimezone: true }),
    room: text("room").notNull().default(sql`gen_random_uuid()::text`),
  },
  (t) => [unique("duel_matches_round_slot").on(t.round, t.slot)],
);

/** Big Button Court: a grievance one player files against another. */
export const courtCases = pgTable("court_cases", {
  id: uuid("id").primaryKey().defaultRandom(),
  plaintiffId: uuid("plaintiff_id").notNull().references(() => players.id, { onDelete: "cascade" }),
  defendantId: uuid("defendant_id").notNull().references(() => players.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  grievance: text("grievance").notNull(),
  status: text("status").notNull().default("pending"),
  /** The most clicks the judge may move from the loser to the winner (set by the admin; 0 = none). */
  maxAward: bigint("max_award", { mode: "number" }).notNull().default(0),
  awardAmount: bigint("award_amount", { mode: "number" }).notNull().default(0),
  awardFrom: text("award_from"),
  fee: bigint("fee", { mode: "number" }),
  adminNote: text("admin_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  plaintiffPaidAt: timestamp("plaintiff_paid_at", { withTimezone: true }),
  defendantPaidAt: timestamp("defendant_paid_at", { withTimezone: true }),
  hearingAt: timestamp("hearing_at", { withTimezone: true }),
  pUsed: integer("p_used").notNull().default(0),
  dUsed: integer("d_used").notNull().default(0),
  pRested: boolean("p_rested").notNull().default(false),
  dRested: boolean("d_rested").notNull().default(false),
  verdict: text("verdict"),
  ruling: text("ruling"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  busyAt: timestamp("busy_at", { withTimezone: true }),
});

export const courtMessages = pgTable("court_messages", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  caseId: uuid("case_id").notNull().references(() => courtCases.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Settings for a hidden feature, kept in the database (not the code). Empty or missing means the feature is off. */
export const puzzleConfig = pgTable("puzzle_config", { k: text("k").primaryKey(), v: text("v").notNull() });

/** Which hidden steps each player has reached. */
export const puzzleProgress = pgTable(
  "puzzle_progress",
  {
    playerId: uuid("player_id").notNull(),
    stage: smallint("stage").notNull(),
    reachedAt: timestamp("reached_at", { withTimezone: true }).notNull().defaultNow(),
    meta: text("meta"),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.stage] })],
);
