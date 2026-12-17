// npx tsx tests/court/smartjudge.test.ts
import assert from "node:assert/strict";
import { analyze, ruleJudge, totals } from "@/lib/court/ruleJudge";
import { assess, asksIn } from "@/lib/court/judge/assess";
import { categorize } from "@/lib/court/judge/knowledge";
import type { JudgeCase, JudgeLine } from "@/lib/court/judge";

const P = (body: string): JudgeLine => ({ role: "plaintiff", body });
const D = (body: string): JudgeLine => ({ role: "defendant", body });
const J = (body: string): JudgeLine => ({ role: "judge", body });
const mk = (title: string, grievance: string, defendantPresent = true): JudgeCase => ({ title, grievance, plaintiff: "Ann", defendant: "Bob", defendantPresent });

async function main() {
  // categories
  assert.equal(categorize("Stolen square", "He painted over my canvas square")?.id, "canvas");
  assert.equal(categorize("Lost gamble", "I lost my clicks at the casino slots")?.id, "gambling");
  assert.equal(categorize("Hello", "nothing relevant here at all"), null);

  // house rule: being painted over is allowed, so a bare complaint fails even with proof
  const paint = mk("Painted over", "Bob painted over my canvas square on Tuesday and I have a screenshot of the canvas history, I paid 5000 clicks.");
  let v = await ruleJudge.verdict(paint, [D("It was legal. I bought the square on Tuesday for 6000 clicks, the history log shows the price.")]);
  assert.notEqual(v.verdict, "plaintiff"); assert(/House rule/.test(v.ruling) && /allowed in this game/.test(v.ruling));
  assert.notEqual((await ruleJudge.verdict({ ...paint, defendantPresent: false }, [])).verdict, "plaintiff", "even unopposed");
  // ...but a promise makes it a real claim
  const promised = mk("Painted over", "Bob promised me he would never paint over my canvas square on Tuesday, then did. I have a screenshot of his message and the history log, I paid 5000 clicks.");
  assert.equal((await ruleJudge.verdict(promised, [D("No.")])).verdict, "plaintiff");
  // harassment has no default-legal gate
  assert.equal((await ruleJudge.verdict(mk("Spam", "Bob spammed me on Monday with 40 messages. Screenshot of the chat log attached, the timestamp shows every one."), [D("No.")])).verdict, "plaintiff");

  // awards: the judge can order clicks moved, limited by the admin's ceiling and by half the loser's balance
  const rich = { plaintiffClicks: 10_000, defendantClicks: 10_000 };
  const harass = mk("Spam", "Bob spammed me on Monday with 40 messages and kept harassing me. Screenshot of the chat log attached, the timestamp shows every one.");
  let r = await ruleJudge.verdict({ ...harass, ...rich, maxAward: 5000 }, [D("No.")]);
  assert.equal(r.verdict, "plaintiff");
  assert(r.award && r.award.from === "defendant" && r.award.amount >= 200 && r.award.amount <= 5000, JSON.stringify(r.award));
  assert(/Award: [\d,]+ clicks go from Bob to Ann/.test(r.ruling) && /harassment/.test(r.ruling), r.ruling);
  const small = await ruleJudge.verdict({ ...harass, ...rich, maxAward: 150 }, [D("No.")]);
  assert.equal(small.award?.amount, 150, "the admin ceiling caps the award");
  assert(/ceiling/.test(small.ruling));
  assert.equal((await ruleJudge.verdict({ ...harass, ...rich, maxAward: 0 }, [D("No.")])).award, undefined, "ceiling 0 moves nothing");
  assert.equal((await ruleJudge.verdict({ ...harass, plaintiffClicks: 50, defendantClicks: 40, maxAward: 5000 }, [D("No.")])).award?.amount, 20, "never more than half the loser has");
  assert.equal((await ruleJudge.verdict({ ...harass, plaintiffClicks: 50, defendantClicks: 0, maxAward: 5000 }, [D("No.")])).award, undefined, "a player with no clicks pays nothing");
  assert.equal((await ruleJudge.verdict({ ...harass, maxAward: 5000 }, [D("No.")])).award, undefined, "no balances, no award");
  const nw = await ruleJudge.verdict({ ...mk("Odd", "stuff happened"), ...rich, maxAward: 5000 }, []);
  if (nw.verdict === "neither") assert.equal(nw.award, undefined);
  // a more serious offence costs more than a milder one (same ceiling, same balances)
  const mild = mk("Promise", "Bob promised me he would never paint over my canvas square on Tuesday, then did. I have a screenshot of his message and the history log.");
  const mr = await ruleJudge.verdict({ ...mild, ...rich, maxAward: 9000 }, [D("No.")]);
  const hr = await ruleJudge.verdict({ ...harass, ...rich, maxAward: 9000 }, [D("You idiot, I will ruin you. Do as I say.")]);
  assert(mr.award && hr.award && hr.award.amount > mr.award.amount, `${mr.award?.amount} vs ${hr.award?.amount}`);

  // disputed facts: the side with better proof wins the point, and it is reported
  const dispute = mk("Loan", "Bob borrowed 5000 clicks from me on Tuesday and never repaid. I have a screenshot of the transfer receipt with the timestamp.");
  const dt = [D("It was Wednesday, and I paid it back, I think.")];
  const a = assess(dispute, dt);
  assert(a.disputes.some((x) => x.kind === "day" && x.winner === "plaintiff"), JSON.stringify(a.disputes));
  v = await ruleJudge.verdict(dispute, dt);
  assert(/On the day, Ann says tuesday and Bob says wednesday/.test(v.ruling));

  // claims: an admission, and an unanswered claim
  assert(assess(dispute, [D("Fine, I admit it, I did take it, my fault.")]).claims[0].status === "admitted");
  assert(assess(dispute, []).claims[0].status === "unrebutted");

  // credibility
  assert(analyze("I think maybe it was probably him, I guess, not sure honestly").hedges >= 3);
  assert(analyze("My friend told me he heard that Bob did it, apparently everyone says so").hearsay);
  const stuffed = analyze("screenshot screenshot proof proof receipt receipt log log");
  assert(stuffed.stuffing && stuffed.score <= 0, `stuffed=${stuffed.score}`);
  assert(!analyze("I have a screenshot of the chat log that shows his message at 12:30 on Tuesday.").stuffing);
  assert(analyze("But you also did the same thing last week, so why is only me in trouble here").deflect);

  // question tracking: a question that is answered earns credit, one that is dodged costs
  const c = mk("Loan", "Bob borrowed clicks from me and never paid me back, he knows it very well.");
  const asked = await ruleJudge.reply(c, [P("He borrowed clicks and did not pay them back at all.")], "plaintiff", 4);
  assert(/When exactly did this happen\?/.test(asked) && asksIn(asked).includes("when"));
  const answered = totals(c, [P("He borrowed clicks and did not pay them back at all."), J(asked), P("It was Tuesday at noon, with a screenshot of the chat log.")]);
  const dodged = totals(c, [P("He borrowed clicks and did not pay them back at all."), J(asked), P("He is a bad person and everybody knows it for sure.")]);
  assert(answered.assessment.speeches[2].a.responsive && !answered.assessment.speeches[2].a.evasion);
  assert(dodged.assessment.speeches[2].a.evasion === "when");
  assert(answered.plaintiff > dodged.plaintiff);
  assert(/skipped my question about when it happened/.test(await ruleJudge.reply(c, [P("He borrowed clicks and did not pay them back at all."), J(asked), P("He is a bad person and everybody knows it for sure.")], "plaintiff", 3)));

  // cross-examination asks the defendant about an unanswered claim
  const cq = await ruleJudge.reply(dispute, [D("I was busy that week with school and a lot of other stuff going on.")], "defendant", 4);
  assert(/Do you deny it\?/.test(cq), cq);
  // ...and the meritless-claim question to a plaintiff
  assert(/What makes this different|Are you claiming|Did you agree to terms/.test(await ruleJudge.reply(paint, [P("He took my square and I want it back right now please.")], "plaintiff", 3)));
  // ...and a disputed fact
  assert(/disagree about the day.*What shows yours\?/.test(await ruleJudge.reply(dispute, [D("It was Wednesday, I swear it was Wednesday afternoon.")], "defendant", 3)));

  // structure and size of rulings
  const long = [P("x".repeat(10)), ...Array.from({ length: 5 }, (_, i) => D(`Statement ${i}: the log shows a screenshot receipt on Tuesday with ${1000 + i} clicks, because the history proves it.`))];
  v = await ruleJudge.verdict(dispute, long);
  assert(v.ruling.length <= 1900 && /[.!?]$/.test(v.ruling) && /\n\n/.test(v.ruling) && /Score: Ann/.test(v.ruling) && /court finds|Neither side wins/.test(v.ruling));

  // fuzz: never throws, always returns a valid verdict, and stays fast
  const junk = ["", "💥", "a".repeat(700), "1 2 3 4 5 6 7 8 9", "\n\n\n", "SCREENSHOT!!! ".repeat(40), "<b>x</b> ' \" ) ( [ ] { } \\", "tuesday wednesday thursday friday 1 2 3 4 5000 6000"];
  const t0 = Date.now();
  for (const g of junk) for (const title of ["", "canvas", "casino lottery", "spam harassment"]) {
    const r = await ruleJudge.verdict(mk(title, g.padEnd(10, "x")), junk.map((x, i) => (i % 2 ? P(x) : D(x))));
    assert(["plaintiff", "defendant", "neither"].includes(r.verdict) && r.ruling.length > 10 && r.ruling.length <= 1900);
    assert((await ruleJudge.reply(mk(title, g.padEnd(10, "x")), junk.map((x, i) => (i % 2 ? P(x) : D(x))), "plaintiff", 2)).length < 800);
  }
  assert(Date.now() - t0 < 5000, `too slow: ${Date.now() - t0}ms`);
  // deterministic
  assert.deepEqual(await ruleJudge.verdict(dispute, dt), await ruleJudge.verdict(dispute, dt));
  console.log("smart judge: all good");
}
main().catch((e) => { console.error(e); process.exit(1); });
