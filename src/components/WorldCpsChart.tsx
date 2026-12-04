"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createPollGate } from "@/lib/pollGate";

type CpsPoint = { t: number; cps: number };
type CpsPayload = {
  points: CpsPoint[];
  peakCps: number;
  totalClicks: number;
  slotSeconds: number;
};

const REFRESH_MS = 30_000;
const W = 960;
const H = 100;

function formatCps(value: number): string {
  if (value >= 100) return value.toFixed(0);
  if (value >= 10) return value.toFixed(1);
  return value.toFixed(2);
}

function formatTime(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function WorldCpsChart({ className = "" }: { className?: string }) {
  const [data, setData] = useState<CpsPayload | null>(null);
  const [failed, setFailed] = useState(false);
  const [hover, setHover] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/stats/cps", { cache: "no-store" });
      if (!res.ok) {
        setFailed(true);
        return;
      }
      setData((await res.json()) as CpsPayload);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const gate = createPollGate();
    const timer = window.setInterval(() => {
      if (gate()) void load();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const { linePath, areaPath, yMax, coords } = useMemo(() => {
    const points = data?.points ?? [];
    const max = Math.max(1, ...points.map((p) => p.cps));
    // round the axis top up so the line never touches the ceiling
    const top = max * 1.15;
    const step = points.length > 1 ? W / (points.length - 1) : W;
    const xy = points.map((p, i) => ({
      x: i * step,
      y: H - (p.cps / top) * (H - 4) - 2,
    }));
    const line = xy.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
    const area = xy.length
      ? `${line} L${xy[xy.length - 1].x.toFixed(1)},${H} L0,${H} Z`
      : "";
    return { linePath: line, areaPath: area, yMax: top, coords: xy };
  }, [data]);

  const hasData = (data?.totalClicks ?? 0) > 0;
  const hovered = hover !== null && data ? data.points[hover] : null;
  const latest = data?.points[data.points.length - 1];

  return (
    <div className={className}>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-slate-400">
            Worldwide clicks / sec
          </p>
          <p className="text-[10px] text-slate-500">last 24 hours · per minute</p>
        </div>
        <div className="text-right">
          <p className="tabular text-lg font-black leading-none text-white">
            {hovered ? formatCps(hovered.cps) : latest ? formatCps(latest.cps) : "—"}
          </p>
          <p className="text-[10px] text-slate-500">
            {hovered ? formatTime(hovered.t) : "now"}
          </p>
        </div>
      </div>

      <div
        className="relative mt-2 rounded-2xl border border-white/10 bg-black/25 px-2 pb-1 pt-2"
        onPointerLeave={() => setHover(null)}
        onPointerMove={(event) => {
          if (!data || data.points.length === 0) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const inner = rect.width - 16;
          const frac = Math.min(1, Math.max(0, (event.clientX - rect.left - 8) / inner));
          setHover(Math.round(frac * (data.points.length - 1)));
        }}
      >
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="h-24 w-full"
          role="img"
          aria-label="Worldwide clicks per second over the last 24 hours"
        >
          <defs>
            <linearGradient id="cpsFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#818cf8" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#818cf8" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((f) => (
            <line
              key={f}
              x1="0"
              x2={W}
              y1={H * f}
              y2={H * f}
              stroke="white"
              strokeOpacity="0.06"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {areaPath ? <path d={areaPath} fill="url(#cpsFill)" /> : null}
          {linePath ? (
            <path
              d={linePath}
              fill="none"
              stroke="#a5b4fc"
              strokeWidth="2"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
          {hover !== null && coords[hover] ? (
            <line
              x1={coords[hover].x}
              x2={coords[hover].x}
              y1="0"
              y2={H}
              stroke="white"
              strokeOpacity="0.35"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
        </svg>

        {!hasData ? (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center text-xs text-slate-500">
            {failed
              ? "Couldn't load the graph right now."
              : data
                ? "No clicks recorded yet — the graph fills in as people click."
                : "Loading…"}
          </p>
        ) : null}

        <div className="mt-1 flex justify-between px-0.5 text-[10px] text-slate-500">
          <span>24h ago</span>
          <span>peak {data ? formatCps(data.peakCps) : "—"}/s</span>
          <span>now</span>
        </div>
      </div>
      <span className="sr-only">Axis maximum {formatCps(yMax)} clicks per second</span>
    </div>
  );
}
