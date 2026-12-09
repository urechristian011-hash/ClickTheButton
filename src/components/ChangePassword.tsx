"use client";

import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, KeyRound, X } from "lucide-react";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth-limits";
import type { StoredPlayer } from "@/lib/types";

type Props = {
  player: StoredPlayer;
  onClose: () => void;
  /** The server hands this device a new secret; every other device is signed out. */
  onChanged: (secret: string) => void;
};

/** A small dialog for changing the account password. */
export default function ChangePassword({ player, onClose, onChanged }: Props) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!current) return setError("Type your current password.");
    if (next.length < MIN_PASSWORD_LENGTH) return setError(`The new password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
    if (next !== again) return setError("The two new passwords don't match.");
    if (next === current) return setError("Pick a password that is different from the current one.");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ playerId: player.id, secret: player.secret, currentPassword: current, newPassword: next }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; secret?: string };
      if (!res.ok || !data.secret) {
        setError(data.error ?? "Couldn't change the password. Try again.");
      } else {
        onChanged(data.secret);
        setDone(true);
        setCurrent(""); setNext(""); setAgain("");
      }
    } catch {
      setError("Can't reach the server.");
    }
    setBusy(false);
  }

  const field = "mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Change password" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form onSubmit={(e) => void submit(e)} className="w-full max-w-sm rounded-3xl border border-white/10 bg-slate-900 p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-black text-white"><KeyRound className="h-5 w-5 text-sky-300" aria-hidden />Change password</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" aria-hidden /></button>
        </div>
        {done ? (
          <>
            <p role="status" className="mt-4 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-100">Password changed. Any other device that was signed in has been signed out.</p>
            <button type="button" onClick={onClose} className="mt-4 w-full rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-black text-white hover:bg-sky-400">Done</button>
          </>
        ) : (
          <>
            <p className="mt-2 text-xs text-slate-400">Signed in as {player.emoji} {player.name}. Changing it signs you out everywhere else.</p>
            <label className="mt-4 block text-xs font-bold text-slate-300">Current password
              <input ref={first} type={show ? "text" : "password"} value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" className={field} />
            </label>
            <label className="mt-3 block text-xs font-bold text-slate-300">New password
              <input type={show ? "text" : "password"} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" className={field} />
            </label>
            <label className="mt-3 block text-xs font-bold text-slate-300">New password again
              <input type={show ? "text" : "password"} value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" className={field} />
            </label>
            <button type="button" onClick={() => setShow((v) => !v)} className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-slate-200">
              {show ? <EyeOff className="h-3.5 w-3.5" aria-hidden /> : <Eye className="h-3.5 w-3.5" aria-hidden />}{show ? "Hide" : "Show"} passwords
            </button>
            {error ? <p role="alert" className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p> : null}
            <button type="submit" disabled={busy} className="mt-4 w-full rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-black text-white hover:bg-sky-400 disabled:opacity-60">{busy ? "Changing…" : "Change password"}</button>
          </>
        )}
      </form>
    </div>
  );
}
