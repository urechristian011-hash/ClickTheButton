"use client";

import { useCallback, useEffect, useState } from "react";
import { Crown, Ticket, Trophy } from "lucide-react";
import { MAX_BUY, TICKET_PRICE } from "@/lib/lottery/rules";
import type { LotteryStatus } from "@/lib/lottery/service";
import type { StoredPlayer } from "@/lib/types";
import { createPollGate } from "@/lib/pollGate";
import DebtLottery from "@/components/DebtLottery";

type Props = { player: StoredPlayer | null; balance: number; onBalance: (balance: number) => void };

const fmt = new Intl.NumberFormat("en-US");

function countdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return d > 0 ? `${d}d ${h}h ${m}m` : h > 0 ? `${h}h ${m}m ${sec}s` : `${m}m ${sec}s`;
}

/** The weekly lottery: casino losses and ticket sales fill a public pot, one ticket holder wins it every Sunday. */
export default function LotteryPanel({ player, balance, onBalance }: Props) {
  const [data, setData] = useState<LotteryStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wanted, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [skew, setSkew] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/lottery${player ? `?playerId=${encodeURIComponent(player.id)}` : ""}`, { cache: "no-store" });
      const json = (await res.json()) as LotteryStatus & { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Couldn't load the lottery.");
        return;
      }
      setSkew(json.serverNow - Date.now());
      setData(json);
      setError(null);
    } catch {
      setError("Can't reach the lottery — check your connection.");
    }
  }, [player]);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const gate = createPollGate();
    const poll = window.setInterval(() => { if (gate()) void load(); }, 15_000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, [load]);

  const buy = async () => {
    if (!player || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/lottery/buy", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ playerId: player.id, secret: player.secret, quantity: qty }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; balance?: number; bought?: number };
      if (!res.ok) {
        setNote(json.error ?? "Couldn't buy tickets.");
      } else {
        if (typeof json.balance === "number") onBalance(json.balance);
        setNote(`Bought ${json.bought} ticket${json.bought === 1 ? "" : "s"}. Good luck!`);
        await load();
      }
    } catch {
      setNote("Can't reach the server.");
    } finally {
      setBusy(false);
    }
  };

  if (!data) {
    return <p className="py-10 text-center text-sm text-slate-400">{error ?? "Opening the lottery…"}</p>;
  }

  const left = data.nextDrawAt - (now + skew);
  const mine = data.you?.tickets ?? 0;
  const room = Math.max(0, MAX_BUY - mine);
  const qty = Math.min(wanted, Math.max(1, room));
  const odds = data.tickets > 0 && mine > 0 ? Math.round((mine / data.tickets) * 1000) / 10 : 0;
  const last = data.recent[0];
  const youWonLast = Boolean(player && last && last.winnerId === player.id);
  const cost = qty * TICKET_PRICE;

  return (
    <div className="space-y-5">
      {youWonLast ? (
        <div role="status" className="flex items-center gap-3 rounded-2xl border border-amber-300/60 bg-gradient-to-r from-amber-400/30 to-fuchsia-500/20 px-5 py-4 text-amber-50">
          <Crown className="h-6 w-6 shrink-0" aria-hidden />
          <p className="text-sm font-bold">You won the last draw — {fmt.format(last.prize)} clicks were added to your total. Congratulations!</p>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="rounded-3xl border border-amber-300/25 bg-gradient-to-br from-amber-500/15 via-fuchsia-500/10 to-indigo-500/10 p-6">
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-amber-300">Public pot</p>
          <p className="tabular mt-1 text-5xl font-black text-white" data-testid="pot">{fmt.format(data.pot)}</p>
          <p className="text-sm text-amber-100/80">clicks · every click lost in the casino lands here, plus every ticket sold</p>

          <div className="mt-5 grid grid-cols-3 gap-3 text-center">
            <div className="rounded-2xl bg-black/30 p-3">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Next draw</p>
              <p className="tabular mt-1 text-sm font-black text-white" data-testid="countdown">{countdown(left)}</p>
            </div>
            <div className="rounded-2xl bg-black/30 p-3">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Tickets sold</p>
              <p className="tabular mt-1 text-sm font-black text-white">{fmt.format(data.tickets)}</p>
            </div>
            <div className="rounded-2xl bg-black/30 p-3">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Players in</p>
              <p className="tabular mt-1 text-sm font-black text-white">{fmt.format(data.entrants)}</p>
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-300">
            Drawn once a week, every {new Date(data.nextDrawAt).toLocaleString(undefined, { weekday: "long", hour: "numeric", minute: "2-digit" }).replace(", ", " at ")}, your time. One ticket is picked at random and the winner takes the whole pot — the winner is shown below for everyone to see.
          </p>
        </section>

        <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-6">
          <h2 className="flex items-center gap-2 text-lg font-black text-white"><Ticket className="h-5 w-5 text-amber-300" aria-hidden />Buy tickets</h2>
          {player ? (
            <>
              <p className="mt-1 text-sm text-slate-300">{fmt.format(TICKET_PRICE)} clicks per ticket (max {MAX_BUY} per draw{room === 0 ? ", you're at the limit" : ""}) · you have <b className="text-white" data-testid="my-tickets">{fmt.format(mine)}</b> for the next draw{odds > 0 ? ` (${odds}% chance)` : ""}.</p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {[1, 5, 10, 25].filter((n) => n <= Math.max(1, room)).map((n) => (
                  <button key={n} type="button" onClick={() => setQty(n)} aria-pressed={qty === n} className={`rounded-full border px-4 py-1.5 text-sm font-bold ${qty === n ? "border-amber-300/70 bg-amber-400/25 text-white" : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"}`}>{n}</button>
                ))}
                <label className="sr-only" htmlFor="lottery-qty">Number of tickets</label>
                <input id="lottery-qty" type="number" min={1} max={Math.max(1, room)} value={qty} onChange={(e) => setQty(Math.min(Math.max(1, room), Math.max(1, Math.floor(Number(e.target.value)) || 1)))} className="w-20 rounded-full border border-white/15 bg-black/30 px-3 py-1.5 text-center text-sm font-bold text-white" />
              </div>
              <button type="button" onClick={() => void buy()} disabled={busy || room === 0 || cost > balance} className="mt-4 w-full rounded-full border border-amber-300/50 bg-gradient-to-r from-amber-400 to-orange-400 px-5 py-3 text-sm font-black text-slate-950 hover:brightness-110 disabled:opacity-50">
                {busy ? "Buying…" : `Buy ${qty} ticket${qty === 1 ? "" : "s"} for ${fmt.format(cost)} clicks`}
              </button>
              {cost > balance ? <p className="mt-2 text-xs font-bold text-rose-300">You need {fmt.format(cost - balance)} more clicks.</p> : null}
              {note ? <p role="status" className="mt-2 text-sm font-bold text-amber-100">{note}</p> : null}
            </>
          ) : (
            <p className="mt-2 text-sm text-slate-300">Log in to buy tickets. Anyone can watch the pot and the winners.</p>
          )}
        </section>
      </div>

      <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-6" data-testid="winners">
        <h2 className="flex items-center gap-2 text-lg font-black text-white"><Trophy className="h-5 w-5 text-amber-300" aria-hidden />Past winners</h2>
        {data.recent.length === 0 ? (
          <p className="mt-2 text-sm text-slate-400">No draws yet — the first winner will show up here after the next draw.</p>
        ) : (
          <ul className="mt-3 divide-y divide-white/10">
            {data.recent.map((r) => (
              <li key={r.drawAt} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                <span className="text-xl" aria-hidden>{r.winnerEmoji || "🎟️"}</span>
                <b className={`min-w-0 break-words ${player && r.winnerId === player.id ? "text-amber-200" : "text-white"}`}>{r.winnerName}{player && r.winnerId === player.id ? " (you!)" : ""}</b>
                <span className="font-black text-emerald-300">won {fmt.format(r.prize)} clicks</span>
                <span className="ml-auto text-xs text-slate-400">{new Date(r.drawAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} · {fmt.format(r.tickets)} tickets · {fmt.format(r.entrants)} players</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <DebtLottery player={player} balance={balance} onBalance={onBalance} />
    </div>
  );
}
