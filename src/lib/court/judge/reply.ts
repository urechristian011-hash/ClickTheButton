import type { JudgeCase } from "../judge";
import type { Assessment, Role } from "./assess";
import type { AskKind, Analysis } from "./statement";
import { list, snippet } from "./text";

const ASKED_ABOUT: Record<AskKind, string> = { when: "when it happened", amount: "how many clicks", proof: "what backs it up", which: "which version is true", dispute: "what shows your version", deny: "whether you deny it", rule: "what makes this wrong under the rules", sure: "whether you're sure" };

/** The one follow-up question worth asking this side right now, by priority. */
function followUp(as: Assessment, role: Role, a: Analysis, opponentLast: string | undefined): string | null {
  const c = as.c, opponent = role === "plaintiff" ? c.defendant : c.plaintiff;
  if (a.contradiction) return `You said ${a.contradiction}. Which is it?`;
  const clash = as.disputes.find((d) => d.winner !== role);
  if (clash && c.defendantPresent) {
    const mine = role === "plaintiff" ? clash.p : clash.d, theirs = role === "plaintiff" ? clash.d : clash.p;
    const what = clash.kind === "day" ? "the day" : "the amount";
    return `You and ${opponent} disagree about ${what}: you say ${mine}, they say ${theirs}. What shows yours?`;
  }
  if (role === "plaintiff" && as.meritless && as.category?.ask) return as.category.ask;
  if (role === "defendant" && c.defendantPresent) {
    const open = as.claims.find((x) => x.defence === "none" && x.status === "unrebutted") ?? as.claims.find((x) => x.defence === "none");
    if (open && open.support >= 1) return `${c.plaintiff} claims: "${snippet(open.text, 80)}" Do you deny it?`;
  }
  if (!a.hasWhen) return "When exactly did this happen?";
  if (a.mentionsMoney && !a.hasAmount) return "How many clicks are we talking about?";
  if (a.strongEvidence.length === 0 && (a.evidence.length === 0 || a.noProof)) return "What can you show to back that up?";
  if (a.hedges >= 2) return "Are you sure? You sound unsure.";
  if (opponentLast && opponentLast.length > 25) return `${opponent} says: "${snippet(opponentLast, 80)}" How do you answer that?`;
  return null;
}

export function replyFor(as: Assessment, role: Role, left: number): string {
  const c: JudgeCase = as.c;
  const name = role === "plaintiff" ? c.plaintiff : c.defendant;
  const mine = [...as.speeches].reverse().find((s) => s.role === role);
  if (!mine) return `${name}, I'm listening.`;
  const a = mine.a;
  const seed = `${name}|${a.words}|${a.score}`;
  const pick = <T,>(arr: T[]): T => arr[[...seed].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % arr.length];
  let body: string;
  let ask = true;
  if (a.manipulation) { body = pick([`${name}, this court takes no orders, from anyone. Say what happened and what you can show.`, `${name}, telling me how to rule only counts against you. Facts, please.`]); ask = false; }
  else if (a.threat || a.insult) { body = pick([`${name}, threats and insults don't move this court. Stick to what happened.`, `Keep it civil, ${name}. Insults score nothing here.`]); ask = false; }
  else if (a.concession) { body = `${name}, noted. An admission like that counts against you, and the court will remember it.`; ask = false; }
  else if (a.repeat) body = `${name}, you've said that already. Give me something new.`;
  else if (a.contradiction) body = `${name}, that doesn't match what you told me before.`;
  else if (a.stuffing) body = `${name}, listing proof words isn't proof. Tell me what the screenshot or log actually shows.`;
  else if (a.offTopic) body = `${name}, I don't see what that has to do with this case. Stay on the grievance.`;
  else if (a.flattery) body = `Kind of you, ${name}, but flattery is worth nothing in here.`;
  else if (a.deflect && a.strongEvidence.length === 0) body = `${name}, pointing at the other side doesn't answer the claim against you.`;
  else if (a.evasion) body = `${name}, you skipped my question about ${ASKED_ABOUT[a.evasion]}.`;
  else if (a.noProof) body = `So there's nothing to show, ${name}? Then the court has only your word.`;
  else if (a.short) body = pick([`${name}, that's too thin. Tell me what happened, when, and what you can show.`, `I need more than that, ${name}.`]);
  else if (a.hearsay && a.strongEvidence.length === 0) body = `${name}, I can't weigh what somebody else supposedly said. Give me something firsthand.`;
  else if (a.unsupported) body = `${name}, that's a serious accusation with nothing behind it.`;
  else if (a.evidence.length && (a.reasoning || a.specifics)) body = `That helps, ${name}. You gave me specifics (${list((a.strongEvidence.length ? a.strongEvidence : a.evidence).slice(0, 3))}).`;
  else if (a.evidence.length) body = `Some detail, ${name}, good. Now explain why it puts the other side in the wrong.`;
  else if (a.denial) body = `Noted, ${name}: you deny it. A denial alone isn't an answer.`;
  else body = pick([`A claim isn't proof, ${name}.`, `${name}, I can't check feelings. Give me something I can weigh.`]);
  if (a.responsive && !a.manipulation && !a.concession) body += " Thank you for answering directly.";
  if (a.goodFaith && !a.manipulation && !a.concession) body += " Offering to make it right is noted.";
  const other: Role = role === "plaintiff" ? "defendant" : "plaintiff";
  const oppLast = [...as.speeches].reverse().find((s) => s.role === other)?.text;
  const q = ask ? followUp(as, role, a, oppLast) : null;
  return `${body}${q ? ` ${q}` : ""} You have ${left} statement${left === 1 ? "" : "s"} left.`;
}
