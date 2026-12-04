"use client";

import { useState } from "react";
import { fmtLimit } from "@/lib/casino/limits";
import type { BjSeatView, BlackjackView, CasinoAction } from "@/lib/casino/views";
import { Btn, CardRow, ChipPicker, Outcome, PhasePill, Stake, fmt, secondsLeft } from "./shared";
import { OvalTable, PlayerSeat, youInMiddle } from "./table";
import { Who } from "./shared";

type Props = { view: BlackjackView; now: number; balance: number; act: (a: CasinoAction) => Promise<boolean> };

function Seat({ seat }: { seat: BjSeatView }) {
  return (
    <PlayerSeat
      active={seat.hands.some((h) => h.canHit)}
      top={
        seat.hands.length ? (
          <div className="flex flex-col items-center gap-1">
            {seat.hands.map((h, i) => (
              <div key={i} className="flex flex-col items-center gap-0.5">
                <CardRow cards={h.cards} size="xs" overlap />
                <span className="text-[10px] font-bold text-white/80">
                  {h.value}
                  {h.soft && h.value <= 21 ? " soft" : ""}
                  {seat.hands.length > 1 ? ` · ${fmt.format(h.bet)}` : ""}
                </span>
                <Outcome outcome={h.outcome} payout={h.payout} bet={h.bet} />
              </div>
            ))}
          </div>
        ) : null
      }
      tag={<Who name={seat.name} emoji={seat.emoji} bot={seat.bot} you={seat.you} />}
      bottom={seat.hands.length ? null : seat.bet > 0 ? <Stake amount={seat.bet} /> : <span className="text-[10px] text-white/40">Waiting for the deal</span>}
    />
  );
}

export default function BlackjackTable({ view, now, balance, act }: Props) {
  const [chip, setChip] = useState(25);
  const left = secondsLeft(view.endsAt, now);
  const me = view.you;
  const live = me?.hands.findIndex((h) => h.canHit) ?? -1;
  const hand = live >= 0 && me ? me.hands[live] : null;
  const seats = youInMiddle([...(me ? [me] : []), ...view.others]);
  const label = { betting: "Place your bet", playing: "Play your hand", dealer: "Dealer plays", result: "Round over" }[view.phase];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PhasePill label={label} seconds={left} tone={view.phase === "betting" ? "teal" : "amber"} />
        <p className="text-xs text-slate-400">
          {view.humans} player{view.humans === 1 ? "" : "s"} + {view.bots} bots · bets from {fmt.format(view.limits.minBet)}, {fmtLimit(view.limits.maxBet)} max · blackjack pays 3:2 · dealer stands on 17
        </p>
      </div>
      <OvalTable
        caption="Blackjack pays 3 to 2"
        center={
          <>
            <span className="rounded-full bg-black/40 px-3 py-1 text-[10px] font-black uppercase tracking-[0.25em] text-emerald-100">Dealer{view.dealerValue !== null ? ` · ${view.dealerValue}` : ""}</span>
            {view.dealer.length ? <CardRow cards={view.dealer} size="sm" /> : <span className="text-xs text-white/40">Waiting for bets</span>}
          </>
        }
        seats={seats.map((s) => ({ key: s.id, node: <Seat seat={s} /> }))}
      />
      <div className="rounded-2xl border border-white/10 bg-black/30 p-4">
        {view.phase === "betting" && me ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="w-full text-sm text-slate-200">
              {me.bet > 0 ? `Bet of ${fmt.format(me.bet)} is in — cards are dealt when the timer ends.` : "Pick a chip, then add it to your bet."}
            </p>
            <ChipPicker value={chip} onChange={setChip} balance={balance} />
            <div className="ml-auto flex items-center gap-2">
              <span className="text-xs text-slate-300">Bet: <b className="text-amber-200">{fmt.format(me.bet)}</b></span>
              <Btn tone="go" disabled={chip > balance} onClick={() => void act({ type: "bet", amount: chip })}>Add {fmt.format(chip)}</Btn>
              <Btn disabled={me.bet === 0} onClick={() => void act({ type: "clear" })}>Clear</Btn>
            </div>
          </div>
        ) : view.phase === "playing" && hand ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-2 text-sm text-slate-200">Your hand: <b className="text-white">{hand.value}</b></span>
            <Btn tone="go" onClick={() => void act({ type: "hit", hand: live })}>Hit</Btn>
            <Btn tone="warn" onClick={() => void act({ type: "stand", hand: live })}>Stand</Btn>
            <Btn disabled={!hand.canDouble || hand.bet > balance} onClick={() => void act({ type: "double", hand: live })}>Double</Btn>
            <Btn disabled={!hand.canSplit || hand.bet > balance} onClick={() => void act({ type: "split", hand: live })}>Split</Btn>
          </div>
        ) : (
          <p className="text-sm text-slate-300">
            {!me ? "Spectating…" : view.phase === "result" ? "Next hand starts shortly." : me.hands.length === 0 ? "You're sitting this hand out — bet next round." : "Waiting for the other players…"}
          </p>
        )}
      </div>
    </div>
  );
}
