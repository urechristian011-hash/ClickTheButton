import { db } from "@/db";
import { createSupport } from "./service";
import type { Executor } from "./service";

export const support = createSupport(db as unknown as Executor);
