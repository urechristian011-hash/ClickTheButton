"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ClipboardList, Clock, X } from "lucide-react";
import { QUESTIONS } from "@/lib/playtest/rules";
import type { PlaytestStatus } from "@/lib/playtest/rules";
import type { StoredPlayer } from "@/lib/types";

type Props = { player: StoredPlayer; status: PlaytestStatus; open: boolean; onOpen: () => void; onClose: () => void; onSubmitted: () => void };

/** The button in the header: shows where your application is. */
export function PlaytestButton({ status, onOpen, isAdmin }: { status: PlaytestStatus; onOpen: () => void; isAdmin: boolean }) {
  if (status === "approved" || isAdmin) {
    return (
      <span className="flex items-center gap-1.5 rounded-full border border-emerald-300/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
        {isAdmin && status !== "approved" ? "Play tester (admin)" : "Play tester"}
      </span>
    );
  }
  const label = status === "pending" ? "Application pending" : status === "denied" ? "Apply again" : "Apply for play testing";
  const Icon = status === "pending" ? Clock : ClipboardList;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex items-center gap-1.5 rounded-full border border-amber-300/40 bg-amber-400/15 px-3 py-2 text-xs font-bold text-amber-100 transition hover:bg-amber-400/25"
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {label}
    </button>
  );
}

export default function PlaytestApply({ player, status, open, onClose, onSubmitted }: Props) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const dialog = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    dialog.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/playtest/apply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ playerId: player.id, secret: player.secret, answers }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return setError(data.error ?? "Couldn't send your application.");
      setSent(true);
      onSubmitted();
    } catch {
      setError("Can't reach the server — check your connection.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="pt-title" className="my-6 w-full max-w-lg rounded-3xl border border-white/10 bg-slate-950 p-6 shadow-2xl outline-none">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="pt-title" className="text-xl font-black text-white">Apply for play testing</h2>
            <p className="mt-1 text-sm text-slate-400">Play testers get early access to new games. An admin reviews every application.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"><X className="h-5 w-5" aria-hidden /></button>
        </div>

        {sent ? (
          <div className="mt-6 space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-300" aria-hidden />
            <p className="font-bold text-white">Application sent!</p>
            <p className="text-sm text-slate-300">An admin will review it. This page checks for an answer on its own, so the Games tab opens up as soon as you&rsquo;re approved.</p>
            <button type="button" onClick={onClose} className="rounded-full border border-white/15 bg-white/10 px-5 py-2 text-xs font-black uppercase tracking-wide text-white hover:bg-white/20">Close</button>
          </div>
        ) : (
          <form className="mt-5 space-y-5" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            {status === "denied" ? <p className="rounded-xl border border-amber-300/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">Your last application wasn&rsquo;t approved. You&rsquo;re welcome to apply again.</p> : null}
            {status === "pending" ? <p className="rounded-xl border border-sky-300/30 bg-sky-500/10 px-3 py-2 text-sm text-sky-100">You already have an application waiting. Sending this form replaces it.</p> : null}
            {QUESTIONS.map((q) => (
              <fieldset key={q.id} className="space-y-2">
                <legend className="text-sm font-bold text-slate-100">{q.label}{q.kind === "text" && !q.required ? <span className="ml-1 font-normal text-slate-500">(optional)</span> : null}</legend>
                {q.kind === "choice" ? (
                  <div className="flex flex-wrap gap-2">
                    {q.options.map((o) => (
                      <label key={o} className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-amber-300 ${answers[q.id] === o ? "border-amber-300 bg-amber-400/20 text-amber-100" : "border-white/15 bg-white/5 text-slate-300 hover:bg-white/10"}`}>
                        <input type="radio" name={q.id} value={o} checked={answers[q.id] === o} onChange={() => setAnswers((a) => ({ ...a, [q.id]: o }))} className="sr-only" />
                        {o}
                      </label>
                    ))}
                  </div>
                ) : (
                  <textarea
                    aria-label={q.label}
                    rows={3}
                    maxLength={q.max}
                    placeholder={q.hint}
                    value={answers[q.id] ?? ""}
                    onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                    className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-300 focus:outline-none"
                  />
                )}
              </fieldset>
            ))}
            {error ? <p role="alert" className="text-sm font-semibold text-rose-300">{error}</p> : null}
            <button type="submit" disabled={busy} className="w-full rounded-full border border-amber-300/50 bg-amber-400 px-5 py-2.5 text-sm font-black uppercase tracking-wide text-slate-950 hover:bg-amber-300 disabled:opacity-50">{busy ? "Sending…" : "Send application"}</button>
          </form>
        )}
      </div>
    </div>
  );
}
