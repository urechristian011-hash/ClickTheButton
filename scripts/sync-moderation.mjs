// Keeps the browser copy of the message filter (used by the games in public/games) identical to the server's.
//   node scripts/sync-moderation.mjs          copy src/lib/moderation/filter.js -> public/games/moderation.js
//   node scripts/sync-moderation.mjs --check  exit 1 if the copy is out of date
import { readFileSync, writeFileSync } from "node:fs";
const src = new URL("../src/lib/moderation/filter.js", import.meta.url);
const dst = new URL("../public/games/moderation.js", import.meta.url);
const want = readFileSync(src, "utf8");
if (process.argv.includes("--check")) {
  let have = "";
  try { have = readFileSync(dst, "utf8"); } catch { /* missing */ }
  if (have !== want) { console.error("public/games/moderation.js is out of date: run node scripts/sync-moderation.mjs"); process.exit(1); }
  console.log("moderation copy in sync");
} else {
  writeFileSync(dst, want);
  console.log("copied to public/games/moderation.js");
}
