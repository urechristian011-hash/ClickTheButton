"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { StoredPlayer } from "@/lib/types";
import type { CasinoAction, CasinoGameId, LobbyPayload, RoomEnvelope } from "@/lib/casino/views";
import { createPollGate } from "@/lib/pollGate";

type Reply = { ok: true; data: Record<string, unknown> } | { ok: false; error: string };

async function call(player: StoredPlayer, path: string, extra: Record<string, unknown> = {}): Promise<Reply> {
  try {
    const res = await fetch(`/api/casino/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({ playerId: player.id, secret: player.secret, ...extra }),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) return { ok: false, error: typeof data.error === "string" ? data.error : "Something went wrong." };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Can't reach the casino — check your connection." };
  }
}

const isEnvelope = (d: Record<string, unknown>): d is RoomEnvelope & Record<string, unknown> => typeof d.roomId === "string" && d.view !== undefined;

/** Lobby + seated-room state, polling, and the join / act / leave calls. Everything the casino UI needs. */
export function useCasino(player: StoredPlayer | null, onBalance: (balance: number) => void) {
  const [lobby, setLobby] = useState<LobbyPayload | null>(null);
  const [room, setRoom] = useState<RoomEnvelope | null>(null);
  const [skew, setSkew] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const playerRef = useRef(player);
  const balanceRef = useRef(onBalance);
  const seq = useRef(0);
  const sitting = useRef(false);
  useEffect(() => {
    playerRef.current = player;
    balanceRef.current = onBalance;
  });

  const take = useCallback((env: RoomEnvelope) => {
    sitting.current = true;
    setRoom(env);
    setSkew(env.serverNow - Date.now());
    balanceRef.current(env.balance);
  }, []);

  const drop = useCallback(() => {
    sitting.current = false;
    setRoom(null);
  }, []);

  const refreshLobby = useCallback(async () => {
    const p = playerRef.current;
    if (!p) return;
    const mine = ++seq.current;
    const res = await call(p, "lobby");
    if (!res.ok || mine !== seq.current) return;
    const data = res.data as unknown as LobbyPayload;
    setLobby(data);
    if (data.you && !sitting.current) {
      const back = await call(p, "room");
      if (back.ok && isEnvelope(back.data)) take(back.data);
    }
  }, [take]);

  const poll = useCallback(async () => {
    const p = playerRef.current;
    if (!p) return;
    const mine = ++seq.current;
    const res = await call(p, "room");
    if (mine !== seq.current) return;
    if (!res.ok) return;
    if (isEnvelope(res.data)) take(res.data);
    else drop();
  }, [take, drop]);

  // Poll the table while seated (fast), the lobby otherwise (slow).
  const seated = room !== null;
  useEffect(() => {
    if (!player) return;
    const gate = createPollGate();
    const tick = () => void (seated ? poll() : refreshLobby());
    const first = window.setTimeout(tick, 0);
    // seated at a table the game needs the fast loop; browsing the lobby can be quiet when hidden/idle
    const timer = window.setInterval(() => { if (seated || gate()) tick(); }, seated ? 1000 : 4000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [player, seated, poll, refreshLobby]);

  // Stand up when the tab goes away so chips are cashed out promptly.
  useEffect(() => {
    const onHide = () => {
      const p = playerRef.current;
      if (!p || !sitting.current) return;
      try {
        navigator.sendBeacon("/api/casino/leave", new Blob([JSON.stringify({ playerId: p.id, secret: p.secret })], { type: "application/json" }));
      } catch {
        /* best effort */
      }
    };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, []);

  const join = useCallback(
    async (game: CasinoGameId, opts: { buyIn?: number; roomId?: string } = {}) => {
      const p = playerRef.current;
      if (!p || busy) return;
      setBusy(true);
      setError(null);
      seq.current += 1;
      const res = await call(p, "join", { game, ...opts });
      setBusy(false);
      if (!res.ok) return setError(res.error);
      if (isEnvelope(res.data)) take(res.data);
    },
    [busy, take],
  );

  const act = useCallback(
    async (action: CasinoAction): Promise<boolean> => {
      const p = playerRef.current;
      if (!p) return false;
      setError(null);
      seq.current += 1;
      const res = await call(p, "act", { action });
      if (!res.ok) {
        setError(res.error);
        return false;
      }
      if (isEnvelope(res.data)) take(res.data);
      else drop();
      return true;
    },
    [take, drop],
  );

  const leave = useCallback(async () => {
    const p = playerRef.current;
    if (!p) return;
    setBusy(true);
    seq.current += 1;
    const res = await call(p, "leave");
    setBusy(false);
    drop();
    if (res.ok && typeof res.data.balance === "number") balanceRef.current(res.data.balance);
    else if (!res.ok) setError(res.error);
    void refreshLobby();
  }, [drop, refreshLobby]);

  return { lobby, room, skew, error, busy, join, act, leave, clearError: () => setError(null) };
}
