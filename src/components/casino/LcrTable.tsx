"use client";

import type { CasinoAction, LcrView } from "@/lib/casino/views";
import { Btn, PhasePill, Who, fmt, secondsLeft } from "./shared";
import { OvalTable, PlayerSeat, youFirst } from "./table";

type Props = { view: LcrView; now: number; balance: number; act: (a: CasinoAction) => Promise<boolean> };

const FACE_STYLE: Record<string, string> = { L: "bg-sky-500 text-white", C: "bg-amber-400 text-slate-950", R: "bg-rose-500 text-white" };

function Dice({ faces }: { faces: string[] }) {
  return (
    <div className="flex gap-1.5">
      {faces.map((f, i) => (
        <span key={i} className={`flex h-9 w-9 items-center justify-center rounded-lg text-lg font-black shadow-md ${FACE_STYLE[f] ?? "bg-white text-slate-700"}`}>{f}</span>
      ))}
    </div>
  );
}

function Pip({ n }: { n: number }) {
  return (
    <span className="flex items-center gap-0.5" aria-label={`${n} chips`}>
      {Array.from({ length: Math.min(n, 8) }, (_, i) => (
        <span key={i} className="h-3 w-3 rounded-full border border-dashed border-white/80 bg-amber-400" />
      ))}
      <span className="ml-1 text-[11px] font-black text-white">{n}</span>
    </span>
  );
}

export default function LcrTable({ view, now, balance, act }: Props) {
  const playing = view.phase !== "lobby";
  const people = playing
    ? view.players.map((p) => ({ ...p, chips: p.chips as number | null }))
    : view.lobbyPlayers.map((p) => ({ ...p, chips: null as number | null }));
  const seats = youFirst(people);
  const left = secondsLeft(view.phase === "playing" ? view.turnEndsAt : view.endsAt, now);
  const turn = view.players.find((p) => p.id === view.turnId);
  const label = view.phase === "lobby" ? "Ante up" : view.phase === "playing" ? (view.you.canRoll ? "Your roll" : `${turn?.name ?? "…"} rolls`) : "Game over";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PhasePill label={label} seconds={left} tone={view.you.canRoll ? "rose" : "teal"} />
        <p className="text-xs text-slate-400">
          {view.humans} player{view.humans === 1 ? "" : "s"} + {view.bots} bots · ante {fmt.format(view.ante)} · L passes left, R passes right, C feeds the pot
        </p>
      </div>
      <OvalTable
        layout="ring"
        caption="Left · Center · Right"
        center={
          <>
            <span className="rounded-full bg-black/40 px-3 py-1 text-[10px] font-black uppercase tracking-[0.25em] text-amber-100">Pot · {fmt.format(view.pot)}</span>
            {playing ? <span className="text-xs font-bold text-white/80">Centre: {view.center} chip{view.center === 1 ? "" : "s"}</span> : <span className="text-xs text-white/50">{view.lobbyPlayers.length} anted in</span>}
            {view.lastRoll ? (
              <div className="flex flex-col items-center gap-1">
                <Dice faces={view.lastRoll.faces} />
                <span className="text-[11px] text-white/70">{view.lastRoll.name} rolled</span>
              </div>
            ) : null}
            {view.winner ? (
              <span className="rounded-full bg-emerald-400 px-3 py-1 text-xs font-black text-slate-950">
                {view.winner.you ? "You win" : `${view.winner.name} wins`} {fmt.format(view.winner.payout)}!
              </span>
            ) : null}
          </>
        }
        seats={seats.map((p) => ({
          key: p.id,
          node: (
            <PlayerSeat
              width="w-40"
              active={p.id === view.turnId}
              tag={<Who name={p.name} emoji={p.emoji} bot={p.bot} you={p.you} />}
              bottom={p.chips === null ? <span className="text-[10px] text-white/60">anted</span> : p.chips > 0 ? <Pip n={p.chips} /> : <span className="text-[10px] text-white/40">out</span>}
            />
          ),
        }))}
      />
      <div className="rounded-2xl border border-white/10 bg-black/30 p-4">
        {view.you.canAnte ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-slate-200">Ante {fmt.format(view.ante)} clicks for 3 chips. Last player holding chips takes the pot.</p>
            <Btn tone="go" className="ml-auto" disabled={balance < view.ante} onClick={() => void act({ type: "ante" })}>Ante {fmt.format(view.ante)}</Btn>
          </div>
        ) : view.you.canRoll ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-slate-200">You hold {view.you.chips} chip{view.you.chips === 1 ? "" : "s"} — roll {Math.min(3, view.you.chips)} dice.</p>
            <Btn tone="warn" className="ml-auto" onClick={() => void act({ type: "roll" })}>Roll the dice</Btn>
          </div>
        ) : (
          <p className="text-sm text-slate-300">
            {view.you.anted && view.phase === "lobby" ? "You're in. The game starts when the timer ends." : view.you.inGame ? `You hold ${view.you.chips} chip${view.you.chips === 1 ? "" : "s"}.` : view.phase === "playing" ? "A game is in progress — ante in for the next one." : "Next game starts shortly."}
          </p>
        )}
      </div>
    </div>
  );
}
