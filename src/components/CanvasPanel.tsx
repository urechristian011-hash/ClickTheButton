"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Coins, Minus, Paintbrush, Plus } from "lucide-react";
import { CLICK_BONUS_PER_SQUARE, WALL, WALL_PALETTE, clickValue, decayPrice, idleSteps, quoteBatch } from "@/lib/wall/rules";
import type { WallPaintResult, WallView } from "@/lib/wall/service";
import type { StoredPlayer } from "@/lib/types";
import { createPollGate } from "@/lib/pollGate";
import { getClue } from "@/lib/puzzle/client";

type Props = { player: StoredPlayer | null; balance: number; onBalance: (balance: number) => void; onSquares?: (squares: number) => void };
type Owner = { name: string; emoji: string };
type Rect = { x0: number; y0: number; x1: number; y1: number };

const fmt = new Intl.NumberFormat("en-US");
const ZOOMS = [3, 5, 8, 12, 16];
const BRUSHES = [1, 3, 5, 10, 17];

async function post<T>(player: StoredPlayer, path: string, extra: Record<string, unknown>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(`/api/wall${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({ playerId: player.id, secret: player.secret, ...extra }),
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) return { ok: false, error: data.error ?? "Something went wrong." };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Can't reach the wall — check your connection." };
  }
}

export default function CanvasPanel({ player, balance, onBalance, onSquares }: Props) {
  const [cells, setCells] = useState<Map<number, { o: string | null; c: number }>>(() => new Map());
  const [owners, setOwners] = useState<Map<string, Owner>>(() => new Map());
  const [meta, setMeta] = useState({ claimed: 0, squares: WALL.w * WALL.h, price: WALL.basePrice as number, you: 0, top: [] as WallView["top"], lastBuyAt: 0, priceBase: 0, skew: 0 });
  // re-render every 30 s so the falling price stays current between polls
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => { const t = window.setInterval(() => setNowMs(Date.now()), 30_000); return () => window.clearInterval(t); }, []);
  const idleMs = meta.lastBuyAt && nowMs ? Math.max(0, nowMs + meta.skew - meta.lastBuyAt) : 0;
  const priceNow = meta.lastBuyAt ? decayPrice(meta.priceBase, idleMs) : meta.price;
  const dropped = idleSteps(idleMs) > 0;
  const [loaded, setLoaded] = useState(false);
  const [color, setColor] = useState(11);
  const [zoom, setZoom] = useState(8);
  const [brush, setBrush] = useState(3);
  const [sel, setSel] = useState<Rect | null>(null);
  const [msg, setMsg] = useState<{ text: string; good: boolean } | null>(null);
  const [spot, setSpot] = useState<{ col: number; row: number; text: string } | null>(null);
  useEffect(() => {
    let live = true;
    void getClue(player, "square").then((c) => { if (live && typeof c.text === "string" && typeof c.col === "number" && typeof c.row === "number") setSpot({ col: c.col, row: c.row, text: c.text }); });
    return () => { live = false; };
  }, [player]);
  const [busy, setBusy] = useState(false);

  const base = useRef<HTMLCanvasElement | null>(null);
  const overlay = useRef<HTMLCanvasElement | null>(null);
  const since = useRef<number | null>(null);
  const playerRef = useRef(player);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  useEffect(() => { playerRef.current = player; });

  const load = useCallback(async () => {
    const current = playerRef.current;
    if (!current) return;
    const res = await post<{ wall: WallView }>(current, "", { since: since.current });
    if (!res.ok) return;
    const view = res.data.wall;
    since.current = view.serverNow - 3000;
    setOwners((prev) => {
      if (view.owners.length === 0 && !view.full) return prev;
      const next = view.full ? new Map<string, Owner>() : new Map(prev);
      for (const o of view.owners) next.set(o.id, { name: o.name, emoji: o.emoji });
      return next;
    });
    setCells((prev) => {
      if (!view.full && view.cells.length === 0) return prev;
      const next = view.full ? new Map<number, { o: string | null; c: number }>() : new Map(prev);
      for (const [idx, ownerIdx, c] of view.cells) {
        const ownerId = ownerIdx >= 0 ? view.owners[ownerIdx].id : null;
        if (ownerId === null) next.delete(idx);
        else next.set(idx, { o: ownerId, c });
      }
      return next;
    });
    setMeta({ claimed: view.claimed, squares: view.squares, price: view.price, you: view.you.squares, top: view.top, lastBuyAt: view.lastBuyAt, priceBase: view.priceBase, skew: view.serverNow - Date.now() });
    setNowMs(Date.now());
    onSquares?.(view.you.squares);
    setLoaded(true);
  }, [onSquares]);

  useEffect(() => {
    if (!player) return;
    void load();
    const gate = createPollGate();
    const timer = window.setInterval(() => { if (gate()) void load(); }, 4000);
    return () => window.clearInterval(timer);
  }, [player, load]);

  const myId = player?.id ?? "";

  // the wall itself
  useEffect(() => {
    const el = base.current;
    if (!el) return;
    const g = el.getContext("2d");
    if (!g) return;
    g.fillStyle = "#0b1020";
    g.fillRect(0, 0, el.width, el.height);
    const gap = zoom >= 8 ? 1 : 0;
    if (zoom >= 8) {
      g.fillStyle = "rgba(255,255,255,0.045)";
      for (let y = 0; y < WALL.h; y += 1) for (let x = 0; x < WALL.w; x += 1) g.fillRect(x * zoom, y * zoom, zoom - gap, zoom - gap);
    }
    for (const [idx, cell] of cells) {
      const x = idx % WALL.w;
      const y = Math.floor(idx / WALL.w);
      g.fillStyle = WALL_PALETTE[cell.c];
      g.fillRect(x * zoom, y * zoom, zoom - gap, zoom - gap);
      if (zoom >= 8 && cell.o === myId) {
        g.fillStyle = "rgba(255,255,255,0.95)";
        g.fillRect(x * zoom, y * zoom, 3, 3);
      }
    }
  }, [cells, zoom, myId]);

  // the selection
  useEffect(() => {
    const el = overlay.current;
    if (!el) return;
    const g = el.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, el.width, el.height);
    if (!sel) return;
    g.fillStyle = "rgba(251,191,36,0.25)";
    g.strokeStyle = "#fbbf24";
    g.lineWidth = 2;
    const x = sel.x0 * zoom;
    const y = sel.y0 * zoom;
    const w = (sel.x1 - sel.x0 + 1) * zoom;
    const h = (sel.y1 - sel.y0 + 1) * zoom;
    g.fillRect(x, y, w, h);
    g.strokeRect(x + 1, y + 1, w - 2, h - 2);
  }, [sel, zoom]);

  const cellAt = (e: React.PointerEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * WALL.w);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * WALL.h);
    return { x: Math.min(WALL.w - 1, Math.max(0, x)), y: Math.min(WALL.h - 1, Math.max(0, y)) };
  };

  const brushRect = (cx: number, cy: number): Rect => {
    const half = Math.floor((brush - 1) / 2);
    const x0 = Math.min(Math.max(0, cx - half), WALL.w - brush);
    const y0 = Math.min(Math.max(0, cy - half), WALL.h - brush);
    return { x0, y0, x1: Math.min(WALL.w - 1, x0 + brush - 1), y1: Math.min(WALL.h - 1, y0 + brush - 1) };
  };

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const c = cellAt(e);
    drag.current = { x: c.x, y: c.y, moved: false };
    setSel(brushRect(c.x, c.y));
    if (e.pointerType === "mouse") e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerType !== "mouse") return;
    const c = cellAt(e);
    if (c.x === d.x && c.y === d.y && !d.moved) return;
    d.moved = true;
    const rect: Rect = { x0: Math.min(d.x, c.x), y0: Math.min(d.y, c.y), x1: Math.max(d.x, c.x), y1: Math.max(d.y, c.y) };
    if ((rect.x1 - rect.x0 + 1) * (rect.y1 - rect.y0 + 1) <= WALL.maxBatch) setSel(rect);
  };
  const onUp = () => { drag.current = null; };

  const quote = useMemo(() => {
    if (!sel) return null;
    const list: { owned: "none" | "mine" | "other" }[] = [];
    let mine = 0, other = 0, none = 0;
    for (let y = sel.y0; y <= sel.y1; y += 1) {
      for (let x = sel.x0; x <= sel.x1; x += 1) {
        const cell = cells.get(y * WALL.w + x);
        const owned = !cell?.o ? "none" : cell.o === myId ? "mine" : "other";
        list.push({ owned });
        if (owned === "mine") mine += 1; else if (owned === "other") other += 1; else none += 1;
      }
    }
    const single = list.length === 1 && sel ? cells.get(sel.y0 * WALL.w + sel.x0) : undefined;
    return { count: list.length, mine, other, none, ...quoteBatch(list, meta.claimed, priceNow), single };
  }, [sel, cells, meta.claimed, myId, priceNow]);

  const paint = async () => {
    if (!player || !sel || busy) return;
    const list: { x: number; y: number }[] = [];
    for (let y = sel.y0; y <= sel.y1; y += 1) for (let x = sel.x0; x <= sel.x1; x += 1) list.push({ x, y });
    setBusy(true);
    const res = await post<WallPaintResult>(player, "/paint", { cells: list, color });
    setBusy(false);
    if (!res.ok) { setMsg({ text: res.error, good: false }); return; }
    onBalance(res.data.balance);
    setMsg({ text: `Painted ${res.data.count} square${res.data.count === 1 ? "" : "s"} for ${fmt.format(res.data.cost)} clicks${res.data.paid ? ` — ${fmt.format(res.data.paid)} went to previous owners` : ""}.`, good: true });
    await load();
  };

  if (!player) {
    return <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-8 text-center text-slate-300">Log in to buy squares on the wall — they cost clicks.</div>;
  }

  const pct = Math.min(100, (meta.claimed / meta.squares) * 100);
  const owner = quote?.single?.o ? owners.get(quote.single.o) : undefined;
  const pxW = WALL.w * zoom;
  const pxH = WALL.h * zoom;

  return (
    <section className="space-y-4" aria-label="Canvas">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-cyan-300/25 bg-gradient-to-r from-cyan-500/15 via-indigo-500/10 to-fuchsia-500/15 px-5 py-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.35em] text-cyan-200">The Wall</p>
          <p className="text-sm text-slate-200">{fmt.format(WALL.w)}×{fmt.format(WALL.h)} squares, one canvas for everyone. The more squares are claimed, the pricier the next one gets.</p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-cyan-300/30 bg-black/30 px-4 py-2">
          <Coins className="h-4 w-4 text-amber-300" aria-hidden />
          <span className="tabular text-lg font-black text-amber-200">{fmt.format(balance)}</span>
          <span className="text-xs text-slate-400">clicks</span>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Price per square now</p>
          <p className="tabular text-2xl font-black text-amber-200" data-testid="price">{fmt.format(priceNow)} <span className="text-sm font-bold text-slate-400">clicks</span></p>
          <p className="text-[11px] text-slate-500">{dropped ? "📉 Nobody has bought in a while, so it fell. " : ""}+1 for every {WALL.squaresPerStep} squares claimed</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 sm:col-span-2">
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Claimed</p>
          <p className="tabular text-2xl font-black text-white" data-testid="claimed">{fmt.format(meta.claimed)} <span className="text-sm font-bold text-slate-400">of {fmt.format(meta.squares)} squares · you own {fmt.format(meta.you)}</span></p>
          <p className="mt-1 text-[11px] text-emerald-300" data-testid="click-bonus">Each square you own makes every click worth +{CLICK_BONUS_PER_SQUARE} more — your clicks are worth ×{clickValue(meta.you).toFixed(3)}.</p>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-black/40"><div className="h-full bg-gradient-to-r from-cyan-400 to-fuchsia-500" style={{ width: `${Math.max(pct, meta.claimed ? 1 : 0)}%` }} /></div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Paint colour">
          {WALL_PALETTE.map((hex, i) => (
            <button key={hex} type="button" role="radio" aria-checked={color === i} aria-label={`Colour ${i + 1}`} onClick={() => setColor(i)}
              className={`h-7 w-7 rounded-md border-2 transition ${color === i ? "scale-110 border-white" : "border-white/20"}`} style={{ background: hex }} />
          ))}
        </div>
        <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Brush size">
          <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Brush</span>
          {BRUSHES.map((b) => (
            <button key={b} type="button" role="radio" aria-checked={brush === b} onClick={() => setBrush(b)}
              className={`rounded-full border px-2.5 py-1 text-xs font-bold ${brush === b ? "border-amber-300 bg-amber-300/20 text-amber-100" : "border-white/15 text-slate-300 hover:bg-white/10"}`}>
              {b}×{b}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Zoom</span>
          <button type="button" aria-label="Zoom out" disabled={zoom === ZOOMS[0]} onClick={() => setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)])} className="rounded-full border border-white/15 p-1.5 text-slate-200 hover:bg-white/10 disabled:opacity-30"><Minus className="h-3.5 w-3.5" aria-hidden /></button>
          <span className="tabular w-8 text-center text-xs font-bold text-slate-200">{zoom}px</span>
          <button type="button" aria-label="Zoom in" disabled={zoom === ZOOMS[ZOOMS.length - 1]} onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + 1)])} className="rounded-full border border-white/15 p-1.5 text-slate-200 hover:bg-white/10 disabled:opacity-30"><Plus className="h-3.5 w-3.5" aria-hidden /></button>
        </div>
      </div>

      <div className="max-h-[68vh] overflow-auto rounded-2xl border border-white/10 bg-black/40">
        {!loaded ? <p className="p-6 text-center text-sm text-slate-400">Loading the wall…</p> : null}
        <div
          className="relative cursor-crosshair select-none"
          style={{ width: pxW, height: pxH, display: loaded ? "block" : "none" }}
          aria-label="Pixel wall"
          role="application"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <canvas ref={base} width={pxW} height={pxH} className="absolute inset-0 [image-rendering:pixelated]" />
          <canvas ref={overlay} width={pxW} height={pxH} className="pointer-events-none absolute inset-0" />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/25 bg-black/30 px-4 py-3">
        <p className="text-sm text-slate-200" aria-live="polite">
          {!quote ? "Click a square to select it, or drag to select a block (up to 300 squares)." : quote.count === 1 ? (
            <>Square ({sel!.x0}, {sel!.y0}) · {quote.single?.o ? <>owned by <b className="text-white">{owner?.emoji} {owner?.name}{quote.single.o === myId ? " (you)" : ""}</b></> : "unclaimed"}</>
          ) : (
            <>{quote.count} squares · {quote.none} unclaimed · {quote.other} taken from others · {quote.mine} yours</>
          )}
          {quote ? <> · <b className="text-amber-200">{fmt.format(quote.cost)} clicks</b></> : null}
          {spot && sel && spot.col >= sel.x0 && spot.col <= sel.x1 && spot.row >= sel.y0 && spot.row <= sel.y1 ? <span className="text-slate-500"> · {spot.text}</span> : null}
        </p>
        <button type="button" disabled={!quote || busy || balance < (quote?.cost ?? 0)} onClick={() => void paint()}
          className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-emerald-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40">
          <Paintbrush className="h-3.5 w-3.5" aria-hidden /> Paint{quote ? ` for ${fmt.format(quote.cost)}` : ""}
        </button>
      </div>

      {msg ? (
        <p role="status" className={`flex items-center gap-2 text-sm font-bold ${msg.good ? "text-emerald-300" : "text-rose-300"}`}>
          {msg.good ? null : <AlertTriangle className="h-4 w-4" aria-hidden />}{msg.text}
        </p>
      ) : null}

      <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-xs text-slate-300">
        <p>
          <b className="text-white">How it works:</b> a square costs the current price (shown above), which rises by 1 click for every {WALL.squaresPerStep} squares claimed across the whole site, and falls {Math.round((1 - WALL.idleFactor) * 100)}% for every hour that nobody buys or takes over a square (after the first quiet hour). A purchase doesn&apos;t reset it: the price just stops falling for an hour and rises by the normal amount.
          Buying a square someone else owns costs the same price and pays them {Math.round(WALL.royaltyPct * 100)}% (the rest is burned). Recolouring your own square costs {WALL.recolorCost}.
          Squares you own have a white corner.
        </p>
        {meta.top.length ? (
          <p className="mt-2">Biggest owners: {meta.top.map((t, i) => <span key={i} className={t.you ? "font-bold text-amber-200" : ""}>{i ? " · " : ""}{t.emoji} {t.name} {fmt.format(t.squares)}</span>)}</p>
        ) : null}
      </div>
    </section>
  );
}
