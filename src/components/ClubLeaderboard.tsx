"use client";

import { Crown, Lock } from "lucide-react";
import type { ClubSummary } from "@/lib/types";

const numberFormat = new Intl.NumberFormat("en-US");

function rankBadge(rank: number) {
  if (rank === 1) return "bg-gradient-to-br from-amber-300 to-yellow-600 text-amber-950";
  if (rank === 2) return "bg-gradient-to-br from-slate-100 to-slate-400 text-slate-800";
  if (rank === 3) return "bg-gradient-to-br from-orange-300 to-amber-700 text-orange-950";
  return "bg-white/10 text-slate-300";
}

function Row({
  club,
  topScore,
  isYours,
}: {
  club: ClubSummary;
  topScore: number;
  isYours: boolean;
}) {
  const pct = topScore > 0 ? Math.max(3, Math.round((club.combinedClicks / topScore) * 100)) : 3;

  return (
    <li
      className={`relative overflow-hidden rounded-xl border px-3 py-2.5 transition ${
        isYours
          ? "border-indigo-400/60 bg-indigo-500/15 shadow-[0_0_0_1px_rgba(129,140,248,0.25)]"
          : "border-white/5 bg-white/[0.03] hover:bg-white/[0.06]"
      }`}
    >
      <div
        className={`absolute inset-y-0 left-0 -z-0 ${
          isYours
            ? "bg-gradient-to-r from-indigo-500/30 to-transparent"
            : "bg-gradient-to-r from-white/[0.09] to-transparent"
        }`}
        style={{ width: `${pct}%` }}
        aria-hidden
      />
      <div className="relative z-10 flex items-center gap-3">
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-black ${rankBadge(
            club.rank,
          )}`}
        >
          {club.rank}
        </span>
        {club.rank === 1 ? (
          <Crown className="h-4 w-4 shrink-0 text-amber-300" aria-label="Leader" />
        ) : null}
        {!club.isPublic ? (
          <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="Invite-only club" />
        ) : null}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 truncate text-sm font-semibold text-white">
            {club.name}
            {isYours ? (
              <span className="rounded-md bg-indigo-400/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-200">
                yours
              </span>
            ) : null}
          </span>
          <span className="block truncate text-[10px] font-medium text-slate-400">
            {numberFormat.format(club.memberCount)} member{club.memberCount === 1 ? "" : "s"}
          </span>
        </span>
        <span className="tabular shrink-0 text-sm font-bold text-slate-100">
          {numberFormat.format(club.combinedClicks)}
        </span>
      </div>
    </li>
  );
}

type Props = {
  clubs: ClubSummary[];
  yourClub: ClubSummary | null;
  live: boolean;
};

export default function ClubLeaderboard({ clubs, yourClub, live }: Props) {
  const topScore = clubs[0]?.combinedClicks ?? 0;
  const yoursInList = yourClub ? clubs.some((club) => club.id === yourClub.id) : false;

  return (
    <section className="flex flex-col rounded-3xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-xl">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black tracking-tight text-white">Club leaderboard</h2>
          <p className="text-xs text-slate-400">
            {numberFormat.format(clubs.length)} club{clubs.length === 1 ? "" : "s"} · ranked by
            combined clicks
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

      <ol className="mt-4 flex flex-col gap-1.5">
        {clubs.length === 0 ? (
          <li className="rounded-xl border border-dashed border-white/15 px-4 py-10 text-center text-sm text-slate-400">
            No clubs yet. Start one below.
          </li>
        ) : (
          clubs.map((club) => (
            <Row
              key={club.id}
              club={club}
              topScore={topScore}
              isYours={Boolean(yourClub && club.id === yourClub.id)}
            />
          ))
        )}
      </ol>

      {yourClub && !yoursInList ? (
        <div className="mt-3 border-t border-white/10 pt-3">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Your club
          </p>
          <ul>
            <Row club={yourClub} topScore={topScore} isYours />
          </ul>
        </div>
      ) : null}
    </section>
  );
}
