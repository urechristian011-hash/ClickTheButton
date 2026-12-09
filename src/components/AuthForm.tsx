"use client";

import { useState } from "react";
import { Eye, EyeOff, LogIn, UserPlus } from "lucide-react";
import { EMOJI_CHOICES, MAX_NAME_LENGTH, type StoredPlayer } from "@/lib/types";

type Mode = "signup" | "login";

type Props = {
  onAuthed: (player: StoredPlayer, clicks: number) => void;
  /** Why the player is back here (e.g. signed out because another device logged in). */
  notice?: string | null;
};

export default function AuthForm({ onAuthed, notice }: Props) {
  const [mode, setMode] = useState<Mode>(notice ? "login" : "signup");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [emoji, setEmoji] = useState<string>(EMOJI_CHOICES[0]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (loading) return;
    const trimmed = name.trim();

    if (!trimmed) {
      setError("Type a name first.");
      return;
    }
    if (mode === "signup" && password.length < 6) {
      setError("Password needs to be at least 6 characters.");
      return;
    }
    if (!password) {
      setError("Type your password.");
      return;
    }

    setLoading(true);
    setError(null);

    const post = () =>
      fetch(mode === "signup" ? "/api/players" : "/api/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          mode === "signup" ? { name: trimmed, emoji, password } : { name: trimmed, password },
        ),
      });

    try {
      let res = await post();
      if (res.status === 503) {
        // hosted DB waking up or schema self-healing — wait a moment, retry once
        await new Promise((resolve) => setTimeout(resolve, 1500));
        res = await post();
      }
      const data = (await res.json()) as {
        id?: string;
        secret?: string;
        name?: string;
        emoji?: string;
        clicks?: number;
        error?: string;
      };

      if (!res.ok || !data.id || !data.secret) {
        if (res.status === 409) {
          // name already taken — frame signup as login attempt
          setError(`${data.error ?? "That name is taken."} Switch to log in if it's you.`);
        } else {
          setError(data.error ?? "Something went wrong. Try again.");
        }
        return;
      }

      onAuthed(
        {
          id: data.id,
          secret: data.secret,
          name: data.name ?? trimmed,
          emoji: data.emoji ?? emoji,
        },
        data.clicks ?? 0,
      );
    } catch {
      setError("Network hiccup. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#05061a]/80 p-4 backdrop-blur-md">
      <form
        onSubmit={submit}
        className="pop-in w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.06] p-7 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]"
      >
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-black/30 p-1 text-sm font-bold">
          <button
            type="button"
            onClick={() => switchMode("signup")}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 transition ${
              mode === "signup"
                ? "bg-indigo-500/80 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
            aria-pressed={mode === "signup"}
          >
            <UserPlus className="h-4 w-4" aria-hidden />
            Sign up
          </button>
          <button
            type="button"
            onClick={() => switchMode("login")}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 transition ${
              mode === "login"
                ? "bg-indigo-500/80 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
            aria-pressed={mode === "login"}
          >
            <LogIn className="h-4 w-4" aria-hidden />
            Log in
          </button>
        </div>

        <h2 className="mt-5 text-3xl font-black text-white">
          {mode === "signup" ? "Claim your clicker" : "Welcome back"}
        </h2>
        <p className="mt-2 text-sm text-slate-300">
          {mode === "signup"
            ? "Every name on the leaderboard is a real account. Pick yours, set a password, and start scoring."
            : "Enter your name and password to keep building your score from any device."}
        </p>

        <label className="mt-6 block text-xs font-semibold uppercase tracking-widest text-slate-400">
          Display name
        </label>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={MAX_NAME_LENGTH}
          autoFocus
          autoComplete="username"
          placeholder="ClickZilla"
          className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 text-lg text-white outline-none transition placeholder:text-slate-500 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/40"
        />

        <label className="mt-5 block text-xs font-semibold uppercase tracking-widest text-slate-400">
          Password
        </label>
        <div className="relative mt-2">
          <input
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            placeholder={mode === "signup" ? "At least 6 characters" : "Your password"}
            className="w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 pr-12 text-lg text-white outline-none transition placeholder:text-slate-500 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/40"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-slate-400 transition hover:text-white"
            aria-label={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? (
              <EyeOff className="h-5 w-5" aria-hidden />
            ) : (
              <Eye className="h-5 w-5" aria-hidden />
            )}
          </button>
        </div>

        {mode === "signup" ? (
          <>
            <label className="mt-5 block text-xs font-semibold uppercase tracking-widest text-slate-400">
              Avatar
            </label>
            <div className="mt-2 grid grid-cols-6 gap-2">
              {EMOJI_CHOICES.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  onClick={() => setEmoji(choice)}
                  className={`aspect-square rounded-xl border text-xl transition ${
                    emoji === choice
                      ? "border-indigo-400 bg-indigo-500/25 scale-105"
                      : "border-white/10 bg-white/5 hover:border-white/30 hover:bg-white/10"
                  }`}
                  aria-label={`Choose avatar ${choice}`}
                  aria-pressed={emoji === choice}
                >
                  {choice}
                </button>
              ))}
            </div>
          </>
        ) : null}

        {notice ? (
          <p role="status" className="mt-4 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
            {notice}
          </p>
        ) : null}

        {error ? (
          <p className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={loading}
          className="mt-6 w-full rounded-xl bg-gradient-to-r from-indigo-500 via-fuchsia-500 to-rose-500 px-4 py-3.5 text-base font-bold text-white shadow-lg shadow-indigo-900/40 transition hover:brightness-110 active:scale-[0.98] disabled:opacity-60"
        >
          {loading ? "Hold on…" : mode === "signup" ? "Create account & start clicking" : "Log in & start clicking"}
        </button>

        <p className="mt-3 text-center text-xs text-slate-500">
          Passwords are stored as scrypt hashes — never in plain text.
        </p>
      </form>
    </div>
  );
}
