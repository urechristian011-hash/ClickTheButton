"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Skull, Gavel, Hand } from "lucide-react";
import { CHORES, MAX_TAKE, TAKE_AMOUNT } from "@/lib/debt/rules";
import type { DebtStatus } from "@/lib/debt/service";
import type { StoredPlayer } from "@/lib/types";
import { createPollGate } from "@/lib/pollGate";

type Props = { player: StoredPlayer | null; balance: number; onBalance: (balance: number) => void };

const fmt = new Intl.NumberFormat("en-US");
const SORRY = "I AM SORRY BIG BUTTON";

function countdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d}d ${h}h ${m}m` : h > 0 ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
}

/** The one chore: type the apology three times. */
function Apology({ onDone }: { onDone: () => void }) {
  const [text, setText] = useState("");
  const [n, setN] = useState(0);
  const submit = () => {
    if (text.trim().toUpperCase().replace(/[.!]+$/, "") === SORRY) {
      if (n + 1 >= 3) {
        setN(0);
        onDone();
      } else setN(n + 1);
      setText("");
    }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="mt-3 flex gap-2">
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="I am sorry Big Button" aria-label="Apology" className="min-w-0 flex-1 rounded-full border border-white/15 bg-black/30 px-3 py-1.5 text-sm text-white" />
      <button type="submit" className="rounded-full border border-rose-300/40 bg-rose-500/20 px-3 py-1.5 text-xs font-black text-rose-100 hover:bg-rose-500/30">Sorry ({n}/3)</button>
    </form>
  );
}

/** The negative lottery: take clicks now, risk paying everyone's share back — and community service for the broke. */
export default function DebtLottery({ player, balance, onBalance }: Props) {
  const [data, setData] = useState<DebtStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; good: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [wanted, setQty] = useState(1);
  const [now, setNow] = useState(() => Date.now());
  const [skew, setSkew] = useState(0);
  const lastBalance = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/debt${player ? `?playerId=${encodeURIComponent(player.id)}` : ""}`, { cache: "no-store" });
      const json = (await res.json()) as DebtStatus & { error?: string };
      if (!res.ok) { setError(json.error ?? "Couldn't load the Debt Lottery."); return; }
      setSkew(json.serverNow - Date.now());
      setData(json);
      setError(null);
      // a draw may have charged us while we were away: make the page's balance match the server
      if (json.you && lastBalance.current !== json.you.balance) {
        if (lastBalance.current !== null || json.you.balance < 0) onBalance(json.you.balance);
        lastBalance.current = json.you.balance;
      }
    } catch {
      setError("Can't reach the Debt Lottery — check your connection.");
    }
  }, [player, onBalance]);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const gate = createPollGate();
    const poll = window.setInterval(() => { if (gate()) void load(); }, 20_000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { window.clearTimeout(first); window.clearInterval(poll); window.clearInterval(tick); };
  }, [load]);

  const post = async (path: string, payload: Record<string, unknown>) => {
    if (!player) return null;
    const res = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ playerId: player.id, secret: player.secret, ...payload }),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: string };
    return { ok: res.ok, json };
  };

  const take = async () => {
    if (busy) return;
    setBusy(true); setNote(null); setSure(false);
    try {
      const r = await post("/api/debt/take", { quantity: qty });
      if (!r) return;
      if (!r.ok) setNote({ text: r.json.error ?? "Couldn't take the clicks.", good: false });
      else {
        const b = Number(r.json.balance);
        lastBalance.current = b;
        onBalance(b);
        setNote({ text: `+${fmt.format(Number(r.json.taken))} clicks. You now hold ${fmt.format(Number(r.json.tickets))} ticket${Number(r.json.tickets) === 1 ? "" : "s"} in the hat. Enjoy them while you can…`, good: true });
        await load();
      }
    } catch { setNote({ text: "Can't reach the server.", good: false }); } finally { setBusy(false); }
  };

  const doChore = async (id: string) => {
    try {
      const r = await post("/api/debt/chore", { chore: id });
      if (!r) return;
      if (!r.ok) setNote({ text: r.json.error ?? "That didn't count.", good: false });
      else {
        const b = Number(r.json.balance);
        lastBalance.current = b;
        onBalance(b);
        setNote({ text: `Chore done: ${fmt.format(Number(r.json.relief))} clicks of debt forgiven.${Number(r.json.debt) > 0 ? ` ${fmt.format(Number(r.json.debt))} to go.` : " You're debt-free!"}`, good: true });
        await load();
      }
    } catch { setNote({ text: "Can't reach the server.", good: false }); }
  };

  if (!data) return <p className="py-6 text-center text-sm text-slate-400">{error ?? "Loading the Debt Lottery…"}</p>;

  const left = data.nextDrawAt - (now + skew);
  const inDebt = player !== null && balance < 0;
  const debt = Math.max(0, -balance);
  const mine = data.you?.tickets ?? 0;
  const room = Math.max(0, MAX_TAKE - mine);
  const qty = Math.min(wanted, Math.max(1, room));
  const totalAfter = data.tickets + qty;
  const stakeIfIn = totalAfter * TAKE_AMOUNT;
  const oddsNow = data.tickets > 0 && mine > 0 ? Math.round((mine / data.tickets) * 1000) / 10 : 0;
  const oddsAfter = Math.round(((mine + qty) / totalAfter) * 1000) / 10;

  return (
    <div className="space-y-5 border-t border-white/10 pt-6">
      {inDebt ? (
        <section className="rounded-3xl border border-rose-400/50 bg-gradient-to-br from-rose-600/25 via-red-900/20 to-black/30 p-6">
          <h2 className="flex items-center gap-2 text-xl font-black text-rose-100"><Gavel className="h-6 w-6" aria-hidden />The Debt Collector is here</h2>
          <p className="mt-1 text-sm text-rose-50/90">
            You owe <b className="tabular text-white" data-testid="debt">{fmt.format(debt)}</b>{" "}clicks. Everything you click, win or earn pays it down first, and you can&apos;t spend a thing until you&apos;re back at zero.
            Or do some community service — apologising to the Big Button forgives {CHORES[0].relief} clicks (once every 20 seconds):
          </p>
          <div className="mt-4 grid gap-3">
            {CHORES.map((c) => (
              <div key={c.id} className="rounded-2xl border border-white/10 bg-black/25 p-4">
                <h3 className="flex items-center gap-2 text-sm font-black text-white"><Hand className="h-4 w-4 text-rose-300" aria-hidden />{c.title}</h3>
                <p className="mt-1 text-xs text-slate-300">{c.how}</p>
                <Apology onDone={() => void doChore(c.id)} />
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="rounded-3xl border border-rose-400/30 bg-gradient-to-br from-rose-600/15 via-slate-900/40 to-slate-950/40 p-6">
          <p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.3em] text-rose-300"><Skull className="h-4 w-4" aria-hidden />The Debt Lottery</p>
          <h2 className="mt-1 text-2xl font-black text-white">Take {TAKE_AMOUNT} free clicks. What could go wrong?</h2>
          <p className="mt-2 text-sm text-slate-200">
            Every {TAKE_AMOUNT} clicks you take is a ticket in the hat, and you can hold up to {MAX_TAKE} tickets per draw{room === 0 ? " (you're at the limit)" : ""}. At the next draw <b>one ticket is picked at random and its owner pays back all the clicks anybody took</b>{" "}— the whole pile.
            If that&apos;s more than they have, they go into <b className="text-rose-200">click debt</b> and have to do dumb stuff to get out. More tickets means more free clicks now and a bigger chance of paying for everyone.
          </p>
          <div className="mt-4 grid grid-cols-3 gap-3 text-center">
            <div className="rounded-2xl bg-black/30 p-3"><p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Next draw</p><p className="tabular mt-1 text-sm font-black text-white">{countdown(left)}</p></div>
            <div className="rounded-2xl bg-black/30 p-3"><p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Tickets</p><p className="tabular mt-1 text-sm font-black text-white" data-testid="takers">{fmt.format(data.tickets)}</p></div>
            <div className="rounded-2xl bg-black/30 p-3"><p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Loser pays</p><p className="tabular mt-1 text-sm font-black text-rose-200" data-testid="atstake">{fmt.format(data.atStake)}</p></div>
          </div>
          {player ? (
            <div className="mt-4">
              {mine > 0 ? (
                <p className="mb-3 rounded-xl border border-amber-300/40 bg-amber-400/10 px-4 py-3 text-sm font-bold text-amber-100" data-testid="mine">
                  You hold {fmt.format(mine)} ticket{mine === 1 ? "" : "s"} in the hat{oddsNow > 0 ? ` (${oddsNow}% chance you pay)` : ""}. Fingers crossed.
                </p>
              ) : null}
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {[1, 5, 10, 25].filter((n) => n <= Math.max(1, room)).map((n) => (
                  <button key={n} type="button" onClick={() => { setQty(n); setSure(false); }} aria-pressed={qty === n} className={`rounded-full border px-4 py-1.5 text-sm font-bold ${qty === n ? "border-rose-300/70 bg-rose-500/25 text-white" : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"}`}>{n}</button>
                ))}
                <label className="sr-only" htmlFor="debt-qty">Number of tickets</label>
                <input id="debt-qty" type="number" min={1} max={Math.max(1, room)} value={qty} onChange={(e) => { setQty(Math.min(Math.max(1, room), Math.max(1, Math.floor(Number(e.target.value)) || 1))); setSure(false); }} className="w-20 rounded-full border border-white/15 bg-black/30 px-3 py-1.5 text-center text-sm font-bold text-white" />
              </div>
              {sure ? (
                <div className="rounded-xl border border-rose-300/50 bg-rose-500/10 p-4">
                  <p className="text-sm font-bold text-rose-100">
                    You&apos;ll get {fmt.format(qty * TAKE_AMOUNT)} clicks now. If one of your tickets is drawn (about {oddsAfter}% chance) you pay up to {fmt.format(stakeIfIn)} clicks — even if that puts you in debt. Really take them?
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button type="button" onClick={() => void take()} disabled={busy} className="rounded-full bg-rose-500 px-4 py-2 text-xs font-black uppercase tracking-wide text-white hover:bg-rose-400 disabled:opacity-50">Yes, give me the clicks</button>
                    <button type="button" onClick={() => setSure(false)} className="rounded-full border border-white/15 px-4 py-2 text-xs font-bold text-slate-200 hover:bg-white/10">Nope</button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => setSure(true)} disabled={busy || room === 0 || !(data.you?.canTake ?? false)} className="w-full rounded-full border border-rose-300/50 bg-gradient-to-r from-rose-500 to-orange-500 px-5 py-3 text-sm font-black text-white hover:brightness-110 disabled:opacity-50">
                  Take {qty} ticket{qty === 1 ? "" : "s"} ({fmt.format(qty * TAKE_AMOUNT)} clicks)
                </button>
              )}
              {data.you?.why ? <p className="mt-2 text-xs font-bold text-slate-400">{data.you.why}</p> : null}
              {note ? <p role="status" className={`mt-2 text-sm font-bold ${note.good ? "text-emerald-200" : "text-rose-200"}`}>{note.text}</p> : null}
            </div>
          ) : (
            <p className="mt-4 text-sm text-slate-300">Log in to take clicks (and risk it).</p>
          )}
        </section>

        <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-6" data-testid="losers">
          <h2 className="flex items-center gap-2 text-lg font-black text-white"><Skull className="h-5 w-5 text-rose-300" aria-hidden />Hall of shame</h2>
          {data.recent.length === 0 ? (
            <p className="mt-2 text-sm text-slate-400">Nobody has drawn the short straw yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-white/10">
              {data.recent.map((r) => (
                <li key={r.drawAt} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                  <span className="text-xl" aria-hidden>{r.loserEmoji || "🤡"}</span>
                  <b className="min-w-0 break-words text-white">{r.loserName}{player && r.loserName === player.name ? " (you!)" : ""}</b>
                  <span className="font-black text-rose-300">paid {fmt.format(r.owed)}</span>
                  <span className="ml-auto text-xs text-slate-400">{new Date(r.drawAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {r.takers} tickets{r.balanceAfter < 0 ? ` · went ${fmt.format(-r.balanceAfter)} into debt` : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
