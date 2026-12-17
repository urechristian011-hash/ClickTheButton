import { db } from "@/db";
import { createPuzzle } from "./service";
import type { PuzzleDb } from "./service";

export const puzzle = createPuzzle(db as unknown as PuzzleDb);
