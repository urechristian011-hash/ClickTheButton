"use client";

import type { ReactNode } from "react";
import { HIDDEN_CARD, RANK_LABELS, SUIT_SYMBOLS, isRedSuit, rankOf, suitOf } from "@/lib/casino/cards";
import { CHIPS } from "@/lib/casino/types";

export const fmt = new Intl.NumberFormat("en-US");
export const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${fmt.format(Math.abs(n))}`;

/** Whole seconds left until `endsAt` (server-adjusted `now`). */
export const secondsLeft = (endsAt: number | null | undefined, now: number) =>
  endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : 0;

export type CardSize = "xs" | "sm" | "md";
const CARD_SIZES: Record<CardSize, string> = {
  xs: "h-10 w-7 rounded text-[11px]",
  sm: "h-14 w-10 rounded-md text-sm",
  md: "h-20 w-14 rounded-lg text-lg",
};

export function PlayingCard({ card, size = "md", dim = false }: { card: number; size?: CardSize; dim?: boolean }) {
  const base = `${CARD_SIZES[size]} inline-flex shrink-0 select-none items-center justify-center font-black shadow-md shadow-black/40`;
  if (card === HIDDEN_CARD || card < 0) {
    return (
      <span
        aria-label="Face-down card"
        className={`${base} border border-indigo-200/40 bg-[repeating-linear-gradient(45deg,#3730a3,#3730a3_4px,#4f46e5_4px,#4f46e5_8px)]`}
      />
    );
  }
  const red = isRedSuit(card);
  return (
    <span
      className={`${base} flex-col border border-slate-300 bg-white leading-none ${red ? "text-rose-600" : "text-slate-900"} ${dim ? "opacity-50" : ""}`}
    >
      <span>{RANK_LABELS[rankOf(card)]}</span>
      <span>{SUIT_SYMBOLS[suitOf(card)]}</span>
    </span>
  );
}

export function CardRow({ cards, size = "md", overlap = false }: { cards: number[]; size?: CardSize; overlap?: boolean }) {
  return (
    <div className={`flex items-center justify-center ${overlap ? "-space-x-3" : "gap-1"}`}>
      {cards.map((c, i) => (
        <PlayingCard key={`${i}-${c}`} card={c} size={size} />
      ))}
    </div>
  );
}

const CHIP_STYLE: Record<number, string> = {
  5: "bg-rose-600 border-rose-200",
  25: "bg-emerald-600 border-emerald-200",
  100: "bg-sky-600 border-sky-200",
  500: "bg-violet-600 border-violet-200",
  2500: "bg-amber-500 border-amber-100",
};
const chipLabel = (n: number) => (n >= 1000 ? `${n / 1000}k` : String(n));

export function Chip({ value, selected = false, onClick, disabled }: { value: number; selected?: boolean; onClick?: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      aria-label={`${fmt.format(value)} chip`}
      className={`flex h-12 w-12 items-center justify-center rounded-full border-4 border-dashed text-xs font-black text-white shadow-lg shadow-black/40 transition enabled:hover:scale-105 disabled:opacity-40 ${CHIP_STYLE[value] ?? "bg-slate-600 border-slate-200"} ${selected ? "scale-110 ring-2 ring-white" : ""}`}
    >
      {chipLabel(value)}
    </button>
  );
}

/** A small round token showing an amount sitting on the felt. */
export function Stake({ amount, tone = "amber" }: { amount: number; tone?: "amber" | "emerald" | "rose" }) {
  if (amount <= 0) return null;
  const color = tone === "emerald" ? "bg-emerald-500" : tone === "rose" ? "bg-rose-500" : "bg-amber-400";
  return (
    <span className={`inline-flex min-w-7 items-center justify-center rounded-full border-2 border-dashed border-white/80 px-1.5 py-0.5 text-[11px] font-black text-slate-900 shadow ${color}`}>
      {amount >= 10000 ? `${Math.round(amount / 1000)}k` : fmt.format(amount)}
    </span>
  );
}

export function ChipPicker({ value, onChange, balance, disabled }: { value: number; onChange: (v: number) => void; balance: number; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {CHIPS.map((c) => (
        <Chip key={c} value={c} selected={value === c} disabled={disabled || c > balance} onClick={() => onChange(c)} />
      ))}
    </div>
  );
}

export function Btn({
  children, onClick, disabled, tone = "neutral", className = "",
}: { children: ReactNode; onClick?: () => void; disabled?: boolean; tone?: "neutral" | "go" | "warn" | "danger"; className?: string }) {
  const tones = {
    neutral: "border-white/15 bg-white/10 text-white hover:bg-white/20",
    go: "border-emerald-300/50 bg-emerald-500 text-slate-950 hover:bg-emerald-400",
    warn: "border-amber-300/50 bg-amber-400 text-slate-950 hover:bg-amber-300",
    danger: "border-rose-300/40 bg-rose-600 text-white hover:bg-rose-500",
  } as const;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded-full border px-4 py-2 text-xs font-black uppercase tracking-wide transition disabled:cursor-not-allowed disabled:opacity-40 ${tones[tone]} ${className}`}
    >
      {children}
    </button>
  );
}

export function PhasePill({ label, seconds, tone = "teal" }: { label: string; seconds?: number; tone?: "teal" | "amber" | "rose" }) {
  const tones = {
    teal: "border-teal-300/40 bg-teal-500/15 text-teal-100",
    amber: "border-amber-300/40 bg-amber-500/15 text-amber-100",
    rose: "border-rose-300/40 bg-rose-500/15 text-rose-100",
  } as const;
  return (
    <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-black uppercase tracking-wide ${tones[tone]}`}>
      {label}
      {seconds !== undefined ? <span className="tabular-nums text-sm">{seconds}s</span> : null}
    </span>
  );
}

export function Who({ name, emoji, bot, you, className = "" }: { name: string; emoji: string; bot?: boolean; you?: boolean; className?: string }) {
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold ${you ? "border-amber-300/60 bg-amber-400/15 text-amber-100" : "border-white/15 bg-black/40 text-slate-100"} ${className}`}>
      <span aria-hidden>{emoji}</span>
      <span className="truncate">{you ? `${name} (you)` : name}</span>
      {bot ? <span className="rounded bg-white/15 px-1 text-[9px] font-black uppercase tracking-wider text-slate-300">bot</span> : null}
    </span>
  );
}

export function Outcome({ outcome, payout, bet }: { outcome: string | null; payout: number | null; bet: number }) {
  if (!outcome) return null;
  const net = (payout ?? 0) - bet;
  const good = net > 0;
  const label = outcome === "blackjack" ? "Blackjack!" : outcome === "win" ? "Win" : outcome === "push" ? "Push" : outcome === "bust" ? "Bust" : "Lose";
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-black ${good ? "bg-emerald-400 text-slate-950" : net === 0 ? "bg-slate-300 text-slate-900" : "bg-rose-500 text-white"}`}>
      {label} {signed(net)}
    </span>
  );
}
