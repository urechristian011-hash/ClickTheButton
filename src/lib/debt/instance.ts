import { db } from "@/db";
import { createDebtLottery } from "./service";
import type { DebtDb } from "./service";

export const debt = createDebtLottery(db as unknown as DebtDb);
