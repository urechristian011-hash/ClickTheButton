import { HttpError } from "@/lib/http-error";
import { playtest } from "@/lib/playtest/instance";
import { fame } from "@/lib/fame/instance";
import { playerRoute } from "@/lib/games/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/fame/fret — Fret Rush reports a finished song's score for the Wall of Fame. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player, body }) => {
    if (!(await playtest.hasAccess(player))) throw new HttpError("The games are for approved play testers.", 403);
    return fame.submitFret(player.id, body);
  });
}
