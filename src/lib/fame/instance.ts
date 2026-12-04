import { db } from "@/db";
import { createFame } from "./service";
import type { FameDb } from "./service";

export const fame = createFame(db as unknown as FameDb);
