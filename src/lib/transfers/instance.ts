import { db } from "@/db";
import { createTransfers } from "./service";
import type { TransferDb } from "./service";

export const transfers = createTransfers(db as unknown as TransferDb);
