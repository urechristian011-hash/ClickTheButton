import { db } from "@/db";
import { createCasino } from "./service";

export const casino = createCasino(db as unknown as Parameters<typeof createCasino>[0]);
