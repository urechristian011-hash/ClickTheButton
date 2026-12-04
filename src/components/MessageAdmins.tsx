"use client";

import { useState } from "react";
import { Send } from "lucide-react";
import { MAX_SUPPORT_LENGTH } from "@/lib/support/limits";
import type { StoredPlayer } from "@/lib/types";

/** Play testers only: a box to send the admins a message (bug reports, feedback, questions). */
export default function MessageAdmins({ player }: { player: StoredPlayer }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; good: boolean } | null>(null);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch("/api/messages/to-admins", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ playerId: player.id, secret: player.secret, message: text }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setStatus({ text: data.error ?? "Couldn't send that.", good: false });
      } else {
        setText("");
        setStatus({ text: "Sent! An admin will reply in your inbox below.", good: true });
      }
    } catch {
      setStatus({ text: "Can't reach the server.", good: false });
    }
    setBusy(false);
  };

  return (
    <form onSubmit={(e) => void send(e)} className="mb-3 rounded-2xl border border-sky-400/25 bg-sky-500/10 p-3.5">
      <p className="text-sm font-bold text-sky-200">Message the admins</p>
      <p className="mt-0.5 text-[11px] text-slate-400">Found a bug or have feedback? Play testers can write straight to the admins.</p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={MAX_SUPPORT_LENGTH}
        rows={3}
        placeholder="What's on your mind?"
        className="mt-2 w-full resize-y rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none"
      />
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-[10px] text-slate-500">{text.length}/{MAX_SUPPORT_LENGTH}</span>
        <button type="submit" disabled={busy || !text.trim()} className="flex items-center gap-1.5 rounded-full bg-sky-500 px-4 py-2 text-xs font-bold uppercase tracking-wider text-sky-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50">
          <Send className="h-3.5 w-3.5" aria-hidden />
          {busy ? "Sending…" : "Send"}
        </button>
      </div>
      {status ? <p role={status.good ? "status" : "alert"} className={`mt-2 text-xs font-bold ${status.good ? "text-emerald-300" : "text-rose-300"}`}>{status.text}</p> : null}
    </form>
  );
}
