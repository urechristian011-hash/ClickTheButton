import { db } from "@/db";
import { createAiJudge, withFallback } from "./judge";
import { ruleJudge } from "./ruleJudge";
import { createCourt } from "./service";
import type { CourtDb } from "./service";

/**
 * The AI is the judge whenever a key is set in the environment (COURT_API_KEY, or AI_GATEWAY_API_KEY).
 * It talks to any OpenAI-compatible chat endpoint: COURT_API_BASE (default: the Vercel AI Gateway) and COURT_MODEL.
 * If the AI errors or is unreachable, the hand-written keyword judge takes over so hearings never stall.
 * With no key at all, the keyword judge does everything. COURT_JUDGE=rules forces the keyword judge.
 * The key is read from the environment only; it is never stored in the code or the database.
 */
const key = process.env.COURT_API_KEY || process.env.AI_GATEWAY_API_KEY || "";
const useAi = !!key && process.env.COURT_JUDGE !== "rules";
export const court = createCourt(db as unknown as CourtDb, {
  judgeReady: true,
  judge: useAi ? withFallback(createAiJudge({ apiKey: key, model: process.env.COURT_MODEL || undefined, baseUrl: process.env.COURT_API_BASE || undefined }), ruleJudge) : ruleJudge,
});
