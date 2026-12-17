import { sql } from "drizzle-orm";
import { HttpError } from "@/lib/http-error";
import { isAdminEmoji } from "@/lib/types";

type Row = Record<string, unknown>;
export type PuzzleDb = { execute: (query: ReturnType<typeof sql>) => Promise<{ rows: Row[] }> };

/** Clues a player's browser may ask for, one at a time. Every value comes from the database. */
export const CLUE_KEYS = ["title", "square", "poem", "morse", "duel", "devlog"] as const;
export type ClueKey = (typeof CLUE_KEYS)[number];

const STAGE = { court: 4, roulette: 5, vault: 9, done: 10, streak: 50 } as const;
const ANSWER_TRIES = 5;
const ANSWER_WINDOW_MS = 60_000;
const MAX_REWARD = 5_000;

const norm = (s: unknown) => String(s ?? "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");

/**
 * The hidden puzzle. Everything that would give it away (words, riddles, coordinates, the poem, the vault address, the
 * extra Dev Log entries) lives in the `puzzle_config` table, never in the code. With no `enabled=1` row it does nothing at all.
 */
export function createPuzzle(db: PuzzleDb, options: { ttlMs?: number; clock?: () => number } = {}) {
  const ttl = options.ttlMs ?? 20_000;
  const clock = options.clock ?? (() => Date.now());
  let cache: { at: number; map: Map<string, string> } | null = null;
  const tries = new Map<string, number[]>();

  async function config(): Promise<Map<string, string>> {
    if (cache && clock() - cache.at < ttl) return cache.map;
    let map = new Map<string, string>();
    try {
      const res = await db.execute(sql`select k, v from puzzle_config`);
      map = new Map(res.rows.map((r) => [String(r.k), String(r.v)]));
    } catch {
      // table missing or database hiccup: the puzzle simply stays off
    }
    cache = { at: clock(), map };
    return map;
  }
  const on = (c: Map<string, string>) => c.get("enabled") === "1";

  async function reached(playerId: string, stage: number): Promise<{ meta: string | null } | null> {
    const res = await db.execute(sql`select meta from puzzle_progress where player_id = ${playerId}::uuid and stage = ${stage}`);
    return res.rows.length ? { meta: res.rows[0].meta == null ? null : String(res.rows[0].meta) } : null;
  }
  async function mark(playerId: string, stage: number, meta: string | null = null): Promise<boolean> {
    const res = await db.execute(sql`
      insert into puzzle_progress (player_id, stage, meta) values (${playerId}::uuid, ${stage}, ${meta})
      on conflict (player_id, stage) do nothing returning stage`);
    return res.rows.length > 0;
  }
  const note = (playerId: string, from: string, body: string) =>
    db.execute(sql`insert into admin_messages (recipient_id, from_name, body) values (${playerId}, ${from}, ${body})`);

  /** One clue for the browser to show. Returns {} when the puzzle is off or that clue isn't set. */
  async function clue(key: unknown): Promise<Record<string, unknown>> {
    const c = await config();
    if (!on(c) || typeof key !== "string" || !(CLUE_KEYS as readonly string[]).includes(key)) return {};
    const get = (k: string) => c.get(k);
    switch (key as ClueKey) {
      case "title": return get("title_text") ? { text: get("title_text"), at: Math.max(2, Number(get("title_at")) || 100) } : {};
      case "square": {
        const [col, row] = (get("square") ?? "").split(",").map((n) => Number(n.trim()));
        return get("square_text") && Number.isInteger(col) && Number.isInteger(row) ? { col, row, text: get("square_text") } : {};
      }
      case "poem": return get("poem") ? { text: get("poem") } : {};
      case "morse": return get("morse") ? { text: get("morse") } : {};
      case "duel": return get("duel_text") ? { text: get("duel_text") } : {};
      case "devlog": {
        try {
          const list = JSON.parse(get("devlog_extra") ?? "[]") as unknown;
          if (!Array.isArray(list)) return {};
          const entries = list.slice(0, 20).flatMap((e) => {
            const o = e as Record<string, unknown>;
            const kind = o.kind === "fix" || o.kind === "news" ? o.kind : "new";
            return typeof o.text === "string" && /^\d{4}-\d{2}-\d{2}$/.test(String(o.date)) ? [{ date: String(o.date), kind, text: o.text.slice(0, 600) }] : [];
          });
          return { entries };
        } catch { return {}; }
      }
    }
  }

  /** Stage 4: a Court case with the secret title is quietly dismissed with a riddle. True if it was handled here. */
  async function court(playerId: string, title: unknown): Promise<boolean> {
    const c = await config();
    const word = norm(c.get("court_word"));
    if (!on(c) || !word || norm(title) !== word || !c.get("riddle")) return false;
    const have = await reached(playerId, STAGE.court);
    const sent = Number(have?.meta ?? 0);
    if (!have) await mark(playerId, STAGE.court, "1");
    if (sent < 5) {
      if (have) await db.execute(sql`update puzzle_progress set meta = ${String(sent + 1)} where player_id = ${playerId}::uuid and stage = ${STAGE.court}`);
      await note(playerId, "Big Button Court", `Your case "${String(title).trim().slice(0, 40)}" is outside this court's jurisdiction. ${c.get("riddle")}`);
    }
    return true;
  }

  /** Stage 5: called with the round a player just finished having bet only the secret bet. Returns the note once they have a streak. */
  async function rouletteRound(playerId: string, round: number): Promise<string | null> {
    const c = await config();
    if (!on(c) || !c.get("roulette_note") || !Number.isInteger(round)) return null;
    if (!(await reached(playerId, STAGE.court))) return null;
    const need = Math.max(1, Math.min(10, Number(c.get("roulette_streak")) || 3));
    const row = await reached(playerId, STAGE.streak);
    const [lastRaw, countRaw] = (row?.meta ?? "").split(":");
    const last = Number(lastRaw), count = Number(countRaw);
    let next = count;
    if (!row) { await mark(playerId, STAGE.streak, `${round}:1`); next = 1; }
    else if (last === round) next = count;
    else {
      next = last === round - 1 ? count + 1 : 1;
      await db.execute(sql`update puzzle_progress set meta = ${`${round}:${next}`} where player_id = ${playerId}::uuid and stage = ${STAGE.streak}`);
    }
    if (next < need) return null;
    await mark(playerId, STAGE.roulette);
    return c.get("roulette_note") ?? null;
  }

  async function earliest(limit: number) {
    const res = await db.execute(sql`select id, name, emoji, (extract(epoch from created_at) * 1000)::bigint::text as at from players order by created_at asc, id asc limit ${limit + 10}`);
    return res.rows.filter((r) => !isAdminEmoji(String(r.emoji))).slice(0, limit).map((r) => ({ id: String(r.id), name: String(r.name), at: Number(r.at) }));
  }
  async function secretList(): Promise<string[]> {
    const res = await db.execute(sql`select p.name from puzzle_progress g join players p on p.id = g.player_id where g.stage = ${STAGE.done} order by g.reached_at asc limit 200`);
    return res.rows.map((r) => String(r.name));
  }

  /** Is this the secret address? (No login needed: the page uses it to decide between the Vault and a plain 404.) */
  async function vaultKeyOk(key: unknown): Promise<boolean> {
    const c = await config();
    const want = norm(c.get("vault_key"));
    return on(c) && !!want && norm(key) === want;
  }

  /** Stage 9: the Vault, for a player who got through stage 5. null = show a plain 404. */
  async function vault(playerId: string, key: unknown) {
    if (!(await vaultKeyOk(key)) || !(await reached(playerId, STAGE.roulette))) return null;
    await mark(playerId, STAGE.vault);
    const done = !!(await reached(playerId, STAGE.done));
    return { ledger: (await earliest(10)).map((r) => ({ name: r.name, at: r.at })), done, list: done ? await secretList() : null };
  }

  /** Stage 10: who clicked first? */
  async function answer(playerId: string, text: unknown) {
    if (!(await reached(playerId, STAGE.vault))) throw new HttpError("The button does not remember that.", 400);
    const now = clock();
    const recent = (tries.get(playerId) ?? []).filter((t) => now - t < ANSWER_WINDOW_MS);
    if (recent.length >= ANSWER_TRIES) { tries.set(playerId, recent); throw new HttpError("Slow down. Try again in a minute.", 429); }
    tries.set(playerId, [...recent, now]);
    const first = (await earliest(1))[0];
    if (!first || typeof text !== "string" || norm(text) !== norm(first.name)) throw new HttpError("The button does not remember that.", 400);
    const fresh = await mark(playerId, STAGE.done);
    let reward = 0;
    if (fresh) {
      const c = await config();
      reward = Math.max(0, Math.min(MAX_REWARD, Math.floor(Number(c.get("reward_clicks")) || 0)));
      if (reward > 0) await db.execute(sql`update players set clicks = clicks + ${reward} where id = ${playerId}::uuid`);
      await note(playerId, "The Big Button", `The button remembers, and so do you. You solved the secret. ${reward > 0 ? `${reward.toLocaleString("en-US")} clicks have been added to your account. ` : ""}Keep it quiet.`);
    }
    return { ok: true, reward, list: await secretList() };
  }

  return { clue, court, rouletteRound, vaultKeyOk, vault, answer, reset: () => { cache = null; tries.clear(); } };
}
