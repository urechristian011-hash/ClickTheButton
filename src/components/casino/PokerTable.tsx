"use client";

import { useState } from "react";
import type { CasinoAction, PokerSeatView, PokerView } from "@/lib/casino/views";
import { Btn, CardRow, PhasePill, PlayingCard, Stake, Who, fmt, secondsLeft } from "./shared";
import { OvalTable, PlayerSeat, youFirst } from "./table";

type Props = { view: PokerView; now: number; balance: number; act: (a: CasinoAction) => Promise<boolean> };

function Seat({ seat, discard, toggle }: { seat: PokerSeatView; discard: Set<number>; toggle?: (i: number) => void }) {
  return (
    <PlayerSeat
      width="w-32"
      active={seat.isTurn}
      top={
        seat.cards.length ? (
          seat.you && toggle ? (
            <div className="flex gap-1">
              {seat.cards.map((c, i) => (
                <button key={`${i}-${c}`} type="button" onClick={() => toggle(i)} aria-label={`Card ${i + 1}`} className={`transition ${discard.has(i) ? "-translate-y-2 opacity-50" : ""}`}>
                  <PlayingCard card={c} size="sm" />
                </button>
              ))}
            </div>
          ) : (
            <CardRow cards={seat.cards} size={seat.you ? "sm" : "xs"} overlap={!seat.you} />
          )
        ) : null
      }
      tag={<Who name={seat.name} emoji={seat.emoji} bot={seat.bot} you={seat.you} />}
      bottom={
        <div className="flex flex-col items-center gap-0.5 text-[10px] text-white/80">
          <span className="font-bold">
            {seat.isButton ? <span className="mr-1 rounded-full bg-white px-1 text-[9px] font-black text-slate-900">D</span> : null}
            {fmt.format(seat.stack)}
            {seat.allIn ? " · all-in" : ""}
            {seat.sitOut ? " · sitting out" : ""}
          </span>
          {seat.bet > 0 ? <Stake amount={seat.bet} /> : null}
          {seat.folded ? <span className="text-white/40">Folded</span> : seat.lastAction ? <span className="text-amber-200">{seat.lastAction}</span> : null}
          {seat.handName ? <span className="font-bold text-white">{seat.handName}</span> : null}
          {seat.won ? <span className="rounded-full bg-emerald-400 px-2 py-0.5 font-black text-slate-950">+{fmt.format(seat.won)}</span> : null}
        </div>
      }
    />
  );
}

export default function PokerTable({ view, now, balance, act }: Props) {
  const [raise, setRaise] = useState<number | null>(null);
  const [rebuy, setRebuy] = useState(500);
  const [discard, setDiscard] = useState<Set<number>>(() => new Set());
  const y = view.you;
  const left = secondsLeft(view.endsAt, now);
  const seats = youFirst(view.seats);
  const raiseTo = Math.min(Math.max(raise ?? y.minRaiseTo, y.minRaiseTo), y.maxRaiseTo);
  const toggle = (i: number) =>
    setDiscard((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else if (next.size < y.maxDiscards) next.add(i);
      return next;
    });
  const label = view.phase === "idle" ? "Next hand" : view.phase === "result" ? "Showdown" : view.phase === "draw" ? "Draw" : view.streetName || "Betting";
  const title = view.game === "holdem" ? "Texas Hold’em" : "Five-Card Draw";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PhasePill label={label} seconds={left} tone={y.canAct || y.mustDraw ? "rose" : "teal"} />
        <p className="text-xs text-slate-400">
          {view.humans} player{view.humans === 1 ? "" : "s"} + {view.bots} bots · blinds {view.blinds.small}/{view.blinds.big} · buy-in from {fmt.format(view.buyIn.min)}, no max · 5% rake
        </p>
      </div>
      <OvalTable
        layout="ring"
        caption={title}
        center={
          <>
            <span className="rounded-full bg-black/40 px-3 py-1 text-[10px] font-black uppercase tracking-[0.25em] text-amber-100">Pot · {fmt.format(view.pot)}</span>
            {view.game === "holdem" ? (
              view.board.length ? <CardRow cards={view.board} size="sm" /> : <span className="text-xs text-white/40">Board is empty</span>
            ) : (
              <span className="text-xs text-white/60">{view.phase === "draw" ? "Swap up to 3 cards" : "Bet · draw · bet"}</span>
            )}
          </>
        }
        seats={seats.map((s) => ({ key: s.id, node: <Seat seat={s} discard={discard} toggle={s.you && y.mustDraw ? toggle : undefined} /> }))}
      />
      <div className="rounded-2xl border border-white/10 bg-black/30 p-4">
        {y.mustDraw ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-slate-200">Tap up to {y.maxDiscards} cards to throw away, then draw.</p>
            <Btn
              tone="go"
              className="ml-auto"
              onClick={() => {
                const picked = [...discard];
                setDiscard(new Set());
                void act({ type: "draw", discard: picked });
              }}
            >
              {discard.size === 0 ? "Stand pat" : `Draw ${discard.size}`}
            </Btn>
          </div>
        ) : y.canAct ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Btn tone="danger" onClick={() => void act({ type: "fold" })}>Fold</Btn>
              {y.canCheck ? <Btn tone="neutral" onClick={() => void act({ type: "check" })}>Check</Btn> : <Btn tone="go" onClick={() => void act({ type: "call" })}>Call {fmt.format(y.toCall)}</Btn>}
              <Btn tone="warn" disabled={!y.canRaise} onClick={() => void act({ type: "raise", to: raiseTo })}>{view.currentBet > 0 ? "Raise to" : "Bet"} {fmt.format(raiseTo)}</Btn>
              <Btn disabled={y.stack === 0} onClick={() => void act({ type: "allin" })}>All-in {fmt.format(y.maxRaiseTo)}</Btn>
              <span className="ml-auto text-xs text-slate-300">Stack <b className="text-amber-200">{fmt.format(y.stack)}</b></span>
            </div>
            {y.canRaise ? (
              <input type="range" aria-label="Raise amount" min={y.minRaiseTo} max={Math.max(y.minRaiseTo, y.maxRaiseTo)} step={view.blinds.small} value={raiseTo} onChange={(e) => setRaise(Number(e.target.value))} className="w-full accent-amber-400" />
            ) : null}
          </div>
        ) : y.busted || y.sitOut ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-slate-200">{y.busted ? "You're out of chips." : "You're sitting out."}</p>
            {y.stack >= view.blinds.big && y.sitOut ? <Btn tone="go" onClick={() => void act({ type: "sitin" })}>Sit back in</Btn> : null}
            <div className="ml-auto flex items-center gap-2">
              <input type="number" aria-label="Rebuy amount" min={1} value={rebuy} onChange={(e) => setRebuy(Number(e.target.value))} className="w-24 rounded-lg border border-white/15 bg-black/40 px-2 py-1.5 text-sm text-white" />
              <Btn tone="warn" disabled={rebuy > balance} onClick={() => void act({ type: "rebuy", amount: rebuy })}>Rebuy</Btn>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-slate-300">{view.phase === "idle" ? "Waiting for the next hand…" : "Waiting for the other players…"}</p>
            <span className="ml-auto text-xs text-slate-300">Stack <b className="text-amber-200">{fmt.format(y.stack)}</b></span>
            {y.stack < view.buyIn.max ? (
              <div className="flex items-center gap-2">
                <input type="number" aria-label="Rebuy amount" min={1} value={rebuy} onChange={(e) => setRebuy(Number(e.target.value))} className="w-24 rounded-lg border border-white/15 bg-black/40 px-2 py-1.5 text-sm text-white" />
                <Btn disabled={rebuy > balance} onClick={() => void act({ type: "rebuy", amount: rebuy })}>Top up</Btn>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
