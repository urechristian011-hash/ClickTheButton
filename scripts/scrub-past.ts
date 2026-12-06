// Re-checks every past name, club name, gift note and support message with the current message filter, even if this
// filter version has already been applied:   DATABASE_URL=… npm run moderation:scrub
import { db, pool } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { scrubPast, type ScrubDb } from "@/lib/moderation/scrub";

ensureSchema()
  .then(() => scrubPast(db as unknown as ScrubDb, { force: true }))
  .then((report) => console.log("scrubbed", report))
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => pool.end());
