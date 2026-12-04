// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.

const BOT_NAMES = [
  "LuckyLou",
  "AceOfSpades",
  "NightOwl",
  "DiceDan",
  "RiverRat",
  "ChipChaser",
  "BluffMaster",
  "HighRoller",
  "LadyLuck",
  "CardShark",
  "Maverick",
  "SlyFox",
  "GoldenGoose",
  "PokerPete",
  "VegasVic",
  "JackpotJo",
  "TheGambler",
  "BigStack",
  "CoolCat",
  "RedRocket",
  "FortuneFin",
  "MidnightMax",
  "SnakeEyes",
  "WildCard",
  "QuickDraw",
  "SilverSam",
  "NeonNina",
  "TableTalker",
  "LuckySeven",
  "DealerDave",
  "ClickKing",
  "BeanCounter",
  "PocketRockets",
  "FullHouseFay",
  "RollingRita",
  "StoneCold",
];
const BOT_EMOJIS = [
  "\u{1F98A}",
  "\u{1F438}",
  "\u{1F419}",
  "\u{1F984}",
  "\u{1F41D}",
  "\u{1F47E}",
  "\u{1F916}",
  "\u{1F525}",
  "\u{1F680}",
  "\u26A1",
  "\u{1F308}",
  "\u{1F355}",
];
export function newBotIdentity(usedNames, seq, rng) {
  const used = new Set(usedNames);
  const free = BOT_NAMES.filter((name2) => !used.has(name2));
  const pool = free.length > 0 ? free : BOT_NAMES;
  const name = pool[rng.int(pool.length)];
  return {
    id: `bot-${seq}`,
    name: free.length > 0 ? name : `${name}${seq}`,
    emoji: BOT_EMOJIS[rng.int(BOT_EMOJIS.length)],
  };
}
export const isBotId = (id) => id.startsWith("bot-");
