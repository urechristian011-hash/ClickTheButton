import { db } from "@/db";
import { createWall } from "./service";
import type { WallDb } from "./service";

export const wall = createWall(db as unknown as WallDb);
