"use client";

import { useEffect, useState } from "react";
import { fmtLimit } from "@/lib/casino/limits";
import { AlertTriangle, Coins, DoorOpen, Users } from "lucide-react";
import type { StoredPlayer } from "@/lib/types";
import type { BlackjackView, CasinoGameId, LcrView, LobbyGame, PokerView, RoomEnvelope, RouletteView, ThreeCardView } from "@/lib/casino/views";
import { GAME_INFO } from "@/lib/casino/types";
import TableTalk from "./casino/TableTalk";
import BlackjackTable from "./casino/BlackjackTable";
import LcrTable from "./casino/LcrTable";
import PokerTable from "./casino/PokerTable";
import RouletteTable from "./casino/RouletteTable";
import ThreeCardTable from "./casino/ThreeCardTable";
import { Btn, fmt } from "./casino/shared";
import { useCasino } from "./casino/useCasino";

type Props = { player: StoredPlayer | null; balance: number; onBalance: (balance: number) => void };

function Table({ room, now, balance, act }: { room: RoomEnvelope; now: number; balance: number; act: ReturnType<typeof useCasino>["act"] }) {
  const v = room.view;
  switch (v.game) {
    case "blackjack": return <BlackjackTable view={v as BlackjackView} now={now} balance={balance} act={act} />;
    case "threecard": return <ThreeCardTable view={v as ThreeCardView} now={now} balance={balance} act={act} />;
    case "lcr": return <LcrTable view={v as LcrView} now={now} balance={balance} act={act} />;
    case "roulette": return <RouletteTable view={v as RouletteView} now={now} balance={balance} act={act} />;
    default: return <PokerTable view={v as PokerView} now={now} balance={balance} act={act} />;
  }
}

function GameCard({ game, balance, busy, onJoin }: { game: LobbyGame; balance: number; busy: boolean; onJoin: (id: CasinoGameId, opts?: { buyIn?: number; roomId?: string }) => void }) {
  const poker = game.minBuyIn !== undefined && game.maxBuyIn !== undefined;
  const min = game.minBuyIn ?? 0;
  const max = game.maxBuyIn ?? 0;
  const [buyIn, setBuyIn] = useState(Math.min(max, Math.max(min, 500)));
  const humans = game.rooms.reduce((n, r) => n + r.humans, 0);
  const tooPoor = poker && balance < min;
  return (
    <div className="flex flex-col rounded-3xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-xl">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-xl font-black text-white"><span aria-hidden className="mr-2">{game.emoji}</span>{game.name}</h3>
        <span className="flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-bold text-slate-200"><Users className="h-3 w-3" aria-hidden />{humans}</span>
      </div>
      <p className="mt-2 flex-1 text-sm text-slate-300">{game.blurb}</p>
      {poker ? (
        <label className="mt-3 flex items-center gap-2 text-xs text-slate-300">
          Buy-in
          <input type="number" min={min} max={max} value={buyIn} onChange={(e) => setBuyIn(Number(e.target.value))} className="w-24 rounded-lg border border-white/15 bg-black/40 px-2 py-1.5 text-sm text-white" />
          <span className="text-slate-500">from {fmt.format(min)}, {fmtLimit(max)} max</span>
        </label>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Btn tone="go" disabled={busy || tooPoor} onClick={() => onJoin(game.id, poker ? { buyIn } : {})}>Take a seat</Btn>
        {game.rooms.map((r) => (
          <Btn key={r.id} disabled={busy || tooPoor || r.humans >= game.capacity} onClick={() => onJoin(game.id, { ...(poker ? { buyIn } : {}), roomId: r.id })}>
            Room {r.number} · {r.humans}/{game.capacity}
          </Btn>
        ))}
      </div>
      {tooPoor ? <p className="mt-2 text-xs text-amber-200">You need at least {fmt.format(min)} clicks to sit down here.</p> : null}
    </div>
  );
}

export default function CasinoPanel({ player, balance, onBalance }: Props) {
  const { lobby, room, skew, error, busy, join, act, leave, clearError } = useCasino(player, onBalance);
  const [clock, setClock] = useState(() => Date.now());
  // A steady clock for countdowns; the server skew keeps every player's timers in step.
  useEffect(() => {
    const t = window.setInterval(() => setClock(Date.now()), 250);
    return () => window.clearInterval(t);
  }, []);
  const now = clock + skew;

  if (!player) {
    return <p className="rounded-2xl border border-white/10 bg-white/5 p-6 text-center text-sm text-slate-300">Sign in to take a seat at the tables.</p>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/25 bg-gradient-to-r from-amber-500/15 via-fuchsia-500/10 to-indigo-500/15 px-4 py-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-amber-300">The Big Casino</p>
          <p className="text-sm font-semibold text-slate-100">Every chip is a click. Win big, lose big — your leaderboard score moves with your luck. Everything the casino wins goes into the public Lottery pot.</p>
        </div>
        <span className="flex items-center gap-2 rounded-full border border-amber-300/30 bg-black/30 px-4 py-2 text-lg font-black text-amber-200">
          <Coins className="h-5 w-5" aria-hidden />{fmt.format(balance)}<span className="text-xs font-semibold text-slate-400">clicks</span>
        </span>
      </div>

      {error ? (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-2.5 text-sm font-semibold text-rose-100">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={clearError} className="text-xs font-black uppercase text-rose-200 hover:text-white">Dismiss</button>
        </div>
      ) : null}

      {room ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-3 text-2xl font-black text-white">
              <span aria-hidden>{GAME_INFO[room.game].emoji}</span>{GAME_INFO[room.game].name}
              <span className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold text-slate-200">Room {room.number}</span>
            </h2>
            <Btn disabled={busy} onClick={() => void leave()}><DoorOpen className="mr-1.5 inline h-3.5 w-3.5" aria-hidden />Leave table</Btn>
          </div>
          <Table room={room} now={now} balance={balance} act={act} />
          <TableTalk chat={room.chat} />
        </div>
      ) : !lobby ? (
        <p className="py-10 text-center text-sm text-slate-400">Opening the casino…</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {lobby.games.map((g) => <GameCard key={g.id} game={g} balance={balance} busy={busy} onJoin={(id, opts) => void join(id, opts)} />)}
        </div>
      )}
    </div>
  );
}
