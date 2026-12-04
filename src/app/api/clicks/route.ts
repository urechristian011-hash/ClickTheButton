import { sql } from "drizzle-orm";
import { db } from "@/db";
import { players } from "@/db/schema";
import { clickValue } from "@/lib/wall/rules";
import { isUuid } from "@/lib/leaderboard";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Max clicks accepted in a single request. */
export const MAX_BATCH = 100;
/** Sustained clicks per second the server will credit (token bucket refill rate). */
const MAX_CPS = 25;
/** Burst allowance in seconds worth of tokens (25 * 2.4 = 60 clicks). */
const BURST_SECONDS = 2.4;

export async function POST(request: Request) {
  let body: unknown;
  try {
    // `navigator.sendBeacon` posts text/plain, so parse the raw body.
    const raw = await request.text();
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const payload = (body ?? {}) as {
    playerId?: unknown;
    secret?: unknown;
    amount?: unknown;
    cps?: unknown;
    elapsedMs?: unknown;
  };

  if (!isUuid(payload.playerId) || !isUuid(payload.secret)) {
    return Response.json({ error: "Unknown player." }, { status: 401 });
  }

  const requested = Number(payload.amount);
  if (!Number.isFinite(requested) || requested < 1) {
    return Response.json({ error: "Nothing to record." }, { status: 400 });
  }

  const amount = Math.min(Math.floor(requested), MAX_BATCH);

  // Sanity-bound the self-reported stats fields — these only feed the admin
  // "highest cps" / "average cps" readout, never the actual click total, so
  // a spoofed value can't inflate anyone's score. Still, clamp generously to
  // keep obviously-bogus numbers out of the database.
  const requestedCps = Number(payload.cps);
  const reportedCps = Number.isFinite(requestedCps) && requestedCps > 0
    ? Math.min(requestedCps, 500)
    : 0;

  const requestedElapsedMs = Number(payload.elapsedMs);
  const reportedElapsedSeconds = Number.isFinite(requestedElapsedMs) && requestedElapsedMs > 0
    ? Math.min(requestedElapsedMs / 1000, 5)
    : 0;

  try {
    // Token bucket: `updated_at` acts as the bucket's virtual clock. A player
    // accumulates MAX_CPS tokens per second, capped at BURST_SECONDS worth, so
    // bursty-but-human clicking is always credited while scripts get throttled.
    const run = () =>
      db.execute<{ clicks: number | string; granted: number | string; gained: number | string; squares: number | string; boost: number | string }>(sql`
      with bucket as (
        select id,
               greatest(
                 updated_at,
                 now() - (${BURST_SECONDS}::double precision * interval '1 second')
               ) as base
        from ${players}
        where id = ${payload.playerId} and secret = ${payload.secret}
      ),
      granted as (
        select id,
               base,
               least(
                 ${amount}::int,
                 greatest(
                   0,
                   floor(extract(epoch from (now() - base)) * ${MAX_CPS}::double precision)::int
                 )
               ) as amt
        from bucket
      ),
      valued as (
        select g.id,
               g.base,
               g.amt,
               o.squares,
               coalesce(fb.bonus, 0) as boost,
               -- exact integer maths in thousandths: each owned wall square adds
               -- 0.001 to every click, and the fractional remainder is carried.
               g.amt::bigint * (1000 + o.squares + coalesce(fb.bonus, 0) * 1000) + round(p.click_frac * 1000)::bigint as milli
        from granted g
        join ${players} p on p.id = g.id
        left join fame_boost fb on fb.player_id = g.id
        cross join lateral (
          select count(*)::int as squares from pixel_wall w where w.owner_id = g.id
        ) o
      )
      update ${players} p
      set clicks = p.clicks + (v.milli / 1000)::int,
          click_frac = (v.milli % 1000)::double precision / 1000,
          updated_at = v.base + ((v.amt::double precision / ${MAX_CPS}::double precision) * interval '1 second'),
          highest_cps = greatest(p.highest_cps, ${reportedCps}::double precision),
          active_seconds = p.active_seconds + ${reportedElapsedSeconds}::double precision
      from valued v
      where p.id = v.id
      returning p.clicks, v.amt as granted, (v.milli / 1000)::int as gained, v.squares, v.boost
    `);

    const result = await withDbRetry(run);

    const row = result.rows[0];
    if (!row) {
      return Response.json({ error: "Unknown player." }, { status: 401 });
    }

    // Record the credited clicks in a per-minute bucket for the worldwide
    // clicks/sec graph. Best-effort: a failure here must never lose clicks.
    const granted = Number(row.gained);
    if (granted > 0) {
      try {
        await withDbRetry(() =>
          db.execute(sql`
            insert into click_buckets (bucket, clicks)
            values (date_trunc('minute', now()), ${granted}::bigint)
            on conflict (bucket) do update set clicks = click_buckets.clicks + excluded.clicks
          `),
        );
        if (Math.random() < 0.005) {
          await db.execute(sql`delete from click_buckets where bucket < now() - interval '48 hours'`);
        }
      } catch (bucketError) {
        console.error("click bucket write failed", bucketError);
      }
    }

    return Response.json({ clicks: Number(row.clicks), squares: Number(row.squares), value: clickValue(Number(row.squares)) + Number(row.boost), boost: Number(row.boost), granted: Number(row.granted) }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("click failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
