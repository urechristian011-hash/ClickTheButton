"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ClipboardList, X } from "lucide-react";
import { QUESTIONS } from "@/lib/playtest/rules";
import type { Application } from "@/lib/playtest/service";
import type { StoredPlayer } from "@/lib/types";

const fmt = new Intl.NumberFormat("en-US");

export default function PlaytestAdmin({ player }: { player: StoredPlayer }) {
  const [apps, setApps] = useState<Application[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const playerRef = useRef(player);
  useEffect(() => {
    playerRef.current = player;
  });

  const call = useCallback(async (extra: Record<string, unknown> = {}) => {
    const p = playerRef.current;
    try {
      const res = await fetch("/api/admin/playtest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ playerId: p.id, secret: p.secret, ...extra }),
      });
      const data = (await res.json().catch(() => ({}))) as { applications?: Application[]; error?: string };
      if (!res.ok) return setError(data.error ?? "Couldn't load applications.");
      setError(null);
      setApps(data.applications ?? []);
    } catch {
      setError("Can't reach the server.");
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => void call(), 0);
    const timer = window.setInterval(() => void call(), 20000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [call]);

  const decide = async (id: string, action: "approve" | "deny") => {
    setBusyId(id);
    await call({ action, applicationId: id });
    setBusyId(null);
  };

  const pending = (apps ?? []).filter((a) => a.status === "pending");
  const decided = (apps ?? []).filter((a) => a.status !== "pending");

  const Card = ({ a }: { a: Application }) => (
    <li className="rounded-2xl border border-white/10 bg-black/30 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold text-white">{a.emoji} {a.name} <span className="ml-2 text-xs font-normal text-slate-400">{fmt.format(a.clicks)} clicks · applied {new Date(a.createdAt).toLocaleDateString()}</span></p>
        <div className="flex gap-2">
          {a.status !== "approved" ? (
            <button type="button" disabled={busyId === a.id} onClick={() => void decide(a.id, "approve")} className="flex items-center gap-1 rounded-full bg-emerald-500 px-3 py-1.5 text-xs font-black uppercase text-slate-950 hover:bg-emerald-400 disabled:opacity-50"><Check className="h-3.5 w-3.5" aria-hidden />Approve</button>
          ) : null}
          {a.status !== "denied" ? (
            <button type="button" disabled={busyId === a.id} onClick={() => void decide(a.id, "deny")} className="flex items-center gap-1 rounded-full bg-rose-600 px-3 py-1.5 text-xs font-black uppercase text-white hover:bg-rose-500 disabled:opacity-50"><X className="h-3.5 w-3.5" aria-hidden />{a.status === "approved" ? "Revoke" : "Deny"}</button>
          ) : null}
        </div>
      </div>
      <dl className="mt-3 grid gap-x-4 gap-y-1.5 text-xs sm:grid-cols-[auto_1fr]">
        {QUESTIONS.filter((q) => a.answers[q.id]).map((q) => (
          <div key={q.id} className="contents">
            <dt className="text-slate-400">{q.label}</dt>
            <dd className="whitespace-pre-wrap break-words text-slate-100">{a.answers[q.id]}</dd>
          </div>
        ))}
      </dl>
      {a.status !== "pending" ? <p className="mt-2 text-[11px] text-slate-500">{a.status === "approved" ? "Approved" : "Denied"} by {a.decidedBy ?? "an admin"}</p> : null}
    </li>
  );

  return (
    <section className="mt-6 rounded-3xl border border-amber-300/20 bg-white/[0.04] p-5">
      <h2 className="flex items-center gap-2 text-sm font-black uppercase tracking-[0.2em] text-amber-200">
        <ClipboardList className="h-4 w-4" aria-hidden />Admin — play-test applications
        {pending.length ? <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[10px] text-white">{pending.length} waiting</span> : null}
      </h2>
      {error ? <p className="mt-3 text-sm text-rose-300">{error}</p> : null}
      {apps === null && !error ? <p className="mt-3 text-sm text-slate-400">Loading…</p> : null}
      {apps && pending.length === 0 ? <p className="mt-3 text-sm text-slate-400">No applications waiting.</p> : null}
      <ul className="mt-3 space-y-3">{pending.map((a) => <Card key={a.id} a={a} />)}</ul>
      {decided.length ? (
        <details className="mt-4">
          <summary className="cursor-pointer text-xs font-bold uppercase tracking-wide text-slate-400">Reviewed ({decided.length})</summary>
          <ul className="mt-3 space-y-3">{decided.map((a) => <Card key={a.id} a={a} />)}</ul>
        </details>
      ) : null}
    </section>
  );
}
