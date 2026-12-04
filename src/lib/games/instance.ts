import { db } from "@/db";
import { createGameRewards } from "./service";
import type { RewardDb } from "./service";

export const gameRewards = createGameRewards(db as unknown as RewardDb);
