import { db } from "@/db";
import { createLottery } from "./service";
import type { LotteryDb } from "./service";

export const lottery = createLottery(db as unknown as LotteryDb);
