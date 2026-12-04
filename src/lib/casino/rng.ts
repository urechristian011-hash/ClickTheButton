// @ts-nocheck
// Restored from a build cache after the casino source was deleted: logic is intact, comments and type annotations were not recoverable.
import { randomInt } from "node:crypto";

export const cryptoRng = { int: (maxExclusive) => randomInt(maxExclusive) };
export function seededRng(seed) {
  let a = seed >>> 0;
  return {
    int(maxExclusive) {
      a = (a + 1831565813) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      return Math.floor(r * maxExclusive);
    },
  };
}
