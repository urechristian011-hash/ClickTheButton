import { playerRoute } from "@/lib/games/http";
import { HttpError } from "@/lib/http-error";
import { support } from "@/lib/support/instance";
import { isAdminEmoji } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/admin/inbox — admins list the play testers' messages; `{ dismiss: id }` marks one handled. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player, body }) => {
    if (!isAdminEmoji(player.emoji)) throw new HttpError("Not authorized.", 403);
    if (body.dismiss !== undefined) await support.dismiss(body.dismiss);
    return { messages: await support.list() };
  });
}
