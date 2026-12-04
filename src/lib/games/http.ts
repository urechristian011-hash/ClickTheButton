import { describeDbError, statusForDbError, withDbRetry } from "@/lib/db-retry";
import { HttpError } from "@/lib/http-error";
import { isUuid } from "@/lib/leaderboard";
import { verifyPlayer } from "@/lib/player";
import type { VerifiedPlayer } from "@/lib/player";

type Handler = (args: { player: VerifiedPlayer; body: Record<string, unknown> }) => Promise<unknown>;

/** Shared plumbing for the games' POST routes: parse, authenticate by id+secret, self-heal the DB, friendly errors. */
export async function playerRoute(request: Request, handler: Handler): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (!isUuid(body.playerId) || !isUuid(body.secret)) {
    return Response.json({ error: "Unknown player." }, { status: 401 });
  }
  try {
    const checked = await verifyPlayer(body.playerId, body.secret);
    if (!checked.ok) return Response.json({ error: checked.error }, { status: checked.status });
    const result = await withDbRetry(() => handler({ player: checked.player, body }));
    return Response.json(result ?? {}, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
    
    console.error("game reward route failed", error);
    return Response.json({ error: describeDbError(error) }, { status: statusForDbError(error) });
  }
}
