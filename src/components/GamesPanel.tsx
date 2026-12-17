"use client";

import { PuzzlePoem } from "@/components/PuzzleBits";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Coins, Lock, Maximize2, Swords, Crosshair, Guitar, Rocket } from "lucide-react";
import { GAMES, isGameId } from "@/lib/games/rules";
import type { GameId } from "@/lib/games/rules";
import type { ClaimResult } from "@/lib/games/service";
import type { PlaytestStatus } from "@/lib/playtest/rules";
import type { StoredPlayer } from "@/lib/types";

type Props = { player: StoredPlayer | null; balance: number; onBalance: (balance: number) => void; access: boolean; status: PlaytestStatus; onApply: () => void };

/** One looping background song per game (Fret Rush plays its own songs and Among C is silent, so they have none). */
const MUSIC: Partial<Record<GameId, string>> = {
  "dusk-duel": "/games/music/pixel-adventure.mp3",
  "dustline-tanks": "/games/music/coin-collectors.mp3",
};

const fmt = new Intl.NumberFormat("en-US");
const CARDS: { id: GameId; src: string; blurb: string; how: string; Icon: typeof Swords; accent: string }[] = [
  {
    id: "dusk-duel",
    src: "/games/dusk-duel.html",
    blurb: "A one-on-one fighting game with combos, specials and a super. Best of three against a bot, or two players on one screen. Your best score sets your seed for the World Cup.",
    how: "A/D move · W jump · S block · J punch · K kick · L spirit orb",
    Icon: Swords,
    accent: "from-rose-500/25 to-orange-500/10",
  },
  {
    id: "dustline-tanks",
    src: "/games/dustline-tanks.html",
    blurb: "Drive a tank around a desert arena, grab powerups and take on the training bots.",
    how: "WASD drive · mouse aim · click or Space fire · E drop a mine",
    Icon: Crosshair,
    accent: "from-amber-500/25 to-lime-500/10",
  },
  {
    id: "fret-rush",
    src: "/games/fret-rush.html",
    blurb: "A five-lane rhythm game: hit the notes in time, build combos and fill the Overdrive meter. Clear a song with 3+ stars to earn clicks.",
    how: "A S D F G hit notes · Space overdrive · Esc pause · tap lanes on touch",
    Icon: Guitar,
    accent: "from-fuchsia-500/25 to-violet-500/10",
  },
  {
    id: "among-c",
    src: "/games/among-c.html",
    blurb: "Among Us in 1,800 lines of C running as WebAssembly. Play solo with bots, or host a room and play online with friends — crewmates finish tasks, impostors sneak, everyone argues in meetings.",
    how: "WASD move · E use/task · R report · Q kill · V vent · L sabotage · M map · chat in meetings",
    Icon: Rocket,
    accent: "from-sky-500/25 to-red-500/10",
  },
];

export default function GamesPanel({ player, onBalance, access, status, onApply }: Props) {
  const [active, setActive] = useState<GameId | null>(null);
  const [earned, setEarned] = useState(0);
  const [note, setNote] = useState<{ text: string; good: boolean } | null>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const stopMusic = () => audio.current?.pause();
  const startMusic = (src: string) => {
    const a = audio.current;
    if (!a) return;
    a.src = src;
    a.loop = true;
    a.volume = 0.5;
    a.play().catch(() => {
      // the browser blocked autoplay — the game itself still runs
    });
  };
  useEffect(() => {
    const a = audio.current;
    return () => a?.pause();
  }, []);
  const playerRef = useRef(player);
  const balanceRef = useRef(onBalance);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const activeRef = useRef<GameId | null>(null);
  useEffect(() => {
    playerRef.current = player;
    balanceRef.current = onBalance;
    activeRef.current = active;
  });

  const claim = useCallback(async (game: GameId, event: string) => {
    const p = playerRef.current;
    if (!p) return;
    try {
      const res = await fetch("/api/games/reward", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ playerId: p.id, secret: p.secret, game, event }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<ClaimResult> & { error?: string };
      if (!res.ok) return setNote({ text: data.error ?? "Couldn't record that reward.", good: false });
      if (typeof data.balance === "number") balanceRef.current(data.balance);
      if (data.granted) {
        setEarned((n) => n + (data.granted ?? 0));
        setNote({ text: `+${data.granted} clicks — ${GAMES[game].rewards[event]?.label ?? "nice"}`, good: true });
      } else if (data.reason === "cap") {
        const mins = Math.ceil((data.retryMs ?? 0) / 60000);
        setNote({ text: `Reward limit reached — more clicks to earn in about ${mins} min.`, good: false });
      }
    } catch {
      setNote({ text: "Can't reach the server to record that reward.", good: false });
    }
  }, []);

  // Fret Rush also reports each finished song's score for the Wall of Fame
  const postScore = useCallback(async (d: { song?: unknown; diff?: unknown; score?: unknown; stars?: unknown }) => {
    const p = playerRef.current;
    if (!p) return;
    try {
      const res = await fetch("/api/fame/fret", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ playerId: p.id, secret: p.secret, song: d.song, diff: d.diff, score: d.score, stars: d.stars }),
      });
      const data = (await res.json().catch(() => ({}))) as { best?: boolean };
      if (res.ok && data.best) setNote({ text: "New personal best — sent to the Wall of Fame!", good: true });
    } catch {
      // the score just doesn't make the wall this time
    }
  }, []);

  // Dusk Duel reports each won match against the bot; the server recomputes the score (it decides the World Cup seeds)
  const postDuel = useCallback(async (d: { roundsLost?: unknown; hp?: unknown; secs?: unknown }) => {
    const p = playerRef.current;
    if (!p) return;
    try {
      const res = await fetch("/api/duel/score", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ playerId: p.id, secret: p.secret, roundsLost: d.roundsLost, hp: d.hp, secs: d.secs }),
      });
      const data = (await res.json().catch(() => ({}))) as { accepted?: boolean; score?: number; best?: number; newBest?: boolean; board?: { you?: { rank?: number | null } } };
      if (!res.ok || !data.accepted) return;
      frame.current?.contentWindow?.postMessage({ type: "bb-duel-result", score: data.score, best: data.best, rank: data.board?.you?.rank ?? null }, "*");
      if (data.newBest) setNote({ text: `New Dusk Duel best: ${data.score} — it counts toward your World Cup seed.`, good: true });
    } catch {
      // the score just doesn't count this time
    }
  }, []);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: unknown; game?: unknown; event?: unknown; song?: unknown; diff?: unknown; score?: unknown; stars?: unknown; roundsLost?: unknown; hp?: unknown; secs?: unknown } | null;
      if (d && d.type === "bb-duel" && d.game === "dusk-duel" && activeRef.current === "dusk-duel" && e.source === frame.current?.contentWindow) {
        void postDuel(d);
        return;
      }
      if (d && d.type === "bb-score" && d.game === "fret-rush" && activeRef.current === "fret-rush" && e.source === frame.current?.contentWindow) {
        void postScore(d);
        return;
      }
      if (!d || d.type !== "bb-reward" || e.source !== frame.current?.contentWindow) return;
      if (!isGameId(d.game) || d.game !== activeRef.current || typeof d.event !== "string") return;
      const game = d.game;
      const event = d.event;
      queue.current = queue.current.then(() => claim(game, event));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [claim, postScore, postDuel]);

  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(null), 4000);
    return () => window.clearTimeout(t);
  }, [note]);

  if (!player) {
    return <p className="rounded-2xl border border-white/10 bg-white/5 p-6 text-center text-sm text-slate-300">Sign in to play and earn clicks.</p>;
  }

  if (!access) {
    const pending = status === "pending";
    return (
      <div className="rounded-3xl border border-amber-300/25 bg-gradient-to-br from-amber-500/15 to-fuchsia-500/10 p-8 text-center">
        <Lock className="mx-auto h-9 w-9 text-amber-200" aria-hidden />
        <h2 className="mt-3 text-2xl font-black text-white">Games are for play testers</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-300">
          {pending
            ? "Your application is in. An admin will review it, and this tab opens up as soon as you're approved."
            : status === "denied"
              ? "Your last application wasn't approved, but you're welcome to apply again."
              : "Apply to become a play tester and you'll get early access to new games that pay out clicks."}
        </p>
        <button type="button" onClick={onApply} className="mt-5 rounded-full border border-amber-300/50 bg-amber-400 px-6 py-2.5 text-xs font-black uppercase tracking-wide text-slate-950 hover:bg-amber-300">
          {pending ? "View or edit application" : status === "denied" ? "Apply again" : "Apply for play testing"}
        </button>
      </div>
    );
  }

  const current = CARDS.find((c) => c.id === active);

  return (
    <div className="space-y-5">
      <audio ref={audio} preload="none" />
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-400/25 bg-gradient-to-r from-emerald-500/15 via-sky-500/10 to-indigo-500/15 px-4 py-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-emerald-300">Arcade</p>
          <p className="text-sm font-semibold text-slate-100">Play for free and earn clicks. You can&rsquo;t lose any — winning only adds.</p>
        </div>
        <span className="flex items-center gap-2 rounded-full border border-emerald-300/30 bg-black/30 px-4 py-2 text-sm font-black text-emerald-200" aria-live="polite">
          <Coins className="h-4 w-4" aria-hidden />+{fmt.format(earned)} this visit
        </span>
      </div>

      {current ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={() => { stopMusic(); setActive(null); }} className="flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-black uppercase tracking-wide text-white hover:bg-white/20">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden />All games
            </button>
            <h2 className="text-xl font-black text-white">{GAMES[current.id].name}</h2>
            <button type="button" onClick={() => void box.current?.requestFullscreen?.()} className="flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-black uppercase tracking-wide text-white hover:bg-white/20">
              <Maximize2 className="h-3.5 w-3.5" aria-hidden />Fullscreen
            </button>
          </div>
          {note ? (
            <p role="status" className={`rounded-xl border px-4 py-2 text-sm font-bold ${note.good ? "border-emerald-300/40 bg-emerald-500/15 text-emerald-100" : "border-amber-300/40 bg-amber-500/15 text-amber-100"}`}>{note.text}</p>
          ) : (
            <p className="px-1 text-xs text-slate-400">{current.how} · {Object.values(GAMES[current.id].rewards).map((r) => `+${r.clicks} per ${r.label}`).join(" · ")}</p>
          )}
          <div ref={box} className="overflow-hidden rounded-2xl border border-white/10 bg-black [&:fullscreen]:flex [&:fullscreen]:flex-col">
            <iframe
              ref={frame}
              key={current.id}
              src={current.src}
              title={GAMES[current.id].name}
              allow="fullscreen; autoplay; gamepad"
              className="block h-[78vh] min-h-[420px] w-full [:fullscreen_&]:h-auto [:fullscreen_&]:min-h-0 [:fullscreen_&]:flex-1"
            />
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {CARDS.map(({ id, blurb, how, Icon, accent }) => (
            <div key={id} className={`flex flex-col rounded-3xl border border-white/10 bg-gradient-to-br ${accent} p-5 backdrop-blur-xl`}>
              <h3 className="flex items-center gap-2 text-xl font-black text-white"><Icon className="h-5 w-5" aria-hidden />{GAMES[id].name}</h3>
              <p className="mt-2 text-sm text-slate-300">{blurb}</p>
              {id === "among-c" ? <PuzzlePoem player={player} /> : null}
              <p className="mt-2 text-xs text-slate-400">{how}</p>
              <ul className="mt-3 flex flex-wrap gap-2">
                {Object.values(GAMES[id].rewards).map((r) => (
                  <li key={r.label} className="rounded-full bg-black/30 px-3 py-1 text-xs font-bold text-emerald-200">+{r.clicks} {r.label}</li>
                ))}
              </ul>
              <button type="button" onClick={() => { setActive(id); { const song = MUSIC[id]; if (song) startMusic(song); } }} className="mt-4 self-start rounded-full border border-emerald-300/50 bg-emerald-500 px-5 py-2 text-xs font-black uppercase tracking-wide text-slate-950 hover:bg-emerald-400">Play</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
