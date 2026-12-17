"use client";

import { useEffect, useState } from "react";
import type { StoredPlayer } from "@/lib/types";

const STORAGE_KEY = "big-button:player:v1";
type Vault = { ledger: { name: string; at: number }[]; done: boolean; list: string[] | null };

async function call<T>(p: Pick<StoredPlayer, "id" | "secret">, body: Record<string, unknown>): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const res = await fetch("/api/puzzle", { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", body: JSON.stringify({ playerId: p.id, secret: p.secret, ...body }) });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as T & { error?: string } };
}

function Plain404() {
  return (
    <div style={{ display: "flex", minHeight: "100vh", alignItems: "center", justifyContent: "center", fontFamily: "system-ui, sans-serif", color: "#e2e8f0" }}>
      <h1 style={{ display: "inline-block", margin: "0 20px 0 0", padding: "0 23px 0 0", fontSize: 24, fontWeight: 500, borderRight: "1px solid rgba(255,255,255,.3)", lineHeight: "49px" }}>404</h1>
      <h2 style={{ fontSize: 14, fontWeight: 400, lineHeight: "49px", margin: 0 }}>This page could not be found.</h2>
    </div>
  );
}

const when = (ms: number) => new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

export default function VaultClient({ vaultKey }: { vaultKey: string }) {
  const [state, setState] = useState<"loading" | "no" | "yes">("loading");
  const [player, setPlayer] = useState<StoredPlayer | null>(null);
  const [vault, setVault] = useState<Vault | null>(null);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      let p: StoredPlayer | null = null;
      try { p = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null") as StoredPlayer | null; } catch { p = null; }
      if (!p?.id || !p.secret) { if (live) setState("no"); return; }
      const r = await call<Vault>(p, { k: "vault", key: vaultKey });
      if (!live) return;
      if (!r.ok) { setState("no"); return; }
      setPlayer(p); setVault(r.data); setState("yes");
    })();
    return () => { live = false; };
  }, [vaultKey]);

  if (state === "loading") return <div style={{ minHeight: "100vh" }} />;
  if (state === "no" || !vault || !player) return <Plain404 />;

  const submit = async () => {
    if (busy || !text.trim()) return;
    setBusy(true); setMsg(null);
    const r = await call<{ reward: number; list: string[] }>(player, { k: "answer", text });
    setBusy(false);
    if (!r.ok) { setMsg(r.data.error || "The button does not remember that."); return; }
    setVault({ ...vault, done: true, list: r.data.list });
    setMsg(r.data.reward > 0 ? `The button remembers. ${r.data.reward.toLocaleString("en-US")} clicks added.` : "The button remembers.");
  };

  return (
    <main className="mx-auto max-w-xl px-5 py-12 font-mono text-sm text-slate-300">
      <h1 className="text-lg font-bold text-slate-100">THE FIRST CLICKS</h1>
      <p className="mt-1 text-slate-500">These accounts were here first.</p>
      <ol className="mt-5 space-y-1.5">
        {vault.ledger.map((r, i) => (
          <li key={i} className="flex justify-between gap-4 border-b border-white/5 pb-1.5"><span>{r.name}</span><span className="text-slate-500">{when(r.at)}</span></li>
        ))}
      </ol>
      {vault.done ? (
        <section className="mt-8">
          <p className="text-emerald-300">{msg ?? "The button remembers you."}</p>
          <h2 className="mt-5 text-slate-100">Those who remember</h2>
          <ul className="mt-2 space-y-1">{(vault.list ?? []).map((n, i) => <li key={i}>{n}</li>)}</ul>
        </section>
      ) : (
        <form className="mt-8" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <label className="block text-slate-100" htmlFor="who">Who clicked first?</label>
          <div className="mt-2 flex gap-2">
            <input id="who" value={text} onChange={(e) => setText(e.target.value)} maxLength={40} autoComplete="off" className="min-w-0 flex-1 rounded border border-white/15 bg-black/40 px-3 py-2 text-slate-100 outline-none focus:border-emerald-300/60" />
            <button type="submit" disabled={busy} className="rounded border border-white/20 px-4 py-2 text-slate-100 hover:bg-white/10 disabled:opacity-40">Answer</button>
          </div>
          {msg ? <p className="mt-3 text-rose-300">{msg}</p> : null}
        </form>
      )}
    </main>
  );
}
