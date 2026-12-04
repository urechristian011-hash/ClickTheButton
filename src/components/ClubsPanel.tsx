"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Crown, Lock, LogOut, Mail, Plus, UserPlus, Users, X } from "lucide-react";
import { createPollGate } from "@/lib/pollGate";
import {
  MAX_CLUB_NAME_LENGTH,
  getLevel,
  type ClubInvite,
  type ClubSummary,
  type MyClub,
  type StoredPlayer,
} from "@/lib/types";

const numberFormat = new Intl.NumberFormat("en-US");
const POLL_MS = 5000;

type Props = {
  player: StoredPlayer | null;
  publicClubs: ClubSummary[];
  onChanged?: () => void;
};

export default function ClubsPanel({ player, publicClubs, onChanged }: Props) {
  const [myClub, setMyClub] = useState<MyClub | null>(null);
  const [invites, setInvites] = useState<ClubInvite[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [name, setName] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const [leaving, setLeaving] = useState(false);

  const [inviteUsername, setInviteUsername] = useState("");
  const [inviting, setInviting] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<string | null>(null);

  const [respondingId, setRespondingId] = useState<string | null>(null);

  const fetchMine = useCallback(async () => {
    if (!player) {
      setMyClub(null);
      setInvites([]);
      setLoaded(true);
      return;
    }
    try {
      const [clubRes, invitesRes] = await Promise.all([
        fetch("/api/clubs/me", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ playerId: player.id, secret: player.secret }),
        }),
        fetch("/api/clubs/invites", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ playerId: player.id, secret: player.secret }),
        }),
      ]);
      if (clubRes.ok) {
        const data = (await clubRes.json()) as { club: MyClub | null };
        setMyClub(data.club);
      }
      if (invitesRes.ok) {
        const data = (await invitesRes.json()) as { invites: ClubInvite[] };
        setInvites(data.invites);
      }
    } catch {
      // offline — try again on the next poll
    } finally {
      setLoaded(true);
    }
  }, [player]);

  useEffect(() => {
    void fetchMine();
    if (!player) return;
    const gate = createPollGate();
    const timer = window.setInterval(() => { if (gate()) void fetchMine(); }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [fetchMine, player]);

  const createClub = useCallback(async () => {
    if (!player || !name.trim()) return;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch("/api/clubs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          playerId: player.id,
          secret: player.secret,
          name: name.trim(),
          isPublic,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setCreateError(data.error ?? "Could not create that club.");
        return;
      }
      setName("");
      await fetchMine();
      onChanged?.();
    } catch {
      setCreateError("Could not create — check your connection.");
    } finally {
      setCreating(false);
    }
  }, [player, name, isPublic, fetchMine, onChanged]);

  const joinClub = useCallback(
    async (clubId: string) => {
      if (!player) return;
      setJoiningId(clubId);
      setJoinError(null);
      try {
        const res = await fetch("/api/clubs/join", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ playerId: player.id, secret: player.secret, clubId }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          setJoinError(data.error ?? "Could not join that club.");
          return;
        }
        await fetchMine();
        onChanged?.();
      } catch {
        setJoinError("Could not join — check your connection.");
      } finally {
        setJoiningId(null);
      }
    },
    [player, fetchMine, onChanged],
  );

  const leaveClub = useCallback(async () => {
    if (!player) return;
    setLeaving(true);
    try {
      const res = await fetch("/api/clubs/leave", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ playerId: player.id, secret: player.secret }),
      });
      if (res.ok) {
        setMyClub(null);
        onChanged?.();
      }
    } catch {
      // best-effort — the next poll will reflect reality either way
    } finally {
      setLeaving(false);
    }
  }, [player, onChanged]);

  const sendInvite = useCallback(async () => {
    if (!player || !inviteUsername.trim()) return;
    setInviting(true);
    setInviteStatus(null);
    try {
      const res = await fetch("/api/clubs/invite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          playerId: player.id,
          secret: player.secret,
          username: inviteUsername.trim(),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setInviteStatus(data.error ?? "Could not send that invite.");
        return;
      }
      setInviteStatus(`Invited ${inviteUsername.trim()}.`);
      setInviteUsername("");
    } catch {
      setInviteStatus("Could not invite — check your connection.");
    } finally {
      setInviting(false);
    }
  }, [player, inviteUsername]);

  const respondInvite = useCallback(
    async (inviteId: string, accept: boolean) => {
      if (!player) return;
      setRespondingId(inviteId);
      try {
        const res = await fetch("/api/clubs/invites/respond", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ playerId: player.id, secret: player.secret, inviteId, accept }),
        });
        if (res.ok) {
          setInvites((prev) => prev.filter((invite) => invite.id !== inviteId));
          if (accept) {
            await fetchMine();
            onChanged?.();
          }
        }
      } catch {
        // leave it in the list — the next poll will resync
      } finally {
        setRespondingId(null);
      }
    },
    [player, fetchMine, onChanged],
  );

  if (!player) {
    return (
      <section className="flex flex-col items-center justify-center rounded-3xl border border-white/10 bg-white/[0.04] p-5 text-center backdrop-blur-xl">
        <Users className="h-6 w-6 text-slate-500" aria-hidden />
        <p className="mt-2 text-sm text-slate-400">Log in to create or join a club.</p>
      </section>
    );
  }

  return (
    <section className="flex flex-col rounded-3xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-xl">
      <header className="flex items-center gap-2">
        <Users className="h-5 w-5 shrink-0 text-indigo-300" aria-hidden />
        <h2 className="text-lg font-black tracking-tight text-white">Your club</h2>
      </header>

      {invites.length > 0 ? (
        <div className="mt-4 flex flex-col gap-2">
          {invites.map((invite) => (
            <div
              key={invite.id}
              className="flex items-center gap-2 rounded-xl border border-indigo-400/30 bg-indigo-500/10 px-3 py-2.5"
            >
              <Mail className="h-4 w-4 shrink-0 text-indigo-300" aria-hidden />
              <p className="min-w-0 flex-1 truncate text-sm text-slate-100">
                <span className="font-bold text-white">{invite.invitedBy}</span> invited you to{" "}
                <span className="font-bold text-white">{invite.clubName}</span>
              </p>
              <button
                type="button"
                onClick={() => void respondInvite(invite.id, true)}
                disabled={respondingId === invite.id}
                className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-500 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-emerald-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Check className="h-3 w-3" aria-hidden />
                Accept
              </button>
              <button
                type="button"
                onClick={() => void respondInvite(invite.id, false)}
                disabled={respondingId === invite.id}
                className="flex shrink-0 items-center gap-1 rounded-full border border-white/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-slate-300 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <X className="h-3 w-3" aria-hidden />
                Decline
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {!loaded ? (
        <p className="mt-4 text-sm text-slate-400">Loading…</p>
      ) : myClub ? (
        <div className="mt-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              {!myClub.isPublic ? (
                <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="Invite-only" />
              ) : null}
              <h3 className="truncate text-base font-bold text-white">{myClub.name}</h3>
            </div>
            <button
              type="button"
              onClick={() => void leaveClub()}
              disabled={leaving}
              className="flex shrink-0 items-center gap-1.5 rounded-full border border-rose-400/30 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-rose-300 transition hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <LogOut className="h-3 w-3" aria-hidden />
              {leaving ? "Leaving…" : "Leave"}
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {numberFormat.format(myClub.combinedClicks)} combined clicks ·{" "}
            {myClub.members.length} member{myClub.members.length === 1 ? "" : "s"}
          </p>

          <ol className="mt-3 flex flex-col gap-1.5">
            {myClub.members.map((member) => (
              <li
                key={member.id}
                className="flex items-center gap-2.5 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2"
              >
                <span className="text-base" aria-hidden>
                  {member.emoji}
                </span>
                {member.isOwner ? (
                  <Crown className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-label="Owner" />
                ) : null}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-white">
                    {member.name}
                  </span>
                  <span className="block truncate text-[10px] font-medium text-indigo-300/70">
                    {getLevel(member.clicks).name}
                  </span>
                </span>
                <span className="tabular shrink-0 text-xs font-bold text-slate-200">
                  {numberFormat.format(member.clicks)}
                </span>
              </li>
            ))}
          </ol>

          <form
            className="mt-4 flex gap-2 border-t border-white/10 pt-3"
            onSubmit={(event) => {
              event.preventDefault();
              void sendInvite();
            }}
          >
            <input
              type="text"
              value={inviteUsername}
              onChange={(event) => setInviteUsername(event.target.value)}
              placeholder="Invite by username"
              className="min-w-0 flex-1 rounded-full border border-white/10 bg-black/25 px-4 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-400/50 focus:outline-none"
            />
            <button
              type="submit"
              disabled={inviting || !inviteUsername.trim()}
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-indigo-500 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden />
              {inviting ? "…" : "Invite"}
            </button>
          </form>
          {inviteStatus ? <p className="mt-2 text-xs text-slate-400">{inviteStatus}</p> : null}
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-5">
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void createClub();
            }}
          >
            <p className="text-xs font-bold uppercase tracking-widest text-slate-400">
              Start a club
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Club name"
                maxLength={MAX_CLUB_NAME_LENGTH}
                className="min-w-0 flex-1 rounded-full border border-white/10 bg-black/25 px-4 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-400/50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={creating || !name.trim()}
                className="flex shrink-0 items-center gap-1.5 rounded-full bg-indigo-500 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden />
                {creating ? "…" : "Create"}
              </button>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-400">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(event) => setIsPublic(event.target.checked)}
                className="h-3.5 w-3.5 rounded border-white/20 bg-black/25"
              />
              Public — anyone can join without an invite
            </label>
            {createError ? <p className="text-xs text-rose-300">{createError}</p> : null}
          </form>

          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-slate-400">
              Join a public club
            </p>
            {joinError ? <p className="mt-1.5 text-xs text-rose-300">{joinError}</p> : null}
            <ol className="mt-2 flex flex-col gap-1.5">
              {publicClubs.filter((club) => club.isPublic).length === 0 ? (
                <li className="rounded-xl border border-dashed border-white/15 px-4 py-6 text-center text-xs text-slate-400">
                  No public clubs yet — start one above.
                </li>
              ) : (
                publicClubs
                  .filter((club) => club.isPublic)
                  .slice(0, 8)
                  .map((club) => (
                    <li
                      key={club.id}
                      className="flex items-center gap-2.5 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2"
                    >
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">
                        {club.name}
                      </span>
                      <span className="shrink-0 text-[11px] text-slate-400">
                        {numberFormat.format(club.memberCount)} member
                        {club.memberCount === 1 ? "" : "s"}
                      </span>
                      <button
                        type="button"
                        onClick={() => void joinClub(club.id)}
                        disabled={joiningId === club.id}
                        className="shrink-0 rounded-full bg-indigo-500 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {joiningId === club.id ? "…" : "Join"}
                      </button>
                    </li>
                  ))
              )}
            </ol>
          </div>
        </div>
      )}
    </section>
  );
}
