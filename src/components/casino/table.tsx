"use client";

import type { ReactNode } from "react";

export type SeatSpec = { key: string; node: ReactNode };

/** A ring of seat coordinates (percent of the box), starting at the bottom-centre and going round. */
function ringPoint(i: number, n: number, rx: number, ry: number, cx = 50, cy = 50) {
  const a = Math.PI / 2 + (i * 2 * Math.PI) / n;
  return { left: cx + rx * Math.cos(a), top: cy + ry * Math.sin(a) };
}
/** A shallow arc across the bottom, left to right. */
function arcPoint(i: number, n: number) {
  const t = n === 1 ? 0.5 : i / (n - 1);
  const a = Math.PI * (0.88 - 0.76 * t); // ~158° → ~22°
  return { left: 50 + 46 * Math.cos(a), top: 30 + 52 * Math.sin(a) };
}

/**
 * A felt table with a wooden rail. On wide screens the seats sit round the oval; on phones the felt keeps the
 * middle of the table and the seats stack in a grid beneath it.
 */
export function OvalTable({
  center, seats, layout = "arc", caption, heightClass,
}: {
  center: ReactNode; seats: SeatSpec[]; layout?: "arc" | "ring"; caption?: string; heightClass?: string;
}) {
  const ring = layout === "ring";
  return (
    <div>
      <div className={`relative mx-auto hidden w-full max-w-4xl sm:block ${heightClass ?? (ring ? "h-[580px]" : "h-[500px]")}`}>
        <div
          className={`absolute inset-x-[3%] rounded-[50%] border-[14px] border-[#4a2410] bg-[radial-gradient(ellipse_at_center,#16a34a_0%,#0f6b34_60%,#0a4a25_100%)] shadow-[0_20px_60px_rgba(0,0,0,0.6),inset_0_0_40px_rgba(0,0,0,0.5)] ${ring ? "bottom-[14%] top-[12%]" : "bottom-[26%] top-0"}`}
        >
          <div className="absolute inset-3 rounded-[50%] border border-amber-200/20" />
          {caption ? (
            <p className={`absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-black uppercase tracking-[0.3em] text-white/25 ${ring ? "top-[66%]" : "top-[46%]"}`}>
              {caption}
            </p>
          ) : null}
          <div className={`absolute inset-x-0 flex flex-col items-center justify-center gap-2 ${ring ? "inset-y-[12%]" : "top-[8%]"}`}>{center}</div>
        </div>
        {seats.map((seat, i) => {
          const p = ring ? ringPoint(i, seats.length, 48, 41) : arcPoint(i, seats.length);
          return (
            <div key={seat.key} className="absolute z-10 -translate-x-1/2 -translate-y-1/2" style={{ left: `${p.left}%`, top: `${p.top}%` }}>
              {seat.node}
            </div>
          );
        })}
      </div>
      <div className="sm:hidden">
        <div className="rounded-[2rem] border-8 border-[#4a2410] bg-[radial-gradient(ellipse_at_center,#16a34a_0%,#0f6b34_70%,#0a4a25_100%)] px-3 py-5 shadow-[inset_0_0_30px_rgba(0,0,0,0.5)]">
          <div className="flex flex-col items-center gap-2">{center}</div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {seats.map((seat) => (
            <div key={seat.key} className="flex justify-center rounded-2xl border border-white/10 bg-white/[0.03] p-2">{seat.node}</div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Put the viewer in the middle of the arc so they sit at the front of the table. */
export function youInMiddle<T extends { you: boolean }>(items: T[]): T[] {
  const me = items.filter((x) => x.you);
  const rest = items.filter((x) => !x.you);
  const mid = Math.floor(rest.length / 2);
  return [...rest.slice(0, mid), ...me, ...rest.slice(mid)];
}

/** Put the viewer first, which is the bottom-centre seat on a ring. */
export function youFirst<T extends { you: boolean }>(items: T[]): T[] {
  return [...items.filter((x) => x.you), ...items.filter((x) => !x.you)];
}

/** A seat: cards above, a name tag, then whatever status the table wants to show. */
export function PlayerSeat({ top, tag, bottom, active = false, width = "w-36" }: { top?: ReactNode; tag: ReactNode; bottom?: ReactNode; active?: boolean; width?: string }) {
  return (
    <div className={`flex ${width} flex-col items-center gap-1 rounded-2xl p-1 text-center ${active ? "bg-amber-300/20 ring-2 ring-amber-300/70" : ""}`}>
      {top}
      {tag}
      {bottom}
    </div>
  );
}

/** A dashed betting circle on the felt. */
export function BetSpot({ children, label }: { children?: ReactNode; label?: string }) {
  return (
    <div className="flex h-10 min-w-10 items-center justify-center rounded-full border-2 border-dashed border-white/30 px-1" title={label}>
      {children ?? <span className="text-[9px] font-bold uppercase tracking-wide text-white/30">{label ?? "bet"}</span>}
    </div>
  );
}
