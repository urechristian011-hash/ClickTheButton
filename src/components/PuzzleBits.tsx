"use client";

import { useEffect, useRef, useState } from "react";
import { getClue } from "@/lib/puzzle/client";
import type { StoredPlayer } from "@/lib/types";

/** A line of faint text, if the server has one for this clue. */
export function PuzzlePoem({ player }: { player: StoredPlayer | null }) {
  const [text, setText] = useState("");
  useEffect(() => { let live = true; void getClue(player, "poem").then((c) => { if (live && typeof c.text === "string") setText(c.text); }); return () => { live = false; }; }, [player]);
  if (!text) return null;
  return <p className="mt-3 whitespace-pre-line text-[11px] italic leading-snug text-slate-500">{text}</p>;
}

/** One faint dot. Hover or tap it and it says something for a few seconds. */
export function PuzzleDot({ player }: { player: StoredPlayer | null }) {
  const [text, setText] = useState("");
  const [shown, setShown] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => { let live = true; void getClue(player, "morse").then((c) => { if (live && typeof c.text === "string") setText(c.text); }); return () => { live = false; }; }, [player]);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  if (!text) return null;
  const show = () => { setShown(true); if (timer.current) window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setShown(false), 5000); };
  return (
    <div className="mt-6 flex items-center justify-center gap-3" style={{ minHeight: 24 }}>
      <button type="button" aria-label="." title={text} onClick={show} onMouseEnter={show} className="px-3 py-1 text-lg leading-none text-slate-600">·</button>
      {shown ? <span className="font-mono text-xs tracking-widest text-slate-500">{text}</span> : null}
    </div>
  );
}
