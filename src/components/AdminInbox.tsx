"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Inbox, X } from "lucide-react";
import type { SupportMessage } from "@/lib/support/service";
import type { StoredPlayer } from "@/lib/types";

/** Admins: what play testers sent. Reply goes out as a normal admin message; Done hides it. */
export default function AdminInbox({ player }: { player: StoredPlayer }) {
  const [items, setItems] = useState<SupportMessage[]>([]);
  const [reply, setReply] = useState<Record<string, string>>({});
  const [note, setNote] = useState<string | null>(null);
  const playerRef = useRef(player);
  useEffect(() => {
    playerRef.current = player;
  });

  const call = useCallback(async (extra: Record<string, unknown> = {}) => {
    const p = playerRef.current;
    try {
      const res = await fetch("/api/admin/inbox", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ playerId: p.id, secret: p.secret, ...extra }),
      });
      const data = (await res.json().catch(() => ({}))) as { messages?: SupportMessage[] };
      if (res.ok) setItems(data.messages ?? []);
    } catch {
      /* keep what we have; the next poll retries */
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => void call(), 0);
    const timer = window.setInterval(() => void call(), 15000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [call]);

  const sendReply = async (m: SupportMessage) => {
    const message = (reply[m.id] ?? "").trim();
    if (!message) return;
    const p = playerRef.current;
    const res = await fetch("/api/admin/message", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ playerId: p.id, secret: p.secret, username: m.fromName, message }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const data = res ? ((await res.json().catch(() => ({}))) as { error?: string }) : {};
      setNote(data.error ?? "Couldn't send the reply.");
      return;
    }
    setNote(`Replied to ${m.fromName}.`);
    setReply((r) => ({ ...r, [m.id]: "" }));
    await call({ dismiss: m.id });
  };

  return (
    <div className="mb-5 rounded-2xl border border-sky-400/25 bg-sky-500/10 p-4">
      <div className="flex items-center gap-2 text-sm font-bold text-sky-200">
        <Inbox className="h-4 w-4 shrink-0" aria-hidden />
        Play tester messages{items.length ? ` (${items.length})` : ""}
      </div>
      {items.length === 0 ? <p className="mt-2 text-xs text-slate-400">Nothing waiting.</p> : null}
      <ul className="mt-2 space-y-2">
        {items.map((m) => (
          <li key={m.id} className="rounded-xl border border-white/10 bg-black/25 p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[11px] font-bold text-sky-200">{m.fromEmoji} {m.fromName} <span className="font-normal text-slate-500">· {new Date(m.createdAt).toLocaleString()}</span></p>
              <button type="button" onClick={() => void call({ dismiss: m.id })} aria-label="Mark done" title="Mark done" className="rounded-full p-1 text-slate-400 hover:bg-white/10 hover:text-white"><X className="h-3.5 w-3.5" /></button>
            </div>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-100">{m.body}</p>
            <form onSubmit={(e) => { e.preventDefault(); void sendReply(m); }} className="mt-2 flex gap-2">
              <input value={reply[m.id] ?? ""} onChange={(e) => setReply((r) => ({ ...r, [m.id]: e.target.value }))} maxLength={500} placeholder="Reply…" className="min-w-0 flex-1 rounded-full border border-white/10 bg-black/25 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none" />
              <button type="submit" disabled={!(reply[m.id] ?? "").trim()} className="rounded-full bg-sky-500 px-3 py-1.5 text-[11px] font-bold uppercase text-sky-950 hover:bg-sky-400 disabled:opacity-50">Reply</button>
            </form>
          </li>
        ))}
      </ul>
      {note ? <p className="mt-2 text-xs font-bold text-slate-300">{note}</p> : null}
    </div>
  );
}
