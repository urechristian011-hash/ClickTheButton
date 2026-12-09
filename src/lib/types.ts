export type LeaderboardEntry = {
  id: string;
  name: string;
  emoji: string;
  clicks: number;
  rank: number;
};

export type YouEntry = {
  id: string;
  name: string;
  emoji: string;
  clicks: number;
  rank: number;
  /** Wall squares owned; each adds 0.001 to the value of every click. */
  squares?: number;
  /** Extra clicks per click from a Wall of Fame top-three spot (0 to 3). */
  boost?: number;
};

/** Players shown per leaderboard tab (1–25, 26–50, …). */
export const LEADERBOARD_PAGE_SIZE = 25;

export type LeaderboardPayload = {
  /** Only present when the request carried this device's secret: false means another device has taken over the account. */
  sessionOk?: boolean;
  entries: LeaderboardEntry[];
  totalClicks: number;
  totalPlayers: number;
  you: YouEntry | null;
  updatedAt: number;
  /** 1-based page these `entries` belong to. */
  page: number;
  pageSize: number;
  totalPages: number;
};

export type StoredPlayer = {
  id: string;
  secret: string;
  name: string;
  emoji: string;
};

export const EMOJI_CHOICES = [
  "🔥",
  "🚀",
  "🐙",
  "🦊",
  "🐸",
  "👾",
  "🦄",
  "🍕",
  "⚡",
  "🌈",
  "🤖",
  "🐝",
] as const;

export const MAX_NAME_LENGTH = 18;

/**
 * Emoji(s) that mark an account as admin. Deliberately NOT part of
 * EMOJI_CHOICES above — the only way to get one of these is to have it set
 * directly in the database, never through the sign-up/emoji-picker UI.
 */
export const ADMIN_EMOJIS = ["😎", "🕶️"] as const;

export function isAdminEmoji(emoji: string | null | undefined): boolean {
  if (!emoji) return false;
  // Strip the variation-selector-16 codepoint so "🕶" and "🕶️" both match.
  const normalized = emoji.replace(/\uFE0F/g, "");
  return ADMIN_EMOJIS.some((candidate) => candidate.replace(/\uFE0F/g, "") === normalized);
}

export type AdminLookupResult = {
  name: string;
  emoji: string;
  totalClicks: number;
  averageCps: number;
  highestCps: number;
};

export type InboxMessage = {
  id: string;
  fromName: string;
  body: string;
  createdAt: number;
};

/**
 * Click-count tiers, in ascending order. A player's level is the highest
 * tier whose `threshold` they've reached — purely derived from `clicks`,
 * never stored, so it's always in sync and never needs a migration.
 */
export const LEVELS = [
  { name: "Newcomer", threshold: 0 },
  { name: "Clicker", threshold: 100 },
  { name: "Enthusiast", threshold: 1_000 },
  { name: "Pro", threshold: 5_000 },
  { name: "Master", threshold: 10_000 },
  { name: "Grandmaster", threshold: 50_000 },
  { name: "Legend", threshold: 100_000 },
  { name: "Immortal", threshold: 500_000 },
] as const;

export type Level = {
  name: string;
  threshold: number;
  next: { name: string; threshold: number } | null;
};

export function getLevel(clicks: number): Level {
  let current: (typeof LEVELS)[number] = LEVELS[0];
  let next: (typeof LEVELS)[number] | null = null;
  for (let i = 0; i < LEVELS.length; i++) {
    if (clicks >= LEVELS[i].threshold) {
      current = LEVELS[i];
      next = LEVELS[i + 1] ?? null;
    }
  }
  return {
    name: current.name,
    threshold: current.threshold,
    next: next ? { name: next.name, threshold: next.threshold } : null,
  };
}

export const MAX_CLUB_NAME_LENGTH = 24;
export const MAX_CLUB_MESSAGE_LENGTH = 500;

export type ClubMember = {
  id: string;
  name: string;
  emoji: string;
  clicks: number;
  isOwner: boolean;
};

export type MyClub = {
  id: string;
  name: string;
  isPublic: boolean;
  ownerId: string;
  ownerName: string;
  combinedClicks: number;
  members: ClubMember[];
};

export type ClubSummary = {
  id: string;
  name: string;
  isPublic: boolean;
  memberCount: number;
  combinedClicks: number;
  rank: number;
};

export type ClubInvite = {
  id: string;
  clubId: string;
  clubName: string;
  invitedBy: string;
  createdAt: number;
};

/** A past (read or unread) admin message, for the Messages tab's history view. */
export type HistoryMessage = {
  id: string;
  fromName: string;
  body: string;
  createdAt: number;
  read: boolean;
};

export const MAX_POLL_QUESTION_LENGTH = 200;
export const MAX_POLL_OPTION_LENGTH = 80;
export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_OPTIONS = 6;

export type PollOption = {
  text: string;
  votes: number;
};

export type Poll = {
  id: string;
  question: string;
  options: PollOption[];
  totalVotes: number;
  createdBy: string;
  createdAt: number;
  yourVote: number | null;
};
