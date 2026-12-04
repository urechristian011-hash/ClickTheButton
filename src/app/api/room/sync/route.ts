import { db } from "@/db";
import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { HttpError } from "@/lib/http-error";
import { createRoomRelay } from "@/lib/room/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const relay = createRoomRelay(db as never);

/** POST /api/room/sync — join/update/leave a presence room and get the other players' presence back. */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    // sendBeacon posts text/plain, so parse the text ourselves
    body = JSON.parse(await request.text());
  } catch {
    return Response.json({ error: "Bad request." }, { status: 400 });
  }
  try {
    const result = await withDbRetry(() => relay.sync(body));
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
    console.error("room sync failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
