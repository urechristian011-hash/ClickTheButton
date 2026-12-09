"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Crown, Swords, Trophy, X } from "lucide-react";
import { CUP_START_MS } from "@/lib/duel/rules";
import type { BoardView, CupMatch, CupSide, CupView } from "@/lib/duel/service";
import type { StoredPlayer } from "@/lib/types";

type Props = { player: StoredPlayer | null; isAdmin: boolean; access: boolean };

const fmt = new Intl.NumberFormat("en-US");
const startLabel = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Denver", timeZoneName: "short" }).format(CUP_START_MS);
const localLabel = () => new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(CUP_START_MS);

function countdown(ms: number): string {
  if (ms <= 0) return "now";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return d > 0 ? `${d}d ${h}h ${m}m` : h > 0 ? `${h}h ${m}m ${sec}s` : `${m}m ${sec}s`;
}

/** The announcement strip shown on every tab until the day after the cup starts. */
export function WorldCupBanner({ onOpen }: { onOpen: () => void }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const t0 = window.setTimeout(() => setNow(Date.now()), 0);
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { window.clearTimeout(t0); window.clearInterval(t); };
  }, []);
  if (now === null || now > CUP_START_MS + 24 * 3600_000) return null;
  const left = CUP_START_MS - now;
  return (
    <div role="status" className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/40 bg-gradient-to-r from-amber-500/20 via-rose-500/15 to-indigo-500/20 px-4 py-3">
      <p className="text-sm font-semibold text-amber-50">
        <Trophy className="mr-2 inline h-4 w-4 text-amber-300" aria-hidden />
        The Dusk Duel World Cup starts {startLabel}{left > 0 ? <> — in <b className="tabular">{countdown(left)}</b></> : " — it's on!"}. Your best Dusk Duel score sets your seed.
      </p>
      <button type="button" onClick={onOpen} className="rounded-full border border-amber-200/50 bg-amber-400/20 px-4 py-1.5 text-xs font-black uppercase tracking-wide text-white hover:bg-amber-400/35">Open the World Cup</button>
    </div>
  );
}

async function post<T>(url: string, player: StoredPlayer, extra: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({ playerId: player.id, secret: player.secret, ...extra }),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

function Side({ s, won, lost }: { s: CupSide; won: boolean; lost: boolean }) {
  if (!s) return <div className="px-2 py-1 text-xs text-slate-500">—</div>;
  return (
    <div className={`flex items-center gap-2 px-2 py-1 text-sm ${won ? "font-black text-amber-200" : lost ? "text-slate-500 line-through" : "text-slate-100"} ${s.you ? "rounded bg-indigo-500/25" : ""}`}>
      <span className="w-5 text-right text-[10px] tabular text-slate-400">{s.seed ?? ""}</span>
      <span aria-hidden>{s.emoji}</span>
      <span className="truncate">{s.name}</span>
      {won ? <Crown className="ml-auto h-3.5 w-3.5 text-amber-300" aria-label="winner" /> : null}
    </div>
  );
}

function MatchCard({ m, isAdmin, onPlay, onPick, retry }: { m: CupMatch; isAdmin: boolean; onPlay: (m: CupMatch) => void; onPick: (m: CupMatch, id: string) => void; retry: boolean }) {
  const mine = !!m.room;
  return (
    <div className={`rounded-xl border p-1.5 ${m.status === "disputed" ? "border-rose-400/60 bg-rose-500/10" : mine && m.status === "ready" ? "border-indigo-300/60 bg-indigo-500/10" : "border-white/10 bg-white/[0.04]"}`}>
      <Side s={m.a} won={!!m.winnerId && m.winnerId === m.a?.id} lost={!!m.winnerId && m.winnerId !== m.a?.id} />
      <Side s={m.b} won={!!m.winnerId && m.winnerId === m.b?.id} lost={!!m.winnerId && m.winnerId !== m.b?.id} />
      {m.bye ? <p className="px-2 text-[10px] uppercase tracking-wide text-slate-500">bye</p> : null}
      {m.status === "disputed" ? <p className="px-2 pt-1 text-[11px] text-rose-200">Players disagree. An admin will decide.</p> : null}
      {mine && m.status === "ready" ? (
        <button type="button" onClick={() => onPlay(m)} className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-500 px-2 py-1.5 text-xs font-black uppercase tracking-wide text-white hover:bg-indigo-400">
          <Swords className="h-3.5 w-3.5" aria-hidden />{m.youReported ? (retry ? "Report again" : "Waiting for result") : "Play your match"}
        </button>
      ) : null}
      {isAdmin && (m.status === "disputed" || m.status === "ready") && m.a && m.b ? (
        <div className="mt-1 flex gap-1">
          {[m.a, m.b].map((s) => (
            <button key={s.id} type="button" onClick={() => onPick(m, s.id)} className="flex-1 truncate rounded-md border border-amber-300/40 bg-amber-400/15 px-1.5 py-1 text-[10px] font-bold text-amber-100 hover:bg-amber-400/30">{s.name} wins</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function WorldCupPanel({ player, isAdmin, access }: Props) {
  const [cup, setCup] = useState<CupView | null>(null);
  const [board, setBoard] = useState<BoardView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [skew, setSkew] = useState(0);
  const [playing, setPlaying] = useState<CupMatch | null>(null);
  const [sent, setSent] = useState<"idle" | "sending" | "ok" | "failed">("idle");
  const frame = useRef<HTMLIFrameElement>(null);
  const playingRef = useRef<CupMatch | null>(null);
  useEffect(() => { playingRef.current = playing; }, [playing]);
  const playerRef = useRef(player);
  useEffect(() => { playerRef.current = player; }, [player]);

  const load = useCallback(async () => {
    const p = playerRef.current;
    if (!p || !access) return;
    try {
      const [c, b] = await Promise.all([post<CupView>("/api/duel/cup", p), post<BoardView>("/api/duel/score", p, { board: true })]);
      setCup(c);
      setBoard(b);
      setSkew(c.serverNow - Date.now());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the World Cup.");
    }
  }, [access]);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, playing ? 15000 : 6000);
    return () => window.clearInterval(t);
  }, [load, playing]);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const report = useCallback(async (m: CupMatch, won: boolean) => {
    const p = playerRef.current;
    if (!p) return;
    const opp = m.a?.you ? m.b : m.a;
    const winner = won ? p.id : opp?.id;
    if (!winner) return;
    setSent("sending");
    try {
      await post("/api/duel/cup/report", p, { matchId: m.id, winnerId: winner });
      setSent("ok");
      void load();
    } catch {
      setSent("failed");
    }
  }, [load]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const d = e.data as { type?: unknown; won?: unknown } | null;
      const m = playingRef.current;
      if (!d || !m) return;
      if (d.type === "bb-cup" && typeof d.won === "boolean") void report(m, d.won);
      else if (d.type === "bb-cup-exit") { setPlaying(null); setSent("idle"); void load(); }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [report, load]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); setError(null); await load(); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong."); } finally { setBusy(false); }
  };
  const resolve = (m: CupMatch, winnerId: string) => {
    const p = playerRef.current;
    if (!p) return;
    void act(() => post("/api/admin/duel", p, { matchId: m.id, winnerId }));
  };

  const startsAt = cup?.startsAt ?? CUP_START_MS;
  const left = startsAt - (now + skew);

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-amber-300/30 bg-gradient-to-br from-amber-500/15 via-rose-500/10 to-indigo-500/15 p-6">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-200">Dusk Duel</p>
        <h2 className="mt-1 flex items-center gap-2 text-3xl font-black text-white"><Trophy className="h-7 w-7 text-amber-300" aria-hidden />World Cup</h2>
        <p className="mt-2 text-sm text-slate-200">Single elimination, best of three, live against another player. Starts <b>{startLabel}</b> <span className="text-slate-400">({localLabel()} for you)</span>.</p>
        <p className="mt-3 text-2xl font-black tabular text-amber-100">{cup?.status === "open" || !cup ? (left > 0 ? `Starts in ${countdown(left)}` : "Starting…") : cup.status === "running" ? "The cup is live" : "The cup is over"}</p>
        <p className="mt-3 text-xs text-slate-300">Seeds come from your best Dusk Duel score before the start: win matches against the bot in the Games tab (faster and cleaner wins score higher). The best scores get the top seeds, and the top seeds meet the lowest seeds first. Don&apos;t have a friend nearby? Split screen on the Games tab lets two people play on one screen.</p>
        {!player ? <p className="mt-3 text-sm text-amber-100">Log in to enter.</p> : !access ? <p className="mt-3 text-sm text-amber-100">The cup is for approved play testers. Apply from the Games tab.</p> : null}
        {cup && player && access ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {cup.status === "open" ? (
              cup.you.registered ? (
                <>
                  <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-sm font-bold text-emerald-200">You&apos;re in</span>
                  <button type="button" disabled={busy} onClick={() => void act(() => post("/api/duel/cup/register", player, { leave: true }))} className="rounded-full border border-white/15 px-4 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10 disabled:opacity-50">Pull out</button>
                </>
              ) : (
                <button type="button" disabled={busy} onClick={() => void act(() => post("/api/duel/cup/register", player))} className="rounded-full bg-amber-400 px-6 py-2 text-sm font-black uppercase tracking-wide text-slate-900 hover:bg-amber-300 disabled:opacity-50">Enter the World Cup</button>
              )
            ) : cup.you.registered ? (
              <span className="rounded-full bg-indigo-500/25 px-3 py-1 text-sm font-bold text-indigo-100">You&apos;re seed #{cup.you.seed}</span>
            ) : (
              <span className="text-sm text-slate-300">Registration closed when the cup started.</span>
            )}
            <span className="text-xs text-slate-300">{cup.entrants} {cup.entrants === 1 ? "player" : "players"} entered{cup.you.best ? <> · your best score <b className="tabular">{fmt.format(cup.you.best)}</b>{cup.you.rank ? <> (#{cup.you.rank})</> : null}</> : " · play Dusk Duel to get a seed"}</span>
          </div>
        ) : null}
        {cup?.champion ? <p className="mt-4 flex items-center gap-2 text-lg font-black text-amber-200"><Crown className="h-5 w-5" aria-hidden />Champion: {cup.champion.emoji} {cup.champion.name}{cup.champion.you ? " (you!)" : ""}</p> : null}
        {error ? <p role="alert" className="mt-3 text-sm text-rose-300">{error}</p> : null}
      </section>

      {cup && cup.rounds.length > 0 ? (
        <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-5">
          <h3 className="text-lg font-black text-white">Bracket</h3>
          <p className="mt-1 text-xs text-slate-400">Play your match when it shows up. Both players&apos; results are checked against each other; if they disagree, an admin decides. If your opponent never reports, your result stands after 10 minutes.</p>
          <div className="mt-4 overflow-x-auto pb-2">
            <div className="flex min-w-max gap-5">
              {cup.rounds.map((r) => (
                <div key={r.round} className="flex w-56 flex-col justify-around gap-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{r.name}</p>
                  {r.matches.map((m) => (
                    <MatchCard key={m.id} m={m} isAdmin={isAdmin} retry={sent === "failed"} onPlay={(x) => { setSent("idle"); setPlaying(x); }} onPick={resolve} />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-5">
          <h3 className="text-lg font-black text-white">Seeding board</h3>
          <p className="mt-1 text-xs text-slate-400">Best Dusk Duel scores. Locked in when the cup starts.</p>
          {board && board.top.length > 0 ? (
            <ol className="mt-3 space-y-1">
              {board.top.map((e) => (
                <li key={e.rank} className={`flex items-center gap-2 rounded-lg px-2 py-1 text-sm ${e.you ? "bg-indigo-500/25" : ""}`}>
                  <span className="w-6 text-right text-xs tabular text-slate-400">{e.rank}</span>
                  <span aria-hidden>{e.emoji}</span>
                  <span className="truncate text-slate-100">{e.name}</span>
                  <span className="ml-auto tabular font-bold text-amber-200">{fmt.format(e.score)}</span>
                </li>
              ))}
            </ol>
          ) : <p className="mt-3 text-sm text-slate-400">{access ? "No scores yet. Win a match against the bot to get on the board." : "Approved play testers only."}</p>}
        </section>
        {cup && cup.status === "open" ? (
          <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-5">
            <h3 className="text-lg font-black text-white">Who&apos;s in ({cup.entrants})</h3>
            <p className="mt-1 text-xs text-slate-400">In the order they would be seeded right now.</p>
            {cup.field.length > 0 ? (
              <ol className="mt-3 space-y-1">
                {cup.field.map((e, i) => (
                  <li key={i} className={`flex items-center gap-2 rounded-lg px-2 py-1 text-sm ${e.you ? "bg-indigo-500/25" : ""}`}>
                    <span className="w-6 text-right text-xs tabular text-slate-400">{i + 1}</span>
                    <span aria-hidden>{e.emoji}</span>
                    <span className="truncate text-slate-100">{e.name}</span>
                    <span className="ml-auto tabular text-slate-300">{e.score ? fmt.format(e.score) : "no score"}</span>
                  </li>
                ))}
              </ol>
            ) : <p className="mt-3 text-sm text-slate-400">Nobody has entered yet.</p>}
          </section>
        ) : null}
      </div>

      {playing && player ? (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/90 p-3">
          <div className="mb-2 flex items-center justify-between gap-3 text-sm text-slate-200">
            <span>World Cup match: {playing.a?.name} vs {playing.b?.name}. {sent === "sending" ? "Sending result…" : sent === "ok" ? "Result sent." : sent === "failed" ? "Couldn't send the result. Close and use Report again." : "Both of you need to have this window open."}</span>
            <button type="button" onClick={() => { setPlaying(null); setSent("idle"); void load(); }} className="flex items-center gap-1 rounded-full border border-white/20 px-3 py-1 text-xs font-bold hover:bg-white/10"><X className="h-3.5 w-3.5" aria-hidden />Close</button>
          </div>
          <iframe
            ref={frame}
            title="Dusk Duel World Cup match"
            className="w-full flex-1 rounded-xl border border-white/10 bg-black"
            src={`/games/dusk-duel.html?cup=${encodeURIComponent(playing.room ?? "")}&match=${playing.id}&name=${encodeURIComponent(player.name)}`}
            allow="autoplay"
          />
        </div>
      ) : null}
    </div>
  );
}
