import { HttpError } from "@/lib/http-error";
import { playerRoute } from "@/lib/games/http";
import { puzzle } from "@/lib/puzzle/instance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/puzzle: {k:"title"|...} asks for one clue; {k:"vault", key} opens the vault; {k:"answer", text} answers it. */
export async function POST(request: Request) {
  return playerRoute(request, async ({ player, body }) => {
    if (body.k === "vault") {
      const v = await puzzle.vault(player.id, body.key);
      if (!v) throw new HttpError("Not found.", 404);
      return v;
    }
    if (body.k === "answer") return puzzle.answer(player.id, body.text);
    return puzzle.clue(body.k);
  });
}
