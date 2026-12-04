import { sql } from "drizzle-orm";
import { db } from "@/db";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SLOT_SECONDS = 60;
const SLOTS = 1440; // 1440 × 1 min = 24 hours

/**
 * GET /api/stats/cps — worldwide clicks per second over the last 24 hours,
 * per minute (oldest first). Built from the per-minute
 * click_buckets table, so history starts from when that table was created.
 */
export async function GET() {
  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const currentSlot = Math.floor(nowSec / SLOT_SECONDS);
    const firstSlot = currentSlot - (SLOTS - 1);
    const firstStart = firstSlot * SLOT_SECONDS;

    const result = await withDbRetry(() =>
      db.execute<{ slot: number | string; clicks: number | string }>(sql`
        select floor(extract(epoch from bucket) / ${SLOT_SECONDS}::double precision)::bigint as slot,
               sum(clicks)::bigint as clicks
        from click_buckets
        where bucket >= to_timestamp(${firstStart}::double precision)
        group by slot
      `),
    );

    const clicksBySlot = new Map<number, number>();
    for (const row of result.rows) {
      clicksBySlot.set(Number(row.slot), Number(row.clicks));
    }

    let totalClicks = 0;
    let peakCps = 0;
    const points: { t: number; cps: number }[] = [];

    for (let slot = firstSlot; slot <= currentSlot; slot += 1) {
      const clicks = clicksBySlot.get(slot) ?? 0;
      totalClicks += clicks;
      const slotStart = slot * SLOT_SECONDS;
      const cps = Math.round((clicks / SLOT_SECONDS) * 100) / 100;
      if (cps > peakCps) peakCps = cps;
      points.push({ t: slotStart * 1000, cps });
    }

    return Response.json(
      { points, peakCps, totalClicks, slotSeconds: SLOT_SECONDS },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("cps stats failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
