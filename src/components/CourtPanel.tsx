"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Gavel, Scale } from "lucide-react";
import { COURT } from "@/lib/court/rules";
import type { CaseView, CourtView, DocketEntry, PendingCase } from "@/lib/court/service";
import type { StoredPlayer } from "@/lib/types";

type Props = { player: StoredPlayer | null; isAdmin: boolean; balance: number; onBalance: (balance: number) => void };

const fmt = new Intl.NumberFormat("en-US");
const when = (ms: number) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(ms);
function span(ms: number): string {
  if (ms <= 0) return "now";
  const m = Math.floor(ms / 60000), h = Math.floor(m / 60);
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : h > 0 ? `${h}h ${m % 60}m` : `${m}m`;
}

async function post<T>(url: string, player: StoredPlayer, extra: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", body: JSON.stringify({ playerId: player.id, secret: player.secret, ...extra }) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

const STATUS: Record<CaseView["status"], { label: string; cls: string }> = {
  pending: { label: "Waiting for an admin", cls: "bg-slate-500/25 text-slate-200" },
  rejected: { label: "Not accepted", cls: "bg-rose-500/25 text-rose-200" },
  approved: { label: "Fee due", cls: "bg-amber-500/25 text-amber-100" },
  hearing: { label: "In session", cls: "bg-indigo-500/30 text-indigo-100" },
  decided: { label: "Decided", cls: "bg-emerald-500/25 text-emerald-200" },
  expired: { label: "Expired", cls: "bg-slate-500/25 text-slate-300" },
};

function awardText(c: { award: CaseView["award"]; plaintiff: { name: string }; defendant: { name: string } }): string | null {
  if (!c.award) return null;
  const from = c.award.from === "plaintiff" ? c.plaintiff.name : c.defendant.name;
  const to = c.award.from === "plaintiff" ? c.defendant.name : c.plaintiff.name;
  return `${fmt.format(c.award.amount)} clicks paid by ${from} to ${to}`;
}

function verdictText(c: { verdict: CaseView["verdict"]; plaintiff: { name: string }; defendant: { name: string } }): string {
  return c.verdict === "plaintiff" ? `${c.plaintiff.name} is right` : c.verdict === "defendant" ? `${c.defendant.name} is right` : "Neither side wins";
}

function Hearing({ c, player, now, onChange, onError }: { c: CaseView; player: StoredPlayer; now: number; onChange: () => Promise<void>; onError: (m: string | null) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [c.transcript.length]);
  const speaker = (role: string) => role === "judge" ? "Judge Button" : role === "plaintiff" ? c.plaintiff.name : c.defendant.name;
  const canSpeak = c.status === "hearing" && c.youLeft > 0 && !c.youRested && (c.role === "plaintiff" || c.defendantPresent);
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true); onError(null);
    try { await post("/api/court/say", player, { caseId: c.id, text }); setText(""); } catch (e) { onError(e instanceof Error ? e.message : "Something went wrong."); }
    setBusy(false); await onChange();
  };
  const rest = async () => {
    setBusy(true); onError(null);
    try { await post("/api/court/rest", player, { caseId: c.id }); } catch (e) { onError(e instanceof Error ? e.message : "Something went wrong."); }
    setBusy(false); await onChange();
  };
  return (
    <div className="mt-3">
      <div className="max-h-80 space-y-2 overflow-y-auto rounded-xl border border-white/10 bg-black/25 p-3" aria-live="polite">
        {c.transcript.length === 0 ? <p className="text-sm text-slate-400">The court is waiting to hear from you.</p> : null}
        {c.transcript.map((m) => (
          <div key={m.id} className={`rounded-lg px-3 py-2 text-sm ${m.role === "judge" ? "border border-amber-300/30 bg-amber-500/10 text-amber-50" : m.role === c.role ? "ml-8 bg-indigo-500/20 text-slate-100" : "mr-8 bg-white/10 text-slate-100"}`}>
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{m.role === "judge" ? "⚖️ " : ""}{speaker(m.role)}{m.role === c.role ? " (you)" : ""}</p>
            <p className="whitespace-pre-wrap break-words">{m.body}</p>
          </div>
        ))}
        {busy ? <p className="text-xs italic text-amber-200">The judge is thinking…</p> : null}
        <div ref={end} />
      </div>
      {c.status === "hearing" ? (
        <>
          <p className="mt-2 text-xs text-slate-400">
            You have {c.youLeft} statement{c.youLeft === 1 ? "" : "s"} left{c.youRested ? " (you rested your case)" : ""}. {c.role === "plaintiff" ? c.defendant.name : c.plaintiff.name} has {c.defendantPresent || c.role === "defendant" ? c.otherLeft : 0}{c.otherRested ? " and has rested" : ""}.
            {c.role === "plaintiff" && !c.defendantPresent ? " The defendant didn't pay the fee, so only you are heard." : ""} The judge rules when both sides are done{c.endsAt ? ` or by ${when(c.endsAt)} (${span(c.endsAt - now)} left)` : ""}.
          </p>
          {canSpeak ? (
            <div className="mt-2">
              <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, COURT.statementMax))} rows={3} disabled={busy} placeholder="Make your case. Facts, proof and fairness work; flattery and orders don't." className="w-full rounded-xl border border-white/15 bg-white/5 p-3 text-sm text-white placeholder:text-slate-500 focus:border-indigo-300/60 focus:outline-none" />
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void send()} disabled={busy || !text.trim()} className="rounded-full bg-indigo-500 px-5 py-1.5 text-xs font-black uppercase tracking-wide text-white hover:bg-indigo-400 disabled:opacity-50">Say it to the judge</button>
                <button type="button" onClick={() => void rest()} disabled={busy} className="rounded-full border border-white/15 px-4 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10 disabled:opacity-50">I rest my case</button>
                <span className="ml-auto text-[11px] tabular text-slate-500">{text.length}/{COURT.statementMax}</span>
              </div>
            </div>
          ) : c.youLeft === 0 || c.youRested ? <p className="mt-2 text-sm text-slate-300">You&apos;re done. Waiting for the other side or the judge.</p> : null}
        </>
      ) : null}
    </div>
  );
}

function Case({ c, player, now, onChange, onBalance }: { c: CaseView; player: StoredPlayer; now: number; onChange: () => Promise<void>; onBalance: (b: number) => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const other = c.role === "plaintiff" ? c.defendant : c.plaintiff;
  const st = STATUS[c.status];
  const pay = async () => {
    setPaying(true); setErr(null);
    try { const r = await post<{ balance: number }>("/api/court/pay", player, { caseId: c.id }); onBalance(r.balance); } catch (e) { setErr(e instanceof Error ? e.message : "Something went wrong."); }
    setPaying(false); await onChange();
  };
  const feeText = c.fee === 0 ? "free" : `${fmt.format(c.fee ?? 0)} clicks`;
  return (
    <article className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-black text-white">{c.title}</h4>
        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${st.cls}`}>{st.label}</span>
        <span className="ml-auto text-xs text-slate-400">{c.role === "plaintiff" ? "You filed against" : "Filed against you by"} {other.emoji} {other.name}</span>
      </div>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-300">{c.grievance}</p>
      {c.adminNote ? <p className="mt-2 text-xs text-slate-400">Admin note: {c.adminNote}</p> : null}
      {c.status === "approved" ? (
        <div className="mt-3 rounded-xl border border-amber-300/25 bg-amber-500/10 p-3 text-sm text-amber-50">
          <p>Court fee: <b>{feeText}</b> each. {c.youPaid ? "You've paid." : c.role === "defendant" && !c.otherPaid ? "The plaintiff has to pay first." : ""}</p>
          {!c.youPaid && (c.role === "plaintiff" || c.otherPaid) ? (
            <button type="button" onClick={() => void pay()} disabled={paying} className="mt-2 rounded-full bg-amber-400 px-5 py-1.5 text-xs font-black uppercase tracking-wide text-slate-900 hover:bg-amber-300 disabled:opacity-50">Pay {feeText === "free" ? "(free)" : feeText} and {c.role === "plaintiff" ? "start" : "join"}</button>
          ) : null}
          <p className="mt-2 text-xs text-amber-100/80">
            {c.role === "plaintiff" ? (c.youPaid ? `Waiting for ${c.defendant.name} to pay. If they don't by ${c.defendantBy ? when(c.defendantBy) : "the deadline"}, you'll be heard alone.` : `Pay by ${c.payBy ? when(c.payBy) : "the deadline"} (${c.payBy ? span(c.payBy - now) : ""} left) or the case expires.`)
              : `Pay by ${c.defendantBy ? when(c.defendantBy) : "the deadline"} (${c.defendantBy ? span(c.defendantBy - now) : ""} left) to argue your side; otherwise the judge hears only ${c.plaintiff.name}.`}
          </p>
        </div>
      ) : null}
      {c.status === "hearing" || c.status === "decided" ? (
        c.status === "decided" ? (
          <>
            <div className="mt-3 rounded-xl border border-emerald-300/30 bg-emerald-500/10 p-3">
              <p className="flex items-center gap-2 text-sm font-black text-emerald-100"><Gavel className="h-4 w-4" aria-hidden />Ruling: {verdictText(c)}</p>
              {awardText(c) ? <p className="mt-1 text-xs font-black text-amber-200">💰 {awardText(c)}</p> : null}
              <p className="mt-1 whitespace-pre-wrap text-sm text-emerald-50">{c.ruling}</p>
            </div>
            <details className="mt-2"><summary className="cursor-pointer text-xs text-slate-400">Show the hearing</summary><Hearing c={c} player={player} now={now} onChange={onChange} onError={setErr} /></details>
          </>
        ) : <Hearing c={c} player={player} now={now} onChange={onChange} onError={setErr} />
      ) : null}
      {err ? <p role="alert" className="mt-2 text-sm text-rose-300">{err}</p> : null}
    </article>
  );
}

function Pending({ c, player, onDone }: { c: PendingCase; player: StoredPlayer; onDone: () => Promise<void> }) {
  const [fee, setFee] = useState("100");
  const [maxAward, setMaxAward] = useState("5000");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async (approve: boolean) => {
    setBusy(true); setErr(null);
    try { await post("/api/admin/court", player, { caseId: c.id, approve, fee: Number(fee), maxAward: Number(maxAward || 0), note }); await onDone(); } catch (e) { setErr(e instanceof Error ? e.message : "Something went wrong."); }
    setBusy(false);
  };
  return (
    <article className="rounded-2xl border border-amber-300/25 bg-amber-500/5 p-4">
      <h4 className="font-black text-white">{c.title}</h4>
      <p className="text-xs text-slate-400">{c.plaintiff.emoji} {c.plaintiff.name} v. {c.defendant.emoji} {c.defendant.name} · filed {when(c.createdAt)}</p>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-200">{c.grievance}</p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-xs text-slate-300">Fee (each side, clicks)<input value={fee} onChange={(e) => setFee(e.target.value.replace(/[^\d]/g, ""))} inputMode="numeric" className="mt-1 block w-36 rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-sm text-white" /></label>
        <label className="text-xs text-slate-300">Max award (clicks the judge may move; 0 = none)<input value={maxAward} onChange={(e) => setMaxAward(e.target.value.replace(/[^\d]/g, ""))} inputMode="numeric" className="mt-1 block w-36 rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-sm text-white" /></label>
        <label className="min-w-40 flex-1 text-xs text-slate-300">Note to the parties (optional)<input value={note} onChange={(e) => setNote(e.target.value.slice(0, 300))} className="mt-1 block w-full rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-sm text-white" /></label>
        <button type="button" disabled={busy || !fee} onClick={() => void go(true)} className="rounded-full bg-emerald-500 px-4 py-1.5 text-xs font-black uppercase tracking-wide text-white hover:bg-emerald-400 disabled:opacity-50">Approve</button>
        <button type="button" disabled={busy} onClick={() => void go(false)} className="rounded-full border border-rose-300/40 px-4 py-1.5 text-xs font-bold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50">Reject</button>
      </div>
      {err ? <p role="alert" className="mt-2 text-sm text-rose-300">{err}</p> : null}
    </article>
  );
}

export default function CourtPanel({ player, isAdmin, onBalance }: Props) {
  const [view, setView] = useState<CourtView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [form, setForm] = useState({ against: "", title: "", grievance: "" });
  const [filing, setFiling] = useState(false);
  const [filed, setFiled] = useState(false);
  const playerRef = useRef(player);
  useEffect(() => { playerRef.current = player; }, [player]);

  const load = useCallback(async () => {
    const p = playerRef.current;
    if (!p) return;
    try { setView(await post<CourtView>("/api/court", p)); setError(null); } catch (e) { setError(e instanceof Error ? e.message : "Couldn't load the court."); }
  }, []);
  const active = !!view?.mine.some((c) => c.status === "hearing");
  useEffect(() => {
    void load();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, active ? 5000 : 15000);
    return () => window.clearInterval(t);
  }, [load, active]);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);

  const submit = async () => {
    if (!player) return;
    setFiling(true); setError(null); setFiled(false);
    try { await post("/api/court/file", player, form); setForm({ against: "", title: "", grievance: "" }); setFiled(true); await load(); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong."); }
    setFiling(false);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-amber-300/30 bg-gradient-to-br from-amber-500/15 via-slate-500/10 to-indigo-500/15 p-6">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-200">Small claims</p>
        <h2 className="mt-1 flex items-center gap-2 text-3xl font-black text-white"><Scale className="h-7 w-7 text-amber-300" aria-hidden />Big Button Court</h2>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-slate-200">
          <li>File a grievance against another player.</li>
          <li>An admin reads it and either accepts it, setting a court fee, or turns it away.</li>
          <li>Both sides pay the fee (the plaintiff within 72 hours, the defendant within 48). Fees are spent for good.</li>
          <li>Judge Button, the court&apos;s own judge, hears you both. Each side gets {COURT.statements} statements to convince it. It rewards proof (screenshots, logs, witnesses), specifics (what, when, how much) and clear reasoning, and it marks you down for admitting fault, repeating yourself, flattery, threats, insults and trying to give it orders.</li>
          <li>When both sides are done (or after 24 hours) the judge rules, and the ruling goes on the public docket. The judge may also order clicks to be paid, up to the admin&apos;s limit for your case.</li>
        </ol>
        <p className="mt-3 text-xs text-slate-400">The judge only knows what you tell it, and it judges by keywords and detail, so it can get things wrong. If the admin allowed it for your case, the judge can order the loser to pay clicks to the winner: it depends on the offence (cheating, harassment, deception, a broken promise, threats, admitting fault), it never takes more than half of what the loser has, and never more than the admin&apos;s limit.</p>
        {view && !view.judgeReady && isAdmin ? <p className="mt-2 text-sm text-amber-200">The AI judge is switched on (COURT_JUDGE=ai) but AI_GATEWAY_API_KEY is missing, so hearings can&apos;t run.</p> : null}
      </section>

      {!player ? <p className="text-sm text-slate-300">Log in to use the court.</p> : (
        <>
          {isAdmin && view?.pending ? (
            <section className="space-y-3">
              <h3 className="text-lg font-black text-white">Waiting for approval ({view.pending.length})</h3>
              {view.pending.length === 0 ? <p className="text-sm text-slate-400">Nothing waiting.</p> : view.pending.map((c) => <Pending key={c.id} c={c} player={player} onDone={load} />)}
            </section>
          ) : null}

          <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-5">
            <h3 className="text-lg font-black text-white">File a grievance</h3>
            <div className="mt-3 grid gap-3">
              <input value={form.against} onChange={(e) => setForm({ ...form, against: e.target.value.slice(0, 40) })} placeholder="Username of the player you're filing against" className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500" />
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value.slice(0, COURT.titleMax) })} placeholder="Short title" className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500" />
              <textarea value={form.grievance} onChange={(e) => setForm({ ...form, grievance: e.target.value.slice(0, COURT.grievanceMax) })} rows={4} placeholder="What happened, and why is it unfair?" className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500" />
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => void submit()} disabled={filing} className="rounded-full bg-amber-400 px-6 py-2 text-sm font-black uppercase tracking-wide text-slate-900 hover:bg-amber-300 disabled:opacity-50">File it</button>
                <span className="text-xs tabular text-slate-500">{form.grievance.length}/{COURT.grievanceMax}</span>
                {filed ? <span className="text-sm text-emerald-300">Filed. An admin will look at it.</span> : null}
              </div>
            </div>
            {error ? <p role="alert" className="mt-3 text-sm text-rose-300">{error}</p> : null}
          </section>

          <section className="space-y-3">
            <h3 className="text-lg font-black text-white">Your cases</h3>
            {view && view.mine.length === 0 ? <p className="text-sm text-slate-400">You aren&apos;t in any cases.</p> : null}
            {view?.mine.map((c) => <Case key={c.id} c={c} player={player} now={now} onChange={load} onBalance={onBalance} />)}
          </section>
        </>
      )}

      <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-5">
        <h3 className="flex items-center gap-2 text-lg font-black text-white"><Gavel className="h-5 w-5 text-amber-300" aria-hidden />Public docket</h3>
        <p className="mt-1 text-xs text-slate-400">Recent rulings.</p>
        {view && view.docket.length > 0 ? (
          <ul className="mt-3 space-y-3">
            {view.docket.map((d: DocketEntry) => (
              <li key={d.id} className="rounded-xl border border-white/10 p-3">
                <p className="text-sm font-bold text-white">{d.title}</p>
                <p className="text-xs text-slate-400">{d.plaintiff.emoji} {d.plaintiff.name} v. {d.defendant.emoji} {d.defendant.name} · {when(d.decidedAt)}</p>
                <p className="mt-1 text-sm font-black text-amber-200">{verdictText(d)}</p>
                {awardText(d) ? <p className="text-xs font-bold text-amber-100">💰 {awardText(d)}</p> : null}
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-300">{d.ruling}</p>
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 text-sm text-slate-400">No rulings yet.</p>}
      </section>
    </div>
  );
}
