/** The Debt Lottery: everybody who "takes" clicks is in a hat; one name is drawn and that player pays back EVERYONE's share. */
export const TAKE_AMOUNT = 100;
/** Tickets per "take" press. You can take as many times as you like, each ticket is another 100 clicks and another entry in the hat. */
export const MAX_TAKE = 100;
/** Brand-new accounts can't take (stops throw-away accounts from farming free clicks). */
export const MIN_ACCOUNT_AGE_MS = 24 * 60 * 60 * 1000;

/** Community service for players in click debt: apologise to the Big Button. It pays 500 off the debt, never past zero. */
export const CHORES = [
  { id: "apology", title: "Apologise to the Big Button", how: "Type “I am sorry Big Button” three times, with feeling.", relief: 500 },
] as const;
export type ChoreId = (typeof CHORES)[number]["id"];
/** One chore every this-many ms per player, so chores are a trickle and not a click farm. */
export const CHORE_GAP_MS = 20_000;

export function choreById(id: unknown) {
  return CHORES.find((c) => c.id === id) ?? null;
}

/** Index of the player who has to pay: `roll` is uniform in [0, takers). */
export function pickLoser(takers: string[], roll: number): string | null {
  return takers.length ? takers[Math.min(takers.length - 1, Math.max(0, Math.floor(roll)))] : null;
}
