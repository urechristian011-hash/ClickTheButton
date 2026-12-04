import { playerRoute } from "@/lib/games/http";
import { HttpError } from "@/lib/http-error";
import { playtest } from "@/lib/playtest/instance";
import { support } from "@/lib/support/instance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/messages/to-admins — an approved play tester sends the admins a message. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player, body }) => {
    if ((await playtest.status(player.id)) !== "approved") throw new HttpError("Only approved play testers can message the admins.", 403);
    return support.send(player, body.message);
  });
}
