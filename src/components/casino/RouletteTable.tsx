"use client";

import { useState } from "react";
import { fmtLimit } from "@/lib/casino/limits";
import type { CasinoAction, RouletteView } from "@/lib/casino/views";
import { Btn, ChipPicker, PhasePill, Stake, Who, fmt, secondsLeft, signed } from "./shared";

type Props = { view: RouletteView; now: number; balance: number; act: (a: CasinoAction) => Promise<boolean> };

const WHEEL_ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const STEP = 360 / WHEEL_ORDER.length;
const colorOf = (n: number) => (n === 0 ? "green" : RED_NUMBERS.has(n) ? "red" : "black");
const FILL = { green: "#15803d", red: "#dc2626", black: "#111827" } as const;

function polar(r: number, deg: number): [number, number] {
  const a = ((deg - 90) * Math.PI) / 180;
  return [100 + r * Math.cos(a), 100 + r * Math.sin(a)];
}

/** The wheel: a pointer at the top; the wheel spins so the winning pocket stops under it. */
function Wheel({ result, phase }: { result: number | null; phase: RouletteView["phase"] }) {
  const idx = result === null ? 0 : WHEEL_ORDER.indexOf(result);
  const settled = phase !== "betting" && result !== null;
  const rotation = settled ? -(idx * STEP) - 360 * 6 : 0;
  return (
    <svg viewBox="0 0 200 200" className="mx-auto w-full max-w-[250px]" role="img" aria-label={result === null ? "Roulette wheel" : `Roulette wheel, ball on ${result}`}>
      <circle cx="100" cy="100" r="98" fill="#4a2410" />
      <circle cx="100" cy="100" r="92" fill="#8a5a2b" />
      <g style={{ transform: `rotate(${rotation}deg)`, transformOrigin: "100px 100px", transition: settled && phase === "spinning" ? "transform 5.6s cubic-bezier(0.12, 0.6, 0.15, 1)" : "none" }}>
        {WHEEL_ORDER.map((n, i) => {
          const a0 = i * STEP - STEP / 2;
          const a1 = a0 + STEP;
          const [x0, y0] = polar(88, a0);
          const [x1, y1] = polar(88, a1);
          const [x2, y2] = polar(58, a1);
          const [x3, y3] = polar(58, a0);
          const [tx, ty] = polar(76, i * STEP);
          return (
            <g key={n}>
              <path d={`M${x0},${y0} A88,88 0 0 1 ${x1},${y1} L${x2},${y2} A58,58 0 0 0 ${x3},${y3} Z`} fill={FILL[colorOf(n)]} stroke="#f5d68a" strokeWidth="0.4" />
              <text x={tx} y={ty} fill="#fff" fontSize="7" fontWeight="700" textAnchor="middle" dominantBaseline="middle" transform={`rotate(${i * STEP} ${tx} ${ty})`}>{n}</text>
            </g>
          );
        })}
        <circle cx="100" cy="100" r="56" fill="#5b3a1a" />
        <circle cx="100" cy="100" r="40" fill="#7c4d1f" />
        <path d="M100 66 L106 100 L100 134 L94 100 Z M66 100 L100 94 L134 100 L100 106 Z" fill="#d6a032" />
        <circle cx="100" cy="100" r="7" fill="#f5d68a" />
      </g>
      <path d="M100 6 L94 -4 L106 -4 Z" fill="#fef3c7" transform="translate(0 10)" />
      <circle cx="100" cy="14" r="4" fill="#fff" stroke="#9ca3af" strokeWidth="0.8" />
    </svg>
  );
}

function Cell({ label, bet, onClick, className = "", disabled }: { label: React.ReactNode; bet?: number; onClick: () => void; className?: string; disabled: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`relative flex h-10 items-center justify-center rounded-md border border-white/15 text-xs font-black text-white transition enabled:hover:brightness-125 disabled:cursor-not-allowed ${className}`}>
      {label}
      {bet ? <span className="absolute -right-1 -top-2 z-10"><Stake amount={bet} /></span> : null}
    </button>
  );
}

export default function RouletteTable({ view, now, balance, act }: Props) {
  const [chip, setChip] = useState(25);
  const left = secondsLeft(view.endsAt, now);
  const betting = view.phase === "betting";
  const place = (kind: string, n?: number) => void act({ type: "bet", kind, n, amount: chip });
  const on = (key: string) => view.yourBets[key];
  const cellColor = (n: number) => (colorOf(n) === "red" ? "bg-rose-600" : "bg-slate-900");
  const rows = [3, 2, 1].map((r) => Array.from({ length: 12 }, (_, c) => c * 3 + r));
  const label = betting ? "Place your bets" : view.phase === "spinning" ? "No more bets" : view.result !== null ? `${view.result} ${colorOf(view.result)}` : "Result";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PhasePill label={label} seconds={left} tone={betting ? "teal" : "amber"} />
        <p className="text-xs text-slate-400">
          {view.humans} player{view.humans === 1 ? "" : "s"} + {view.bots} bots · min {fmt.format(view.limits.minBet)}, {fmtLimit(view.limits.maxStake)} max per spin
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <div className="h-fit min-w-0 rounded-[2rem] border-[10px] border-[#4a2410] bg-[#0f6b34] p-4 shadow-xl shadow-black/40">
          <Wheel result={view.result} phase={view.phase} />
          <div className="mt-3 flex flex-wrap justify-center gap-1">
            {view.history.length === 0 ? <span className="text-xs text-white/50">No spins yet</span> : null}
            {view.history.slice(0, 12).map((n, i) => (
              <span key={i} className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-black text-white ${colorOf(n) === "red" ? "bg-rose-600" : colorOf(n) === "green" ? "bg-emerald-700" : "bg-slate-900"}`}>{n}</span>
            ))}
          </div>
          {view.phase === "result" && (view as { note?: string }).note ? <p className="mt-2 text-center font-mono text-xs text-slate-500">{(view as { note?: string }).note}</p> : null}
          {view.phase === "result" && view.yourPayout !== null && view.yourStake + 0 >= 0 ? (
            <p className="mt-2 text-center text-sm font-black text-amber-200">Paid out {fmt.format(view.yourPayout)}</p>
          ) : null}
        </div>
        <div className="min-w-0 rounded-[2rem] border-[10px] border-[#4a2410] bg-[radial-gradient(ellipse_at_center,#16a34a_0%,#0f6b34_100%)] p-4 shadow-xl shadow-black/40">
          <div className="overflow-x-auto pb-1">
            <div className="grid min-w-[560px] grid-cols-[2.5rem_1fr] gap-1.5">
              <Cell label="0" bet={on("straight:0")} disabled={!betting} onClick={() => place("straight", 0)} className="row-span-1 h-full min-h-[8rem] bg-emerald-700" />
              <div className="space-y-1.5">
                {rows.map((row, ri) => (
                  <div key={ri} className="grid grid-cols-12 gap-1">
                    {row.map((n) => <Cell key={n} label={n} bet={on(`straight:${n}`)} disabled={!betting} onClick={() => place("straight", n)} className={cellColor(n)} />)}
                  </div>
                ))}
                <div className="grid grid-cols-3 gap-1">
                  {[1, 2, 3].map((d) => <Cell key={d} label={`${d === 1 ? "1st" : d === 2 ? "2nd" : "3rd"} 12 (2:1)`} bet={on(`dozen:${d}`)} disabled={!betting} onClick={() => place("dozen", d)} className="bg-emerald-600/70" />)}
                </div>
                <div className="grid grid-cols-6 gap-1">
                  <Cell label="1–18" bet={on("low")} disabled={!betting} onClick={() => place("low")} className="bg-emerald-600/70" />
                  <Cell label="Even" bet={on("even")} disabled={!betting} onClick={() => place("even")} className="bg-emerald-600/70" />
                  <Cell label="Red" bet={on("red")} disabled={!betting} onClick={() => place("red")} className="bg-rose-600" />
                  <Cell label="Black" bet={on("black")} disabled={!betting} onClick={() => place("black")} className="bg-slate-900" />
                  <Cell label="Odd" bet={on("odd")} disabled={!betting} onClick={() => place("odd")} className="bg-emerald-600/70" />
                  <Cell label="19–36" bet={on("high")} disabled={!betting} onClick={() => place("high")} className="bg-emerald-600/70" />
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {[1, 2, 3].map((c) => <Cell key={c} label={`Column ${c} (2:1)`} bet={on(`column:${c}`)} disabled={!betting} onClick={() => place("column", c)} className="bg-emerald-600/70" />)}
                </div>
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <ChipPicker value={chip} onChange={setChip} balance={balance} disabled={!betting} />
            <div className="ml-auto flex items-center gap-2">
              <span className="text-xs text-white/80">On the table: <b className="text-amber-200">{fmt.format(view.yourStake)}</b></span>
              <Btn disabled={!betting || view.yourStake === 0} onClick={() => void act({ type: "clear" })}>Clear</Btn>
              <Btn tone="warn" disabled={!betting || !view.canRebet} onClick={() => void act({ type: "rebet" })}>Repeat last</Btn>
            </div>
          </div>
          <p className="mt-2 text-xs text-white/60">Single-zero wheel · straight-up pays 35:1 · dozens and columns 2:1 · even-money bets 1:1.</p>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-black/30 p-4">
          <h3 className="mb-2 text-[11px] font-black uppercase tracking-[0.2em] text-slate-400">Biggest bets this spin</h3>
          {view.tableBets.length === 0 ? <p className="text-sm text-slate-500">No bets yet.</p> : (
            <ul className="space-y-1.5">
              {view.tableBets.map((b, i) => (
                <li key={i} className="flex items-center justify-between gap-2"><Who name={b.name} emoji={b.emoji} bot={b.bot} you={b.you} /><span className="text-sm font-bold tabular-nums text-slate-200">{fmt.format(b.staked)}</span></li>
              ))}
            </ul>
          )}
        </div>
        <div className="rounded-2xl border border-white/10 bg-black/30 p-4">
          <h3 className="mb-2 text-[11px] font-black uppercase tracking-[0.2em] text-slate-400">Last spin&rsquo;s results</h3>
          {!view.summary ? <p className="text-sm text-slate-500">Shown after each spin.</p> : (
            <ul className="space-y-1.5">
              {view.summary.slice(0, 10).map((r, i) => (
                <li key={i} className="flex items-center justify-between gap-2"><Who name={r.name} emoji={r.emoji} bot={r.bot} you={r.you} /><span className={`text-sm font-bold tabular-nums ${r.payout - r.staked > 0 ? "text-emerald-300" : "text-rose-300"}`}>{signed(r.payout - r.staked)}</span></li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
