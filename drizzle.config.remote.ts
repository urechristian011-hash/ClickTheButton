import "dotenv/config";
import type { Config } from "drizzle-kit";

/**
 * Config used to push the schema to a HOSTED database (Neon, Supabase, ...).
 *
 *   DATABASE_URL="postgresql://..." npx drizzle-kit push --config drizzle.config.remote.ts
 *
 * The plain `drizzle.config.json` in this repo points at the local dev database.
 */
const url = process.env.DATABASE_URL;

if (!url) {
  throw new Error("DATABASE_URL is required to push the schema to a remote database.");
}

export default {
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url,
    ssl: /localhost|127\.0\.0\.1/.test(url) ? false : "require",
  },
} satisfies Config;
