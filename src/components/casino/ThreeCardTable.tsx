"use client";

import { useState } from "react";
import { fmtLimit } from "@/lib/casino/limits";
import type { CasinoAction, TcSeatView, ThreeCardView } from "@/lib/casino/views";
import { Btn, CardRow, ChipPicker, PhasePill, Stake, Who, fmt, secondsLeft, signed } from "./shared";
import { OvalTable, PlayerSeat, youInMiddle } from "./table";

type Props = { view: ThreeCardView; now: number; balance: number; act: (a: CasinoAction) => Promise<boolean> };

function Seat({ seat }: { seat: TcSeatView }) {
  const dealt = seat.cards.length > 0;
  return (
    <PlayerSeat
      top={
        dealt ? (
          <div className="flex flex-col items-center gap-1">
            <CardRow cards={seat.cards} size="xs" overlap />
            {seat.handName ? <span className="text-[10px] font-bold text-white/80">{seat.handName}</span> : null}
            {seat.net !== null ? (
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-black ${seat.net > 0 ? "bg-emerald-400 text-slate-950" : seat.net === 0 ? "bg-slate-300 text-slate-900" : "bg-rose-500 text-white"}`}>{signed(seat.net)}</span>
            ) : seat.decision ? (
              <span className="text-[10px] font-black uppercase text-amber-200">{seat.decision === "play" ? "Played" : "Folded"}</span>
            ) : null}
          </div>
        ) : null
      }
      tag={<Who name={seat.name} emoji={seat.emoji} bot={seat.bot} you={seat.you} />}
      bottom={
        <div className="flex items-center gap-1">
          {seat.ante > 0 ? <Stake amount={seat.ante} /> : <span className="text-[10px] text-white/40">No ante</span>}
          {seat.pairPlus > 0 ? <Stake amount={seat.pairPlus} tone="emerald" /> : null}
          {seat.playBet > 0 ? <Stake amount={seat.playBet} tone="rose" /> : null}
        </div>
      }
    />
  );
}

export default function ThreeCardTable({ view, now, balance, act }: Props) {
  const [chip, setChip] = useState(25);
  const left = secondsLeft(view.endsAt, now);
  const me = view.you;
  const seats = youInMiddle([...(me ? [me] : []), ...view.others]);
  const label = { betting: "Place your ante", deciding: "Play or fold", result: "Round over" }[view.phase];
  const canDecide = view.phase === "deciding" && me && me.cards.length > 0 && !me.decision;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PhasePill label={label} seconds={left} tone={view.phase === "betting" ? "teal" : "amber"} />
        <p className="text-xs text-slate-400">
          {view.humans} player{view.humans === 1 ? "" : "s"} + {view.bots} bots · ante from {fmt.format(view.limits.minBet)}, {fmtLimit(view.limits.maxAnte)} max · dealer qualifies with Q-high
        </p>
      </div>
      <OvalTable
        caption="Three Card Poker · ante · play · pair plus"
        center={
          <>
            <span className="rounded-full bg-black/40 px-3 py-1 text-[10px] font-black uppercase tracking-[0.25em] text-emerald-100">
              Dealer{view.dealerHand ? ` · ${view.dealerHand}` : ""}
            </span>
            {view.dealer.length ? <CardRow cards={view.dealer} size="sm" /> : <span className="text-xs text-white/40">Waiting for antes</span>}
            {view.dealerQualifies === false ? <span className="text-[11px] font-bold text-amber-200">Dealer doesn’t qualify</span> : null}
          </>
        }
        seats={seats.map((s) => ({ key: s.id, node: <Seat seat={s} /> }))}
      />
      <div className="rounded-2xl border border-white/10 bg-black/30 p-4">
        {view.phase === "betting" && me ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="w-full text-sm text-slate-200">
              Ante <b className="text-amber-200">{fmt.format(me.ante)}</b> · Pair Plus <b className="text-emerald-200">{fmt.format(me.pairPlus)}</b>
              {me.ante === 0 ? " — place an ante to play." : ""}
            </p>
            <ChipPicker value={chip} onChange={setChip} balance={balance} />
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Btn tone="go" disabled={chip > balance} onClick={() => void act({ type: "ante", amount: chip })}>Ante +{fmt.format(chip)}</Btn>
              <Btn tone="warn" disabled={chip > balance || me.ante === 0} onClick={() => void act({ type: "pairplus", amount: chip })}>Pair Plus +{fmt.format(chip)}</Btn>
              <Btn disabled={me.ante + me.pairPlus === 0} onClick={() => void act({ type: "clear" })}>Clear</Btn>
            </div>
          </div>
        ) : canDecide && me ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-2 text-sm text-slate-200">{me.handName}. Play costs another <b className="text-amber-200">{fmt.format(me.ante)}</b>.</span>
            <Btn tone="go" disabled={me.ante > balance} onClick={() => void act({ type: "play" })}>Play</Btn>
            <Btn tone="danger" onClick={() => void act({ type: "fold" })}>Fold</Btn>
          </div>
        ) : (
          <p className="text-sm text-slate-300">
            {!me ? "Spectating…" : view.phase === "result" ? "Next hand starts shortly." : me.cards.length === 0 ? "You sat this hand out — ante up next round." : "Waiting for the other players…"}
          </p>
        )}
      </div>
    </div>
  );
}
