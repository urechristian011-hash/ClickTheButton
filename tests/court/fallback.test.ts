import assert from "node:assert/strict";
import { withFallback, type Judge } from "@/lib/court/judge";
import { ruleJudge } from "@/lib/court/ruleJudge";
const bad: Judge = { reply: async () => { throw new Error("down"); }, verdict: async () => { throw new Error("down"); } };
const c = { title: "Spam", grievance: "Bob spammed me on Monday with 40 messages. Screenshot of the chat log attached.", plaintiff: "Ann", defendant: "Bob", defendantPresent: true };
(async () => {
  const j = withFallback(bad, ruleJudge);
  assert((await j.reply(c, [{ role: "plaintiff", body: "He did it, I have proof." }], "plaintiff", 3)).length > 0);
  assert((await j.verdict(c, [])).ruling.length > 0);
  const ai: Judge = { reply: async () => "AI says hi", verdict: async () => ({ verdict: "plaintiff", ruling: "AI ruling." }) };
  assert.equal(await withFallback(ai, ruleJudge).reply(c, [], "plaintiff", 3), "AI says hi");
  assert.equal((await withFallback(ai, ruleJudge).verdict({ ...c, plaintiffClicks: 1000, defendantClicks: 1000, maxAward: 500 }, [])).verdict, "plaintiff");
  console.log("fallback ok");
})();
