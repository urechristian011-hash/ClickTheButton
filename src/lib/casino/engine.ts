// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.

export const ok = (ledger = []) => ({ ok: true, ledger });
export const fail = (error) => ({ ok: false, error });
export const MAX_LAG_MS = 1500;
export function baseTime(scheduled, now) {
  return Math.max(scheduled, now - MAX_LAG_MS);
}
export function sumLedger(ledger) {
  const totals = new Map();
  for (const entry of ledger) {
    totals.set(entry.playerId, (totals.get(entry.playerId) ?? 0) + entry.delta);
  }
  return totals;
}
