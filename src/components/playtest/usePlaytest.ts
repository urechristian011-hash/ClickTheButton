"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { StoredPlayer } from "@/lib/types";
import type { PlaytestStatus } from "@/lib/playtest/rules";
import { createPollGate } from "@/lib/pollGate";

/** Where this player's play-test application stands. Re-checked every 30 s so an approval shows up without a reload. */
export function usePlaytest(player: StoredPlayer | null) {
  const [state, setState] = useState<{ status: PlaytestStatus; access: boolean; loaded: boolean }>({ status: "none", access: false, loaded: false });
  const playerRef = useRef(player);
  useEffect(() => {
    playerRef.current = player;
  });

  const refresh = useCallback(async () => {
    const p = playerRef.current;
    if (!p) return;
    try {
      const res = await fetch("/api/playtest/status", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ playerId: p.id, secret: p.secret }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { status: PlaytestStatus; access: boolean };
      setState({ status: data.status, access: data.access, loaded: true });
    } catch {
      /* keep the last known state */
    }
  }, []);

  const playerId = player?.id;
  useEffect(() => {
    if (!playerId) return;
    const first = window.setTimeout(() => void refresh(), 0);
    const gate = createPollGate();
    const timer = window.setInterval(() => { if (gate()) void refresh(); }, 30000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [playerId, refresh]);

  return { ...(player ? state : { status: "none" as PlaytestStatus, access: false, loaded: false }), refresh };
}
