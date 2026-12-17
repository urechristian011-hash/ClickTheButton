"use client";

import { Bug, Megaphone, Newspaper, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { DEV_LOG, type DevLogEntry, type DevLogKind } from "@/lib/devlog/entries";
import { getClue } from "@/lib/puzzle/client";
import type { StoredPlayer } from "@/lib/types";

const KIND: Record<DevLogKind, { label: string; cls: string; Icon: typeof Bug }> = {
  new: { label: "New", cls: "border-emerald-300/40 bg-emerald-500/20 text-emerald-100", Icon: Sparkles },
  fix: { label: "Bug fix", cls: "border-amber-300/40 bg-amber-500/20 text-amber-100", Icon: Bug },
  news: { label: "News", cls: "border-indigo-300/40 bg-indigo-500/20 text-indigo-100", Icon: Megaphone },
};

function day(iso: string | null): string {
  if (!iso) return "Earlier";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** What changed, newest first: new updates, bug fixes and project news. */
export default function DevLogPanel({ player }: { player?: StoredPlayer | null }) {
  const [extra, setExtra] = useState<DevLogEntry[]>([]);
  useEffect(() => {
    let live = true;
    void getClue(player ?? null, "devlog").then((c) => { if (live && Array.isArray(c.entries)) setExtra(c.entries as DevLogEntry[]); });
    return () => { live = false; };
  }, [player]);
  const list = useMemo(() => [...DEV_LOG, ...extra].map((e, i) => ({ e, i })).sort((a, b) => (b.e.date ?? "").localeCompare(a.e.date ?? "") || a.i - b.i).map((x) => x.e), [extra]);
  return (
    <div className="space-y-5">
      <section className="rounded-3xl border border-indigo-300/25 bg-gradient-to-br from-indigo-500/15 via-fuchsia-500/10 to-sky-500/10 p-6">
        <h2 className="flex items-center gap-2 text-2xl font-black text-white"><Newspaper className="h-6 w-6 text-indigo-300" aria-hidden />Dev Log</h2>
        <p className="mt-2 text-sm text-slate-200">New updates, bug fixes and news about The Big Button, newest first.</p>
      </section>
      <ol className="space-y-3" data-testid="devlog">
        {list.map((e, i) => {
          const k = KIND[e.kind];
          return (
            <li key={i} className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-black uppercase tracking-wide ${k.cls}`}><k.Icon className="h-3 w-3" aria-hidden />{k.label}</span>
                <span className="text-slate-400">{day(e.date)}</span>
              </div>
              <p className="mt-1.5 text-sm text-slate-100">{e.text}</p>
              {e.link ? <a href={e.link.href} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-sm font-bold text-indigo-300 underline hover:text-indigo-200">{e.link.label}</a> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
