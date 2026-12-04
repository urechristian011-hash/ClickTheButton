"use client";

import { useCallback, useEffect, useState } from "react";
import { BarChart3, Mail, Plus, Send, X } from "lucide-react";
import { createPollGate } from "@/lib/pollGate";
import AdminInbox from "@/components/AdminInbox";
import MessageAdmins from "@/components/MessageAdmins";
import {
  MAX_POLL_OPTIONS,
  MAX_POLL_OPTION_LENGTH,
  MAX_POLL_QUESTION_LENGTH,
  MIN_POLL_OPTIONS,
  type HistoryMessage,
  type Poll,
  type StoredPlayer,
} from "@/lib/types";

const numberFormat = new Intl.NumberFormat("en-US");
const POLL_FETCH_MS = 6000;

function timeAgo(ms: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

type Props = {
  player: StoredPlayer | null;
  isAdmin: boolean;
  /** Approved play testers get a box to write to the admins. */
  canMessageAdmins?: boolean;
};

export default function MessagesPanel({ player, isAdmin, canMessageAdmins = false }: Props) {
  const [messages, setMessages] = useState<HistoryMessage[]>([]);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [votingId, setVotingId] = useState<string | null>(null);

  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<string[]>(["", ""]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const fetchMessages = useCallback(async () => {
    if (!player) {
      setMessages([]);
      return;
    }
    try {
      const res = await fetch("/api/messages/history", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ playerId: player.id, secret: player.secret }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { messages: HistoryMessage[] };
      setMessages(data.messages);
    } catch {
      // try again on the next poll
    }
  }, [player]);

  const fetchPolls = useCallback(async () => {
    try {
      const url = player ? `/api/polls?playerId=${encodeURIComponent(player.id)}` : "/api/polls";
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { polls: Poll[] };
      setPolls(data.polls);
    } catch {
      // try again on the next poll
    }
  }, [player]);

  useEffect(() => {
    void fetchMessages();
    void fetchPolls();
    const gate = createPollGate();
    const timer = window.setInterval(() => {
      if (!gate()) return;
      void fetchMessages();
      void fetchPolls();
    }, POLL_FETCH_MS);
    return () => window.clearInterval(timer);
  }, [fetchMessages, fetchPolls]);

  const vote = useCallback(
    async (pollId: string, optionIndex: number) => {
      if (!player) return;
      setVotingId(pollId);
      try {
        const res = await fetch("/api/polls/vote", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            playerId: player.id,
            secret: player.secret,
            pollId,
            optionIndex,
          }),
        });
        if (res.ok) await fetchPolls();
      } catch {
        // leave as-is — the next poll resyncs
      } finally {
        setVotingId(null);
      }
    },
    [player, fetchPolls],
  );

  const addOption = useCallback(() => {
    setOptions((prev) => (prev.length >= MAX_POLL_OPTIONS ? prev : [...prev, ""]));
  }, []);

  const removeOption = useCallback((index: number) => {
    setOptions((prev) => (prev.length <= MIN_POLL_OPTIONS ? prev : prev.filter((_, i) => i !== index)));
  }, []);

  const createPoll = useCallback(async () => {
    if (!player) return;
    const cleanOptions = options.map((option) => option.trim()).filter(Boolean);
    if (!question.trim() || cleanOptions.length < MIN_POLL_OPTIONS) return;

    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch("/api/admin/poll", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          playerId: player.id,
          secret: player.secret,
          question: question.trim(),
          options: cleanOptions,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setCreateError(data.error ?? "Could not create that poll.");
        return;
      }
      setQuestion("");
      setOptions(["", ""]);
      await fetchPolls();
    } catch {
      setCreateError("Could not create — check your connection.");
    } finally {
      setCreating(false);
    }
  }, [player, question, options, fetchPolls]);

  return (
    <section className="flex flex-col rounded-3xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-xl">
      {isAdmin && player ? <AdminInbox player={player} /> : null}
      {isAdmin ? (
        <div className="mb-5 rounded-2xl border border-emerald-400/25 bg-emerald-500/10 p-4">
          <div className="flex items-center gap-2 text-sm font-bold text-emerald-200">
            <BarChart3 className="h-4 w-4 shrink-0" aria-hidden />
            Create a poll for everyone
          </div>
          <form
            className="mt-3 flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void createPoll();
            }}
          >
            <input
              type="text"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="Question"
              maxLength={MAX_POLL_QUESTION_LENGTH}
              className="rounded-full border border-white/10 bg-black/25 px-4 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400/50 focus:outline-none"
            />
            {options.map((option, index) => (
              <div key={index} className="flex gap-2">
                <input
                  type="text"
                  value={option}
                  onChange={(event) =>
                    setOptions((prev) =>
                      prev.map((o, i) => (i === index ? event.target.value : o)),
                    )
                  }
                  placeholder={`Option ${index + 1}`}
                  maxLength={MAX_POLL_OPTION_LENGTH}
                  className="min-w-0 flex-1 rounded-full border border-white/10 bg-black/25 px-4 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400/50 focus:outline-none"
                />
                {options.length > MIN_POLL_OPTIONS ? (
                  <button
                    type="button"
                    onClick={() => removeOption(index)}
                    className="shrink-0 rounded-full p-2 text-slate-400 transition hover:bg-white/10 hover:text-white"
                    aria-label="Remove option"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                ) : null}
              </div>
            ))}
            <div className="flex items-center justify-between gap-2">
              {options.length < MAX_POLL_OPTIONS ? (
                <button
                  type="button"
                  onClick={addOption}
                  className="flex items-center gap-1 text-xs font-bold text-emerald-300 transition hover:text-emerald-200"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden />
                  Add option
                </button>
              ) : (
                <span />
              )}
              <button
                type="submit"
                disabled={creating || !question.trim() || options.filter(Boolean).length < MIN_POLL_OPTIONS}
                className="flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-xs font-bold uppercase tracking-wider text-emerald-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" aria-hidden />
                {creating ? "Posting…" : "Post poll"}
              </button>
            </div>
            {createError ? <p className="text-xs text-rose-300">{createError}</p> : null}
          </form>
        </div>
      ) : null}

      <header className="flex items-center gap-2">
        <BarChart3 className="h-5 w-5 shrink-0 text-indigo-300" aria-hidden />
        <h2 className="text-lg font-black tracking-tight text-white">Polls</h2>
      </header>

      <div className="mt-3 flex flex-col gap-3">
        {polls.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/15 px-4 py-6 text-center text-sm text-slate-400">
            No polls yet.
          </p>
        ) : (
          polls.map((poll) => {
            const top = Math.max(1, ...poll.options.map((option) => option.votes));
            return (
              <div
                key={poll.id}
                className="rounded-2xl border border-white/5 bg-white/[0.03] p-3.5"
              >
                <p className="text-sm font-semibold text-white">{poll.question}</p>
                <p className="mt-0.5 text-[10px] text-slate-500">
                  {poll.createdBy} · {timeAgo(poll.createdAt)} ·{" "}
                  {numberFormat.format(poll.totalVotes)} vote
                  {poll.totalVotes === 1 ? "" : "s"}
                </p>
                <div className="mt-2.5 flex flex-col gap-1.5">
                  {poll.options.map((option, index) => {
                    const pct = top > 0 ? Math.round((option.votes / top) * 100) : 0;
                    const isYours = poll.yourVote === index;
                    return (
                      <button
                        key={index}
                        type="button"
                        onClick={() => void vote(poll.id, index)}
                        disabled={!player || votingId === poll.id}
                        className={`relative overflow-hidden rounded-xl border px-3 py-2 text-left text-xs transition disabled:cursor-not-allowed ${
                          isYours
                            ? "border-indigo-400/60 bg-indigo-500/10"
                            : "border-white/10 bg-black/20 hover:bg-white/5"
                        }`}
                      >
                        <div
                          className={`absolute inset-y-0 left-0 ${
                            isYours ? "bg-indigo-500/20" : "bg-white/[0.06]"
                          }`}
                          style={{ width: `${Math.max(pct, option.votes > 0 ? 4 : 0)}%` }}
                          aria-hidden
                        />
                        <div className="relative flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-100">
                            {option.text}
                            {isYours ? (
                              <span className="ml-1.5 text-[10px] font-bold uppercase text-indigo-300">
                                your vote
                              </span>
                            ) : null}
                          </span>
                          <span className="tabular shrink-0 text-slate-400">
                            {numberFormat.format(option.votes)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
                {!player ? (
                  <p className="mt-2 text-[10px] text-slate-500">Log in to vote.</p>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      <header className="mt-6 flex items-center gap-2 border-t border-white/10 pt-5">
        <Mail className="h-5 w-5 shrink-0 text-indigo-300" aria-hidden />
        <h2 className="text-lg font-black tracking-tight text-white">Messages</h2>
      </header>

      {canMessageAdmins && player ? <div className="mt-3"><MessageAdmins player={player} /></div> : null}

      <div className="mt-3 flex flex-col gap-2">
        {!player ? (
          <p className="rounded-xl border border-dashed border-white/15 px-4 py-6 text-center text-sm text-slate-400">
            Log in to see messages from admins.
          </p>
        ) : messages.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/15 px-4 py-6 text-center text-sm text-slate-400">
            No messages yet.
          </p>
        ) : (
          messages.map((message) => (
            <div
              key={message.id}
              className={`rounded-xl border px-3.5 py-2.5 ${
                message.read
                  ? "border-white/5 bg-white/[0.02]"
                  : "border-indigo-400/30 bg-indigo-500/10"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-bold uppercase tracking-widest text-indigo-300">
                  {message.fromName}
                </p>
                <p className="text-[10px] text-slate-500">{timeAgo(message.createdAt)}</p>
              </div>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-100">
                {message.body}
              </p>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
