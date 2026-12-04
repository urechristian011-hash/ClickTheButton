"use client";

import { useEffect, useRef, useState } from "react";
import { Gift, X } from "lucide-react";
import { MAX_NOTE_LENGTH, MIN_SEND } from "@/lib/transfers/rules";
import type { TransferRow } from "@/lib/transfers/service";
import type { StoredPlayer } from "@/lib/types";

const fmt = new Intl.NumberFormat("en-US");

type Props = {
  player: StoredPlayer;
  balance: number;
  /** Name to start with (from a leaderboard row). */
  initialTo: string;
  open: boolean;
  onClose: () => void;
  onBalance: (balance: number) => void;
};

async function post(path: string, player: StoredPlayer, extra: Record<string, unknown> = {}) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({ playerId: player.id, secret: player.secret, ...extra }),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: string };
  return { ok: res.ok, data };
}

/** The "send clicks" window: pick a player, an amount and an optional note. */
export default function SendClicks({ player, balance, initialTo, open, onClose, onBalance }: Props) {
  const [to, setTo] = useState(initialTo);
  const [amount, setAmount] = useState(100);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; good: boolean } | null>(null);
  const [recent, setRecent] = useState<TransferRow[]>([]);
  const dialog = useRef<HTMLDivElement | null>(null);

  const loadHistory = async () => {
    const { ok, data } = await post("/api/transfers/history", player);
    if (ok) {
      setRecent((data.transfers as TransferRow[]) ?? []);
    }
  };

  // Keep the latest player/onClose in refs: the parent re-renders constantly (clicks, polling) and hands us new
  // function/object identities each time. If the effect below depended on them it would re-run and steal focus
  // from whatever box you were typing in.
  const playerRef = useRef(player);
  const closeRef = useRef(onClose);
  useEffect(() => {
    playerRef.current = player;
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    dialog.current?.focus();
    const first = window.setTimeout(() => {
      void (async () => {
        const { ok, data } = await post("/api/transfers/history", playerRef.current);
        if (ok) {
          setRecent((data.transfers as TransferRow[]) ?? []);
        }
      })();
    }, 0);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(first);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!open) return null;

  const max = Math.max(0, balance);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setStatus(null);
    const { ok, data } = await post("/api/transfers/send", player, { to, amount, note }).catch(() => ({ ok: false, data: { error: "Can't reach the server." } as Record<string, unknown> & { error?: string } }));
    setBusy(false);
    if (!ok) {
      setStatus({ text: data.error ?? "Couldn't send.", good: false });
      return;
    }
    onBalance(Number(data.balance));
    const target = data.to as { name: string } | undefined;
    setStatus({ text: `Sent ${fmt.format(Number(data.sent))} clicks to ${target?.name ?? "them"}!`, good: true });
    setNote("");
    void loadHistory();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="send-title" className="my-6 w-full max-w-md rounded-3xl border border-white/10 bg-slate-950 p-6 shadow-2xl outline-none">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="send-title" className="flex items-center gap-2 text-xl font-black text-white"><Gift className="h-5 w-5 text-pink-300" aria-hidden />Send clicks</h2>
            <p className="mt-1 text-xs text-slate-400">Give clicks to another player. They come out of your total and go straight into theirs.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-slate-300 hover:bg-white/10"><X className="h-4 w-4" /></button>
        </div>

        <form onSubmit={(e) => void send(e)} className="mt-4 space-y-3">
          <label className="block text-xs font-bold text-slate-300">
            Player name
            <input value={to} onChange={(e) => setTo(e.target.value)} maxLength={40} autoComplete="off" placeholder="Their exact name" className="mt-1 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-pink-300/60" />
          </label>
          <label className="block text-xs font-bold text-slate-300">
            Clicks to send
            <input type="number" min={MIN_SEND} value={amount} onChange={(e) => setAmount(Math.floor(Number(e.target.value)) || 0)} className="mt-1 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-pink-300/60" />
          </label>
          <div className="flex flex-wrap gap-2">
            {[50, 100, 500, 1000].map((n) => (
              <button key={n} type="button" onClick={() => setAmount(n)} className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-bold text-slate-200 hover:bg-white/10">{fmt.format(n)}</button>
            ))}
          </div>
          <label className="block text-xs font-bold text-slate-300">
            Note (optional)
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={MAX_NOTE_LENGTH} placeholder="Good luck!" className="mt-1 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-pink-300/60" />
          </label>
          <p className="text-[11px] text-slate-400">
            At least {fmt.format(MIN_SEND)} per gift, no upper limit · you have {fmt.format(balance)}.
          </p>
          <button type="submit" disabled={busy || !to.trim() || amount < MIN_SEND || amount > max} className="w-full rounded-full border border-pink-300/50 bg-gradient-to-r from-pink-400 to-fuchsia-400 px-5 py-3 text-sm font-black text-slate-950 hover:brightness-110 disabled:opacity-50">
            {busy ? "Sending…" : `Send ${fmt.format(Math.max(0, amount))} clicks`}
          </button>
          {amount > max && amount >= MIN_SEND ? <p className="text-xs font-bold text-rose-300">The most you can send right now is {fmt.format(Math.max(0, max))}.</p> : null}
          {status ? <p role={status.good ? "status" : "alert"} className={`text-sm font-bold ${status.good ? "text-emerald-300" : "text-rose-300"}`}>{status.text}</p> : null}
        </form>

        {recent.length > 0 ? (
          <div className="mt-5 border-t border-white/10 pt-3">
            <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.3em] text-slate-500">Recent</p>
            <ul className="max-h-40 space-y-1 overflow-y-auto text-xs text-slate-300">
              {recent.slice(0, 8).map((r) => (
                <li key={r.id}>
                  {r.direction === "sent" ? "You sent" : `${r.emoji} ${r.other} sent you`} <b className="text-white">{fmt.format(r.amount)}</b>{r.direction === "sent" ? ` to ${r.emoji} ${r.other}` : ""}{r.note ? ` — “${r.note}”` : ""}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
