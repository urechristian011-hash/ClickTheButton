import { sql } from "drizzle-orm";
import { HttpError } from "@/lib/http-error";

type Executor = { execute<T = Record<string, unknown>>(query: ReturnType<typeof sql>): Promise<{ rows: T[] }> };

export const MAX_PEERS_PER_ROOM = 8;
export const MAX_PRESENCE_BYTES = 3000;
const ROOM_RE = /^[a-z0-9:_-]{1,64}$/i;
const PEER_RE = /^[a-z0-9-]{8,64}$/i;

export type RoomPeer = { peer: string; presence: Record<string, unknown> };
export type SyncInput = { room?: unknown; peer?: unknown; patch?: unknown; ttl?: unknown; leave?: unknown };
export type SyncResult = { peers: RoomPeer[]; now: number };

/**
 * A tiny presence relay over plain HTTP. Every player in a "room" keeps one row of presence data; each
 * sync merges the caller's changes into their row and returns everyone else's. Because it is ordinary
 * same-origin HTTP it works through web proxies, on Netlify and on Elastic Beanstalk alike.
 */
export function createRoomRelay(db: Executor) {
  async function sync(input: SyncInput): Promise<SyncResult> {
    const room = typeof input.room === "string" ? input.room : "";
    const peer = typeof input.peer === "string" ? input.peer : "";
    if (!ROOM_RE.test(room) || !PEER_RE.test(peer)) throw new HttpError("Bad room or peer id.");

    if (input.leave === true) {
      await db.execute(sql`delete from room_peers where room = ${room} and peer = ${peer}`);
      return { peers: [], now: Date.now() };
    }

    let patch: Record<string, unknown> = {};
    if (input.patch !== undefined && input.patch !== null) {
      if (typeof input.patch !== "object" || Array.isArray(input.patch)) throw new HttpError("Bad presence.");
      patch = input.patch as Record<string, unknown>;
    }
    const json = JSON.stringify(patch);
    if (json.length > MAX_PRESENCE_BYTES) throw new HttpError("Presence too large.", 413);
    const ttl = Math.min(15, Math.max(3, Math.floor(Number(input.ttl)) || 8));

    // refuse a ninth player in a room (existing players can always keep syncing)
    const crowd = await db.execute<{ n: number | string; me: boolean }>(sql`
      select count(*)::int as n, coalesce(bool_or(peer = ${peer}), false) as me
      from room_peers where room = ${room} and updated_at > now() - interval '15 seconds'`);
    if (Number(crowd.rows[0]?.n ?? 0) >= MAX_PEERS_PER_ROOM && !crowd.rows[0]?.me) throw new HttpError("This room is full.", 429);

    await db.execute(sql`
      insert into room_peers (room, peer, presence, updated_at)
      values (${room}, ${peer}, ${json}::jsonb, now())
      on conflict (room, peer) do update
        set presence = room_peers.presence || excluded.presence, updated_at = now()`);

    const others = await db.execute<{ peer: string; presence: Record<string, unknown> }>(sql`
      select peer, presence from room_peers
      where room = ${room} and peer <> ${peer} and updated_at > now() - (${ttl}::int * interval '1 second')`);

    // tidy up abandoned rows now and then
    if (Math.random() < 0.02) await db.execute(sql`delete from room_peers where updated_at < now() - interval '1 minute'`);

    return { peers: others.rows.map((r) => ({ peer: r.peer, presence: r.presence ?? {} })), now: Date.now() };
  }
  return { sync };
}
