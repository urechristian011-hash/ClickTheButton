import { sql } from "drizzle-orm";
import { HttpError } from "@/lib/http-error";
import * as Moderation from "@/lib/moderation/filter";
import type { Judge, JudgeCase, JudgeLine } from "./judge";
import { COURT, type Verdict, validateFee, validateFiling, validateMaxAward } from "./rules";

export type Executor = {
  execute<T = Record<string, unknown>>(query: ReturnType<typeof sql>): Promise<{ rows: T[] }>;
};
export type CourtDb = Executor & { transaction<R>(fn: (tx: Executor) => Promise<R>): Promise<R> };

const at = (ms: number) => sql`to_timestamp(${ms}::double precision / 1000)`;
const ms = (col: string) => sql.raw(`(extract(epoch from ${col}) * 1000)::bigint`);

type CaseRow = {
  id: string; plaintiff_id: string; defendant_id: string; title: string; grievance: string; status: string;
  fee: string | null; admin_note: string | null; created: string; approved: string | null; p_paid: string | null; d_paid: string | null;
  hearing: string | null; p_used: number; d_used: number; p_rested: boolean; d_rested: boolean; verdict: Verdict | null;
  ruling: string | null; decided: string | null; busy: string | null;
  max_award: string; award_amount: string; award_from: "plaintiff" | "defendant" | null; p_clicks: string; d_clicks: string;
  p_name: string; p_emoji: string; d_name: string; d_emoji: string;
};
const num = (v: string | null) => (v == null ? null : Number(v));

export type Msg = { id: number; role: "plaintiff" | "defendant" | "judge"; body: string; at: number };
export type CaseView = {
  id: string; title: string; grievance: string; role: "plaintiff" | "defendant";
  plaintiff: { name: string; emoji: string }; defendant: { name: string; emoji: string };
  status: "pending" | "rejected" | "approved" | "hearing" | "decided" | "expired";
  fee: number | null; adminNote: string | null; createdAt: number;
  /** Deadlines (ms since epoch) while the case is waiting for payment. */
  payBy: number | null; defendantBy: number | null;
  youPaid: boolean; otherPaid: boolean; defendantPresent: boolean;
  hearingAt: number | null; endsAt: number | null;
  youLeft: number; otherLeft: number; youRested: boolean; otherRested: boolean; busy: boolean;
  verdict: Verdict | null; ruling: string | null; decidedAt: number | null;
  /** Clicks the judge moved, and from which side (null when nothing moved). */
  award: { amount: number; from: "plaintiff" | "defendant" } | null;
  transcript: Msg[];
};
export type DocketEntry = { id: string; title: string; plaintiff: { name: string; emoji: string }; defendant: { name: string; emoji: string }; verdict: Verdict; ruling: string; decidedAt: number; award: { amount: number; from: "plaintiff" | "defendant" } | null };
export type PendingCase = { id: string; title: string; grievance: string; plaintiff: { name: string; emoji: string }; defendant: { name: string; emoji: string }; createdAt: number };
export type CourtView = { serverNow: number; judgeReady: boolean; mine: CaseView[]; docket: DocketEntry[]; pending: PendingCase[] | null };

export function createCourt(db: CourtDb, options: { clock?: () => number; judge: Judge; judgeReady?: boolean }) {
  const clock = options.clock ?? (() => Date.now());
  const judge = options.judge;

  const note = (tx: Executor, playerId: string, body: string) =>
    tx.execute(sql`insert into admin_messages (recipient_id, from_name, body) values (${playerId}, 'Big Button Court', ${body})`);

  const SELECT = sql`
    select c.id, c.plaintiff_id, c.defendant_id, c.title, c.grievance, c.status, c.fee::text as fee, c.admin_note,
      ${ms("c.created_at")}::text as created, ${ms("c.approved_at")}::text as approved,
      ${ms("c.plaintiff_paid_at")}::text as p_paid, ${ms("c.defendant_paid_at")}::text as d_paid, ${ms("c.hearing_at")}::text as hearing,
      c.p_used, c.d_used, c.p_rested, c.d_rested, c.verdict, c.ruling, ${ms("c.decided_at")}::text as decided, ${ms("c.busy_at")}::text as busy,
      c.max_award::text as max_award, c.award_amount::text as award_amount, c.award_from, p.clicks::text as p_clicks, d.clicks::text as d_clicks,
      p.name as p_name, p.emoji as p_emoji, d.name as d_name, d.emoji as d_emoji
    from court_cases c join players p on p.id = c.plaintiff_id join players d on d.id = c.defendant_id`;

  async function load(tx: Executor, id: string): Promise<CaseRow | undefined> {
    return (await tx.execute<CaseRow>(sql`${SELECT} where c.id = ${id}`)).rows[0];
  }

  const present = (c: CaseRow) => c.d_paid != null;
  const pDone = (c: CaseRow) => c.p_rested || c.p_used >= COURT.statements;
  const dDone = (c: CaseRow) => !present(c) || c.d_rested || c.d_used >= COURT.statements;

  async function transcriptOf(tx: Executor, id: string): Promise<Msg[]> {
    const r = await tx.execute<{ id: string; role: Msg["role"]; body: string; at: string }>(
      sql`select id::text, role, body, ${ms("created_at")}::text as at from court_messages where case_id = ${id} order by id`,
    );
    return r.rows.map((m) => ({ id: Number(m.id), role: m.role, body: m.body, at: Number(m.at) }));
  }

  function judgeCase(c: CaseRow): JudgeCase {
    return {
      title: c.title, grievance: c.grievance, plaintiff: c.p_name, defendant: c.d_name, defendantPresent: present(c),
      plaintiffClicks: Number(c.p_clicks), defendantClicks: Number(c.d_clicks), maxAward: Number(c.max_award),
    };
  }

  // ---- filing -----------------------------------------------------------------------------------

  async function file(playerId: string, raw: unknown) {
    const f = validateFiling(raw);
    if (!f.ok) throw new HttpError(f.error, 400);
    const title = Moderation.clean(f.title);
    const grievance = Moderation.clean(f.grievance);
    return db.transaction(async (tx) => {
      const target = (await tx.execute<{ id: string }>(sql`select id from players where name_key = ${f.against.toLowerCase()} limit 1`)).rows[0];
      if (!target) throw new HttpError("No player has that username.", 404);
      if (target.id === playerId) throw new HttpError("You can't take yourself to court.", 400);
      await tx.execute(sql`select 1 from players where id = ${playerId} for update`);
      const open = await tx.execute<{ n: string }>(
        sql`select count(*)::text as n from court_cases where plaintiff_id = ${playerId} and status in ('pending', 'approved', 'hearing')`,
      );
      if (Number(open.rows[0].n) >= COURT.maxOpen) throw new HttpError(`You already have ${COURT.maxOpen} open cases. Wait for a ruling first.`, 409);
      const row = await tx.execute<{ id: string }>(
        sql`insert into court_cases (plaintiff_id, defendant_id, title, grievance, created_at) values (${playerId}, ${target.id}, ${title}, ${grievance}, ${at(clock())}) returning id`,
      );
      return { id: row.rows[0].id, status: "pending" as const };
    });
  }

  // ---- admin ------------------------------------------------------------------------------------

  /** An admin approves a grievance (with the fee both sides will pay) or turns it away. */
  async function decide(caseId: string, input: { approve: boolean; fee?: unknown; note?: unknown; maxAward?: unknown }) {
    const adminNote = typeof input.note === "string" ? Moderation.clean(input.note.trim().slice(0, 300)) || null : null;
    const fee = input.approve ? validateFee(input.fee) : null;
    if (input.approve && fee === null) throw new HttpError(`The fee must be a whole number from 0 to ${COURT.feeMax.toLocaleString("en-US")}.`, 400);
    const maxAward = input.approve ? validateMaxAward(input.maxAward) : 0;
    if (maxAward === null) throw new HttpError("The most the judge can award must be a whole number of clicks (0 means none).", 400);
    return db.transaction(async (tx) => {
      const c = (await tx.execute<{ status: string; title: string; plaintiff_id: string; defendant_id: string }>(
        sql`select status, title, plaintiff_id, defendant_id from court_cases where id = ${caseId} for update`,
      )).rows[0];
      if (!c) throw new HttpError("No such case.", 404);
      if (c.status !== "pending") throw new HttpError("That case has already been dealt with.", 409);
      if (input.approve) {
        await tx.execute(sql`update court_cases set status = 'approved', fee = ${fee}, max_award = ${maxAward}, admin_note = ${adminNote}, approved_at = ${at(clock())} where id = ${caseId}`);
        const feeText = fee === 0 ? "free" : `${fee!.toLocaleString("en-US")} clicks each`;
        await note(tx, c.plaintiff_id, `Your case "${c.title}" was approved. The court fee is ${feeText}. Pay it within 72 hours in the Court tab to start the hearing.${adminNote ? ` Admin note: ${adminNote}` : ""}`);
        await note(tx, c.defendant_id, `You've been summoned: a grievance was filed against you ("${c.title}"). The court fee is ${feeText}. Pay it within 48 hours in the Court tab to take part in the hearing and argue your side. If you don't, the judge hears only the other side.`);
      } else {
        await tx.execute(sql`update court_cases set status = 'rejected', admin_note = ${adminNote} where id = ${caseId}`);
        await note(tx, c.plaintiff_id, `Your case "${c.title}" was not accepted by the court.${adminNote ? ` Admin note: ${adminNote}` : ""}`);
      }
      return { ok: true };
    });
  }

  // ---- fees -------------------------------------------------------------------------------------

  async function startHearings(tx: Executor, onlyId?: string): Promise<void> {
    const now = clock();
    const filter = onlyId ? sql`and id = ${onlyId}` : sql``;
    const started = await tx.execute<{ id: string; title: string; plaintiff_id: string; defendant_id: string; both: boolean }>(
      sql`update court_cases set status = 'hearing', hearing_at = ${at(now)}
          where status = 'approved' and plaintiff_paid_at is not null
            and (defendant_paid_at is not null or approved_at <= ${at(now - COURT.defendantJoinMs)}) ${filter}
          returning id, title, plaintiff_id, defendant_id, (defendant_paid_at is not null) as both`,
    );
    for (const c of started.rows) {
      await note(tx, c.plaintiff_id, `The hearing for "${c.title}" is open. You have ${COURT.statements} statements to convince the judge. Go to the Court tab.`);
      if (c.both) await note(tx, c.defendant_id, `The hearing for "${c.title}" is open. You have ${COURT.statements} statements to convince the judge. Go to the Court tab.`);
    }
  }

  async function pay(playerId: string, caseId: string) {
    return db.transaction(async (tx) => {
      const c = (await tx.execute<{ status: string; fee: string | null; plaintiff_id: string; defendant_id: string; p_paid: string | null; d_paid: string | null; approved: string | null }>(
        sql`select status, fee::text as fee, plaintiff_id, defendant_id, ${ms("plaintiff_paid_at")}::text as p_paid, ${ms("defendant_paid_at")}::text as d_paid, ${ms("approved_at")}::text as approved
            from court_cases where id = ${caseId} for update`,
      )).rows[0];
      if (!c || (c.plaintiff_id !== playerId && c.defendant_id !== playerId)) throw new HttpError("That isn't your case.", 403);
      if (c.status !== "approved") throw new HttpError("There is no fee to pay on this case right now.", 409);
      const now = clock();
      const asPlaintiff = c.plaintiff_id === playerId;
      if (asPlaintiff) {
        if (c.p_paid) throw new HttpError("You've already paid.", 409);
        if (now > Number(c.approved) + COURT.plaintiffPayMs) throw new HttpError("The payment window has closed.", 409);
      } else {
        if (c.d_paid) throw new HttpError("You've already paid.", 409);
        if (!c.p_paid) throw new HttpError("The plaintiff has to pay first.", 409);
        if (now > Number(c.approved) + COURT.defendantJoinMs) throw new HttpError("The window to join this hearing has closed.", 409);
      }
      const fee = Number(c.fee ?? 0);
      let balance: number;
      if (fee > 0) {
        const res = await tx.execute<{ clicks: string }>(
          sql`update players set clicks = clicks - ${fee} where id = ${playerId} and clicks >= ${fee} returning clicks`,
        );
        if (!res.rows[0]) throw new HttpError("You don't have enough clicks to pay the court fee.", 402);
        balance = Number(res.rows[0].clicks);
      } else {
        balance = Number((await tx.execute<{ clicks: string }>(sql`select clicks from players where id = ${playerId}`)).rows[0].clicks);
      }
      await tx.execute(
        asPlaintiff
          ? sql`update court_cases set plaintiff_paid_at = ${at(now)} where id = ${caseId}`
          : sql`update court_cases set defendant_paid_at = ${at(now)} where id = ${caseId}`,
      );
      if (!asPlaintiff) await startHearings(tx, caseId);
      return { balance };
    });
  }

  // ---- the hearing ------------------------------------------------------------------------------

  /** Takes the judge's "microphone" for one case so two calls can't talk over each other. */
  async function lock(caseId: string): Promise<boolean> {
    const now = clock();
    const r = await db.execute(
      sql`update court_cases set busy_at = ${at(now)} where id = ${caseId} and status = 'hearing'
          and (busy_at is null or busy_at <= ${at(now - COURT.busyMs)}) returning id`,
    );
    return r.rows.length > 0;
  }
  const unlock = (tx: Executor, caseId: string) => tx.execute(sql`update court_cases set busy_at = null where id = ${caseId}`);

  async function deliberate(caseId: string): Promise<boolean> {
    if (!(await lock(caseId))) return false;
    try {
      const c = await load(db, caseId);
      if (!c || c.status !== "hearing") return false;
      const lines: JudgeLine[] = (await transcriptOf(db, caseId)).map((m) => ({ role: m.role, body: m.body }));
      const out = await judge.verdict(judgeCase(c), lines);
      await db.transaction(async (tx) => {
        const done = await tx.execute(
          sql`select id from court_cases where id = ${caseId} and status = 'hearing' for update`,
        );
        if (!done.rows.length) return;
        // move the clicks (if the judge awarded any): never more than the ceiling set for the case, and never more than the loser has right now
        let moved = 0;
        const award = out.award && out.verdict !== "neither" ? out.award : null;
        if (award && Number.isInteger(award.amount) && award.amount > 0 && award.from === (out.verdict === "plaintiff" ? "defendant" : "plaintiff")) {
          const loserId = award.from === "plaintiff" ? c.plaintiff_id : c.defendant_id;
          const winnerId = award.from === "plaintiff" ? c.defendant_id : c.plaintiff_id;
          const take = Math.min(award.amount, Number(c.max_award));
          const taken = take > 0
            ? await tx.execute<{ taken: string }>(sql`
                with before as (select clicks from players where id = ${loserId} for update),
                     moved as (update players set clicks = clicks - least(${take}::bigint, (select clicks from before)) where id = ${loserId} returning (select clicks from before) - clicks as taken)
                select taken::text as taken from moved`)
            : { rows: [] as { taken: string }[] };
          moved = Number(taken.rows[0]?.taken ?? 0);
          if (moved > 0) await tx.execute(sql`update players set clicks = clicks + ${moved} where id = ${winnerId}`);
        }
        const ruling = award && moved !== award.amount
          ? `${out.ruling}\n\n${moved > 0 ? `Only ${moved.toLocaleString("en-US")} of the awarded clicks could be collected.` : "No clicks could be collected."}`
          : out.ruling;
        await tx.execute(
          sql`update court_cases set status = 'decided', verdict = ${out.verdict}, ruling = ${ruling}, decided_at = ${at(clock())}, busy_at = null,
                award_amount = ${moved}, award_from = ${moved > 0 ? award!.from : null} where id = ${caseId}`,
        );
        await tx.execute(sql`insert into court_messages (case_id, role, body, created_at) values (${caseId}, 'judge', ${ruling}, ${at(clock())})`);
        const who = out.verdict === "plaintiff" ? `${c.p_name} is right` : out.verdict === "defendant" ? `${c.d_name} is right` : "neither side wins";
        const loserName = award?.from === "plaintiff" ? c.p_name : c.d_name, winnerName = award?.from === "plaintiff" ? c.d_name : c.p_name;
        const moneyLine = moved > 0 ? ` ${moved.toLocaleString("en-US")} clicks were moved from ${loserName} to ${winnerName}.` : "";
        for (const id of [c.plaintiff_id, c.defendant_id]) await note(tx, id, `The court has ruled on "${c.title}": ${who}.${moneyLine} ${ruling}`);
      });
      return true;
    } catch (error) {
      await unlock(db, caseId);
      throw error;
    }
  }

  async function maybeFinish(caseId: string): Promise<void> {
    const c = await load(db, caseId);
    if (c && c.status === "hearing" && pDone(c) && dDone(c)) await deliberate(caseId);
  }

  async function say(playerId: string, caseId: string, raw: unknown) {
    const text = typeof raw === "string" ? Moderation.clean(raw.trim()) : "";
    if (!text) throw new HttpError("Say something to the judge first.", 400);
    if (text.length > COURT.statementMax) throw new HttpError(`Keep each statement under ${COURT.statementMax} characters.`, 400);
    await tick();
    const c0 = await load(db, caseId);
    if (!c0 || (c0.plaintiff_id !== playerId && c0.defendant_id !== playerId)) throw new HttpError("That isn't your case.", 403);
    if (c0.status !== "hearing") throw new HttpError("This case isn't in a hearing right now.", 409);
    const role = c0.plaintiff_id === playerId ? "plaintiff" : "defendant";
    if (role === "defendant" && !present(c0)) throw new HttpError("You didn't pay the fee in time, so you can't speak at this hearing.", 403);
    if (!(await lock(caseId))) throw new HttpError("The judge is still answering. Wait a moment.", 409);
    let c: CaseRow | undefined;
    try {
      // re-read under the lock, then record the statement
      c = await load(db, caseId);
      if (!c || c.status !== "hearing") throw new HttpError("This case isn't in a hearing right now.", 409);
      const used = role === "plaintiff" ? c.p_used : c.d_used;
      const rested = role === "plaintiff" ? c.p_rested : c.d_rested;
      if (rested) throw new HttpError("You've rested your case.", 409);
      if (used >= COURT.statements) throw new HttpError("You've used all your statements.", 409);
      await db.transaction(async (tx) => {
        await tx.execute(sql`insert into court_messages (case_id, role, body, created_at) values (${caseId}, ${role}, ${text}, ${at(clock())})`);
        await tx.execute(role === "plaintiff" ? sql`update court_cases set p_used = p_used + 1 where id = ${caseId}` : sql`update court_cases set d_used = d_used + 1 where id = ${caseId}`);
      });
    } catch (error) {
      await unlock(db, caseId);
      throw error;
    }
    const left = COURT.statements - ((role === "plaintiff" ? c.p_used : c.d_used) + 1);
    try {
      const lines: JudgeLine[] = (await transcriptOf(db, caseId)).map((m) => ({ role: m.role, body: m.body }));
      const reply = await judge.reply(judgeCase(c), lines, role, left);
      await db.transaction(async (tx) => {
        await tx.execute(sql`insert into court_messages (case_id, role, body, created_at) values (${caseId}, 'judge', ${reply}, ${at(clock())})`);
        await unlock(tx, caseId);
      });
    } catch (error) {
      // the judge couldn't answer: take the statement back so it isn't wasted
      await db.transaction(async (tx) => {
        await tx.execute(sql`delete from court_messages where id = (select max(id) from court_messages where case_id = ${caseId} and role = ${role})`);
        await tx.execute(role === "plaintiff" ? sql`update court_cases set p_used = p_used - 1 where id = ${caseId}` : sql`update court_cases set d_used = d_used - 1 where id = ${caseId}`);
        await unlock(tx, caseId);
      });
      throw error;
    }
    await maybeFinish(caseId);
    return { ok: true };
  }

  async function rest(playerId: string, caseId: string) {
    await tick();
    const c = await load(db, caseId);
    if (!c || (c.plaintiff_id !== playerId && c.defendant_id !== playerId)) throw new HttpError("That isn't your case.", 403);
    if (c.status !== "hearing") throw new HttpError("This case isn't in a hearing right now.", 409);
    const role = c.plaintiff_id === playerId ? "plaintiff" : "defendant";
    if (role === "defendant" && !present(c)) throw new HttpError("You didn't pay the fee in time.", 403);
    if (c.busy && clock() - Number(c.busy) < COURT.busyMs) throw new HttpError("The judge is still answering. Wait a moment.", 409);
    await db.execute(role === "plaintiff" ? sql`update court_cases set p_rested = true where id = ${caseId}` : sql`update court_cases set d_rested = true where id = ${caseId}`);
    await maybeFinish(caseId);
    return { ok: true };
  }

  // ---- time-based jobs (run lazily when someone looks) -------------------------------------------

  async function tick(): Promise<void> {
    const now = clock();
    await db.transaction(async (tx) => {
      const gone = await tx.execute<{ title: string; plaintiff_id: string; defendant_id: string }>(
        sql`update court_cases set status = 'expired'
            where status = 'approved' and plaintiff_paid_at is null and approved_at <= ${at(now - COURT.plaintiffPayMs)}
            returning title, plaintiff_id, defendant_id`,
      );
      for (const c of gone.rows) {
        await note(tx, c.plaintiff_id, `Your case "${c.title}" expired because the court fee wasn't paid in time.`);
        await note(tx, c.defendant_id, `The case against you, "${c.title}", expired. The other side never paid the court fee.`);
      }
      await startHearings(tx);
    });
    const late = await db.execute<{ id: string }>(
      sql`select id from court_cases where status = 'hearing' and hearing_at <= ${at(now - COURT.hearingMs)} order by hearing_at limit 3`,
    );
    for (const c of late.rows) {
      try { await deliberate(c.id); } catch { /* the judge is down: try again on the next look */ }
    }
  }

  // ---- what a player sees -----------------------------------------------------------------------

  async function view(playerId: string, isAdmin: boolean): Promise<CourtView> {
    await tick();
    const mineRows = (await db.execute<CaseRow>(
      sql`${SELECT} where c.plaintiff_id = ${playerId} or c.defendant_id = ${playerId} order by c.created_at desc limit 30`,
    )).rows;
    const mine: CaseView[] = [];
    for (const c of mineRows) {
      const role = c.plaintiff_id === playerId ? "plaintiff" : "defendant";
      const approved = num(c.approved);
      const status = c.status as CaseView["status"];
      const showTranscript = status === "hearing" || status === "decided";
      mine.push({
        id: c.id, title: c.title, grievance: c.grievance, role,
        plaintiff: { name: c.p_name, emoji: c.p_emoji }, defendant: { name: c.d_name, emoji: c.d_emoji },
        status, fee: num(c.fee), adminNote: c.admin_note, createdAt: Number(c.created),
        payBy: status === "approved" && approved != null ? approved + (c.p_paid ? COURT.defendantJoinMs : COURT.plaintiffPayMs) : null,
        defendantBy: approved != null ? approved + COURT.defendantJoinMs : null,
        youPaid: role === "plaintiff" ? c.p_paid != null : c.d_paid != null,
        otherPaid: role === "plaintiff" ? c.d_paid != null : c.p_paid != null,
        defendantPresent: present(c),
        hearingAt: num(c.hearing), endsAt: c.hearing ? Number(c.hearing) + COURT.hearingMs : null,
        youLeft: COURT.statements - (role === "plaintiff" ? c.p_used : c.d_used),
        otherLeft: COURT.statements - (role === "plaintiff" ? c.d_used : c.p_used),
        youRested: role === "plaintiff" ? c.p_rested : c.d_rested,
        otherRested: role === "plaintiff" ? c.d_rested : c.p_rested,
        busy: c.busy != null && clock() - Number(c.busy) < COURT.busyMs,
        verdict: c.verdict, ruling: c.ruling, decidedAt: num(c.decided),
        award: Number(c.award_amount) > 0 && c.award_from ? { amount: Number(c.award_amount), from: c.award_from } : null,
        transcript: showTranscript ? await transcriptOf(db, c.id) : [],
      });
    }
    const dock = await db.execute<{ id: string; title: string; p_name: string; p_emoji: string; d_name: string; d_emoji: string; verdict: Verdict; ruling: string; decided: string; award_amount: string; award_from: "plaintiff" | "defendant" | null }>(
      sql`select c.id, c.title, p.name as p_name, p.emoji as p_emoji, d.name as d_name, d.emoji as d_emoji, c.verdict, c.ruling, ${ms("c.decided_at")}::text as decided, c.award_amount::text as award_amount, c.award_from
          from court_cases c join players p on p.id = c.plaintiff_id join players d on d.id = c.defendant_id
          where c.status = 'decided' order by c.decided_at desc limit ${COURT.docket}`,
    );
    let pending: PendingCase[] | null = null;
    if (isAdmin) {
      const p = await db.execute<CaseRow>(sql`${SELECT} where c.status = 'pending' order by c.created_at limit 50`);
      pending = p.rows.map((c) => ({
        id: c.id, title: c.title, grievance: c.grievance, plaintiff: { name: c.p_name, emoji: c.p_emoji },
        defendant: { name: c.d_name, emoji: c.d_emoji }, createdAt: Number(c.created),
      }));
    }
    return {
      serverNow: clock(), judgeReady: options.judgeReady ?? true, mine, pending,
      docket: dock.rows.map((d) => ({
        id: d.id, title: d.title, plaintiff: { name: d.p_name, emoji: d.p_emoji }, defendant: { name: d.d_name, emoji: d.d_emoji },
        verdict: d.verdict, ruling: d.ruling, decidedAt: Number(d.decided),
        award: Number(d.award_amount) > 0 && d.award_from ? { amount: Number(d.award_amount), from: d.award_from } : null,
      })),
    };
  }

  return { file, decide, pay, say, rest, view, tick };
}
