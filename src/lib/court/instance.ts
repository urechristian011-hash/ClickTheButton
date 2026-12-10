import { db } from "@/db";
import { createAiJudge, noJudge } from "./judge";
import { createCourt } from "./service";
import type { CourtDb } from "./service";

const key = process.env.AI_GATEWAY_API_KEY;
export const judgeConfigured = !!key;

/** The AI key is read from the environment only (AI_GATEWAY_API_KEY). Never commit it. */
export const court = createCourt(db as unknown as CourtDb, {
  judgeReady: judgeConfigured,
  judge: key ? createAiJudge({ apiKey: key, model: process.env.COURT_MODEL || undefined, baseUrl: process.env.COURT_API_BASE || undefined }) : noJudge,
});
