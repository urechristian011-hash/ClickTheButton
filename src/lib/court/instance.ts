import { db } from "@/db";
import { createAiJudge } from "./judge";
import { ruleJudge } from "./ruleJudge";
import { createCourt } from "./service";
import type { CourtDb } from "./service";

/**
 * The default judge is the hand-written keyword judge (no AI, no key, no network).
 * Set COURT_JUDGE=ai plus AI_GATEWAY_API_KEY to use the AI judge instead.
 */
const useAi = process.env.COURT_JUDGE === "ai" && !!process.env.AI_GATEWAY_API_KEY;
export const court = createCourt(db as unknown as CourtDb, {
  judgeReady: process.env.COURT_JUDGE === "ai" ? useAi : true,
  judge: useAi ? createAiJudge({ apiKey: process.env.AI_GATEWAY_API_KEY as string, model: process.env.COURT_MODEL || undefined, baseUrl: process.env.COURT_API_BASE || undefined }) : ruleJudge,
});
