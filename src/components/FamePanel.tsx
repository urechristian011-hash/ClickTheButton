"use client";

import { useCallback, useEffect, useState } from "react";
import { Crown, Dices, Guitar, Medal, Trophy, X } from "lucide-react";
import { BOOSTS } from "@/lib/fame/rules";
import type { FameEntry, FamePayload } from "@/lib/fame/service";
import type { StoredPlayer } from "@/lib/types";
import { createPollGate } from "@/lib/pollGate";
import { PuzzleDot } from "@/components/PuzzleBits";

type Props = { player: StoredPlayer | null; isAdmin: boolean };

const fmt = new Intl.NumberFormat("en-US");
const MEDAL = ["text-amber-300", "text-slate-200", "text-orange-400"];

function Board({
  title,
  icon,
  blurb,
  entries,
  unit,
  me,
  empty,
  trailer,
  isAdmin,
  onRemove,
}: {
  title: string;
  icon: React.ReactNode;
  blurb: string;
  entries: FameEntry[];
  unit: string;
  me: string | null;
  empty: string;
  trailer?: React.ReactNode;
  isAdmin: boolean;
  onRemove: (id: string, name: string) => void;
}) {
  return (
    <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-5">
      <h2 className="flex items-center gap-2 text-lg font-black text-white">{icon}{title}</h2>
      <p className="mt-1 text-xs text-slate-400">{blurb}</p>
      {entries.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-white/15 px-4 py-6 text-center text-sm text-slate-400">{empty}</p>
      ) : (
        <ol className="mt-3 divide-y divide-white/10">
          {entries.map((e) => (
            <li key={e.playerId} className={`flex items-center gap-3 py-2.5 ${e.playerId === me ? "rounded-lg bg-indigo-500/10 px-2" : ""}`}>
              <span className={`flex w-7 shrink-0 justify-center text-sm font-black ${e.rank <= 3 ? MEDAL[e.rank - 1] : "text-slate-500"}`}>
                {e.rank === 1 ? <Crown className="h-5 w-5" aria-label="1st" /> : e.rank <= 3 ? <Medal className="h-5 w-5" aria-label={`#${e.rank}`} /> : e.rank}
              </span>
              <span className="text-xl" aria-hidden>{e.emoji}</span>
              <span className="min-w-0 flex-1">
                <b className="block truncate text-sm text-white">{e.name}{e.playerId === me ? " (you)" : ""}</b>
                <span className="block truncate text-[11px] text-slate-400">{e.detail}</span>
              </span>
              <span className="text-right">
                <b className="tabular block text-sm text-emerald-300">{fmt.format(e.value)}</b>
                <span className="block text-[10px] uppercase tracking-wider text-slate-500">{unit}</span>
              </span>
              {e.boost > 0 ? (
                <span className="shrink-0 rounded-full border border-amber-300/50 bg-amber-400/15 px-2 py-0.5 text-[10px] font-black text-amber-200" title="Click boost for holding this spot">
                  +{e.boost}/click
                </span>
              ) : null}
              {isAdmin && e.playerId !== me ? (
                <button type="button" onClick={() => onRemove(e.playerId, e.name)} className="shrink-0 rounded-full p-1 text-slate-500 hover:bg-white/10 hover:text-rose-300" aria-label={`Remove ${e.name} from the Wall of Fame`}>
                  <X className="h-4 w-4" aria-hidden />
                </button>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {trailer}
    </section>
  );
}

/** The Wall of Fame: best Fret Rush runs and biggest casino winners. The top three of each board earn a click boost. */
export default function FamePanel({ player, isAdmin }: Props) {
  const [data, setData] = useState<FamePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/fame${player ? `?playerId=${encodeURIComponent(player.id)}` : ""}`, { cache: "no-store" });
      const json = (await res.json()) as FamePayload & { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Couldn't load the Wall of Fame.");
        return;
      }
      setData(json);
      setError(null);
    } catch {
      setError("Can't reach the Wall of Fame — check your connection.");
    }
  }, [player]);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const gate = createPollGate();
    const poll = window.setInterval(() => { if (gate()) void load(); }, 20_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(poll);
    };
  }, [load]);

  const remove = async (target: string, name: string) => {
    if (!player || !window.confirm(`Remove ${name} from the Wall of Fame? They lose their spot and its boost.`)) return;
    try {
      const res = await fetch("/api/admin/fame", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ playerId: player.id, secret: player.secret, target, banned: true }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      setNote(res.ok ? `${name} was removed.` : (json.error ?? "Couldn't remove them."));
      await load();
    } catch {
      setNote("Can't reach the server.");
    }
  };

  if (!data) return <p className="py-10 text-center text-sm text-slate-400">{error ?? "Opening the Wall of Fame…"}</p>;

  const me = player?.id ?? null;
  return (
    <div className="space-y-5">
      <section className="rounded-3xl border border-amber-300/25 bg-gradient-to-br from-amber-500/15 via-fuchsia-500/10 to-indigo-500/10 p-6">
        <h2 className="flex items-center gap-2 text-2xl font-black text-white"><Trophy className="h-6 w-6 text-amber-300" aria-hidden />Wall of Fame</h2>
        <p className="mt-2 text-sm text-slate-200">
          The best Fret Rush run and the biggest casino winners. Hold a top-three spot on either board and every click you make is worth more:{" "}
          <b className="text-amber-200">1st +{BOOSTS[0]}</b>, <b className="text-slate-100">2nd +{BOOSTS[1]}</b>, <b className="text-orange-300">3rd +{BOOSTS[2]}</b>{" "}extra clicks per click.
          Being on both boards doesn&apos;t stack — you get the bigger one. Lose your spot and the boost goes to whoever took it.
        </p>
        {player && data.you ? (
          <p className="mt-3 text-sm text-slate-100">
            {data.you.boost > 0 ? (
              <span className="font-black text-amber-200">You hold a boost: +{data.you.boost} clicks per click. </span>
            ) : (
              <span className="text-slate-300">You don&apos;t have a boost yet. </span>
            )}
            Your best Fret Rush run: <b>{data.you.fretBest ? fmt.format(data.you.fretBest) : "none yet"}</b> · net casino winnings:{" "}
            <b className={data.you.casinoNet >= 0 ? "text-emerald-300" : "text-rose-300"}>{fmt.format(data.you.casinoNet)}</b>
          </p>
        ) : (
          <p className="mt-3 text-sm text-slate-300">Log in to see where you stand.</p>
        )}
        {note ? <p role="status" className="mt-2 text-sm font-bold text-amber-100">{note}</p> : null}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Board
          title="Fret Rush high scores"
          icon={<Guitar className="h-5 w-5 text-fuchsia-300" aria-hidden />}
          blurb="Best single song score. Finish a song in the Games tab to post yours."
          entries={data.fret}
          unit="points"
          me={me}
          empty="No scores yet — be the first to finish a song."
          isAdmin={isAdmin}
          onRemove={remove}
        />
        <Board
          title="Casino big winners"
          icon={<Dices className="h-5 w-5 text-emerald-300" aria-hidden />}
          blurb="Net clicks won in the casino (winnings minus losses), counted from when this board launched."
          entries={data.casino}
          unit="clicks won"
          me={me}
          empty="Nobody is ahead of the house yet."
          isAdmin={isAdmin}
          onRemove={remove}
          trailer={<PuzzleDot player={player} />}
        />
      </div>
    </div>
  );
}
