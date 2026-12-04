"use client";

import { useEffect, useRef } from "react";
import { Crown, Gift, LocateFixed } from "lucide-react";
import {
  LEADERBOARD_PAGE_SIZE,
  getLevel,
  type LeaderboardEntry,
  type YouEntry,
} from "@/lib/types";

const numberFormat = new Intl.NumberFormat("en-US");

function rankBadge(rank: number) {
  if (rank === 1) return "bg-gradient-to-br from-amber-300 to-yellow-600 text-amber-950";
  if (rank === 2) return "bg-gradient-to-br from-slate-100 to-slate-400 text-slate-800";
  if (rank === 3) return "bg-gradient-to-br from-orange-300 to-amber-700 text-orange-950";
  return "bg-white/10 text-slate-300";
}

type RowProps = {
  entry: LeaderboardEntry | YouEntry;
  topScore: number;
  isYou: boolean;
  onSend?: (name: string) => void;
};

function Row({ entry, topScore, isYou, onSend }: RowProps) {
  const pct = topScore > 0 ? Math.max(3, Math.round((entry.clicks / topScore) * 100)) : 3;

  return (
    <li
      className={`relative overflow-hidden rounded-xl border px-3 py-2.5 transition ${
        isYou
          ? "border-indigo-400/60 bg-indigo-500/15 shadow-[0_0_0_1px_rgba(129,140,248,0.25)]"
          : "border-white/5 bg-white/[0.03] hover:bg-white/[0.06]"
      }`}
    >
      <div
        className={`absolute inset-y-0 left-0 -z-0 ${
          isYou
            ? "bg-gradient-to-r from-indigo-500/30 to-transparent"
            : "bg-gradient-to-r from-white/[0.09] to-transparent"
        }`}
        style={{ width: `${pct}%` }}
        aria-hidden
      />
      <div className="relative z-10 flex items-center gap-3">
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-black ${rankBadge(
            entry.rank,
          )}`}
        >
          {entry.rank}
        </span>
        <span className="text-lg" aria-hidden>
          {entry.emoji}
        </span>
        {entry.rank === 1 ? (
          <Crown className="h-4 w-4 shrink-0 text-amber-300" aria-label="Leader" />
        ) : null}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 truncate text-sm font-semibold text-white">
            {entry.name}
            {isYou ? (
              <span className="rounded-md bg-indigo-400/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-200">
                you
              </span>
            ) : null}
          </span>
          <span className="block truncate text-[10px] font-medium text-indigo-300/70">
            {entry.clicks < 0 ? "🤡 in click debt" : getLevel(entry.clicks).name}
          </span>
        </span>
        <span className="tabular shrink-0 text-sm font-bold text-slate-100">
          {numberFormat.format(entry.clicks)}
        </span>
        {onSend && !isYou ? (
          <button
            type="button"
            onClick={() => onSend(entry.name)}
            aria-label={`Send clicks to ${entry.name}`}
            title={`Send clicks to ${entry.name}`}
            className="shrink-0 rounded-lg p-1.5 text-pink-300/80 hover:bg-pink-400/15 hover:text-pink-200"
          >
            <Gift className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
      </div>
    </li>
  );
}

type Props = {
  /** Rows for the selected tab, or null while that page is still loading. */
  entries: LeaderboardEntry[] | null;
  you: YouEntry | null;
  /** Clicks of the overall #1 player — keeps the bars comparable across tabs. */
  topScore: number;
  totalPlayers: number;
  page: number;
  totalPages: number;
  /** The tab your own rank falls on (null when logged out). */
  youPage: number | null;
  onPageChange: (page: number) => void;
  live: boolean;
  /** Opens the send-clicks window for this player (only given when logged in). */
  onSend?: (name: string) => void;
};

function tabLabel(page: number, totalPlayers: number) {
  const start = (page - 1) * LEADERBOARD_PAGE_SIZE + 1;
  const end = Math.min(page * LEADERBOARD_PAGE_SIZE, Math.max(totalPlayers, start));
  return start === end ? `${start}` : `${start}–${end}`;
}

export default function Leaderboard({
  entries,
  you,
  topScore,
  totalPlayers,
  page,
  totalPages,
  youPage,
  onPageChange,
  live,
  onSend,
}: Props) {
  const youInList = you && entries ? entries.some((entry) => entry.id === you.id) : false;
  const stripRef = useRef<HTMLDivElement | null>(null);

  // keep the selected tab centred in the (horizontally scrollable) strip
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const active = strip.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!active) return;
    strip.scrollTo({
      left: active.offsetLeft - strip.clientWidth / 2 + active.clientWidth / 2,
      behavior: "smooth",
    });
  }, [page, totalPages]);

  return (
    <section className="flex flex-col rounded-3xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-xl">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black tracking-tight text-white">Leaderboard</h2>
          <p className="text-xs text-slate-400">
            {numberFormat.format(totalPlayers)} clicker{totalPlayers === 1 ? "" : "s"} competing
          </p>
        </div>
        <span className="flex items-center gap-1.5 rounded-full border border-white/10 bg-black/30 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-300">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              live ? "animate-pulse bg-emerald-400" : "bg-slate-500"
            }`}
          />
          live
        </span>
      </header>

      {totalPages > 1 ? (
        <div className="mt-4">
          <div
            ref={stripRef}
            role="tablist"
            aria-label="Leaderboard pages"
            className="scroll-thin relative flex gap-1.5 overflow-x-auto pb-1.5"
          >
            {Array.from({ length: totalPages }, (_, index) => index + 1).map((tab) => {
              const selected = tab === page;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => onPageChange(tab)}
                  className={`relative shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                    selected
                      ? "border-indigo-400/70 bg-indigo-500/25 text-white"
                      : "border-white/10 bg-black/20 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  {tabLabel(tab, totalPlayers)}
                  {tab === youPage ? (
                    <span
                      className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-slate-900"
                      title="Your spot is on this tab"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
          {you && youPage !== null && youPage !== page ? (
            <button
              type="button"
              onClick={() => onPageChange(youPage)}
              className="mt-2 flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-emerald-300 transition hover:bg-emerald-500/20"
            >
              <LocateFixed className="h-3.5 w-3.5" aria-hidden />
              Jump to my spot (#{numberFormat.format(you.rank)})
            </button>
          ) : null}
        </div>
      ) : null}

      <ol className="mt-4 flex flex-col gap-1.5">
        {entries === null ? (
          <li className="rounded-xl border border-dashed border-white/15 px-4 py-10 text-center text-sm text-slate-400">
            Loading…
          </li>
        ) : entries.length === 0 ? (
          <li className="rounded-xl border border-dashed border-white/15 px-4 py-10 text-center text-sm text-slate-400">
            {totalPlayers === 0
              ? "Nobody has clicked yet. Be the first legend."
              : "No players on this page."}
          </li>
        ) : (
          entries.map((entry) => (
            <Row
              key={entry.id}
              entry={entry}
              topScore={topScore}
              isYou={Boolean(you && entry.id === you.id)}
              onSend={onSend}
            />
          ))
        )}
      </ol>

      {you && entries && !youInList ? (
        <div className="mt-3 border-t border-white/10 pt-3">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Your position
          </p>
          <ul>
            <Row entry={you} topScore={topScore} isYou />
          </ul>
        </div>
      ) : null}
    </section>
  );
}
