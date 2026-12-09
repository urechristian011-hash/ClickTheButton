import { db } from "@/db";
import { createDuel } from "./service";
import type { DuelDb } from "./service";

export const duel = createDuel(db as unknown as DuelDb);
