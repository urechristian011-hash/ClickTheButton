import { MessageCircle } from "lucide-react";
import type { RoomEnvelope } from "@/lib/casino/views";

/** What the bots at the table are saying — newest at the bottom. */
export default function TableTalk({ chat }: { chat: RoomEnvelope["chat"] | undefined }) {
  const lines = (chat ?? []).slice(-5);
  return (
    <div className="rounded-2xl border border-white/10 bg-black/30 p-3" data-testid="table-talk" aria-live="polite">
      <p className="mb-2 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.3em] text-slate-400">
        <MessageCircle className="h-3 w-3" aria-hidden />Table talk
      </p>
      {lines.length === 0 ? (
        <p className="text-xs text-slate-500">The bots are sizing you up…</p>
      ) : (
        <ul className="space-y-1.5">
          {lines.map((c) => (
            <li key={c.id} className="flex items-start gap-2 text-sm">
              <span aria-hidden className="mt-0.5 text-base leading-none">{c.emoji}</span>
              <span className="min-w-0 break-words text-slate-200"><b className="text-fuchsia-200">{c.name}:</b> {c.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
