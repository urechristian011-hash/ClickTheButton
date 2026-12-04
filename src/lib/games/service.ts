import { sql } from "drizzle-orm";
import { WINDOW_CAP, decideReward } from "./rules";
import type { RewardState } from "./rules";

type Row = Record<string, unknown>;
export type Executor = { execute: (query: ReturnType<typeof sql>) => Promise<{ rows: Row[] }> };
export type RewardDb = Executor & { transaction: <T>(fn: (tx: Executor) => Promise<T>) => Promise<T> };

export type ClaimResult = {
  granted: number;
  balance: number;
  reason?: "unknown" | "too_fast" | "cap";
  retryMs?: number;
  earned: number;
  cap: number;
};

export function createGameRewards(db: RewardDb, clock: () => number = () => Date.now()) {
  async function claim(playerId: string, game: unknown, event: unknown): Promise<ClaimResult> {
    return db.transaction(async (tx) => {
      await tx.execute(sql`insert into game_rewards (player_id) values (${playerId}) on conflict (player_id) do nothing`);
      const found = await tx.execute(
        sql`select window_start, earned, last from game_rewards where player_id = ${playerId} for update`,
      );
      const row = found.rows[0] ?? {};
      const prev: RewardState = {
        windowStart: Number(row.window_start ?? 0),
        earned: Number(row.earned ?? 0),
        last: (row.last && typeof row.last === "object" ? row.last : {}) as Record<string, number>,
      };
      const decision = decideReward(prev, clock(), game, event);
      if (!decision.ok) {
        const bal = await tx.execute(sql`select clicks from players where id = ${playerId}`);
        return {
          granted: 0,
          balance: Number(bal.rows[0]?.clicks ?? 0),
          reason: decision.reason,
          retryMs: decision.retryMs,
          earned: decision.next.earned,
          cap: WINDOW_CAP,
        };
      }
      await tx.execute(sql`
        update game_rewards set window_start = ${decision.next.windowStart}, earned = ${decision.next.earned},
          last = ${JSON.stringify(decision.next.last)}::jsonb where player_id = ${playerId}`);
      const paid = await tx.execute(
        sql`update players set clicks = clicks + ${decision.clicks} where id = ${playerId} returning clicks`,
      );
      return { granted: decision.clicks, balance: Number(paid.rows[0]?.clicks ?? 0), earned: decision.next.earned, cap: WINDOW_CAP };
    });
  }
  return { claim };
}
