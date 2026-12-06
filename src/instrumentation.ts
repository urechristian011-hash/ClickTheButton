/** Runs once when the server starts: brings the database schema (and one-off cleanups in it) up to date. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.DATABASE_URL) return;
  try {
    const { ensureSchema } = await import("@/db/ensure");
    if (await ensureSchema()) {
      // mask what players already wrote, once per version of the message filter
      const [{ db }, { scrubPast }] = await Promise.all([import("@/db"), import("@/lib/moderation/scrub")]);
      const report = await scrubPast(db as never);
      if (report) console.log("message filter: scrubbed past messages", report);
    }
  } catch (error) {
    console.error("startup schema check failed", error);
  }
}
