import type { StoredPlayer } from "@/lib/types";

type Clue = Record<string, unknown>;
const cache = new Map<string, Promise<Clue>>();

/** Ask the server for one hidden-feature clue. Always resolves ({} if there is nothing), and each clue is fetched once per page load. */
export function getClue(player: Pick<StoredPlayer, "id" | "secret"> | null, key: string): Promise<Clue> {
  if (!player) return Promise.resolve({});
  const id = `${player.id}:${key}`;
  let hit = cache.get(id);
  if (!hit) {
    hit = fetch("/api/puzzle", { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", body: JSON.stringify({ playerId: player.id, secret: player.secret, k: key }) })
      .then((r) => (r.ok ? (r.json() as Promise<Clue>) : {}))
      .catch(() => ({}));
    cache.set(id, hit);
  }
  return hit;
}

let restore: number | null = null;
/** Count this session's clicks; on the magic one, flash the tab title. */
export function titleTick(player: Pick<StoredPlayer, "id" | "secret"> | null, onShow?: (text: string) => void): void {
  if (typeof window === "undefined" || !player) return;
  let n = 0;
  try {
    n = (Number(window.sessionStorage.getItem("bb:n")) || 0) + 1;
    window.sessionStorage.setItem("bb:n", String(n));
  } catch {
    return;
  }
  void getClue(player, "title").then((c) => {
    if (typeof c.text !== "string" || n !== c.at) return;
    onShow?.(c.text);
    const old = restore === null ? document.title : null;
    if (restore !== null) window.clearTimeout(restore);
    const keep = old ?? document.title;
    document.title = c.text;
    restore = window.setTimeout(() => { document.title = keep; restore = null; }, 5000);
  });
}
