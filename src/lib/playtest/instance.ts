import { db } from "@/db";
import { createPlaytest } from "./service";
import type { Executor } from "./service";

export const playtest = createPlaytest(db as unknown as Executor);
