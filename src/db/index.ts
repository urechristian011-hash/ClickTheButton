import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

/**
 * Hosted Postgres providers (Neon, Supabase, Railway, ...) require TLS.
 * Local sandbox Postgres does not, so only enable it when we are clearly
 * talking to a remote host.
 */
const isLocal = /@(localhost|127\.0\.0\.1|::1|postgres|db)[:/]/.test(databaseUrl);
const wantsSsl = /sslmode=(require|verify-ca|verify-full)/.test(databaseUrl) || !isLocal;

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ??
  new Pool({
    connectionString: databaseUrl,
    ssl: wantsSsl ? { rejectUnauthorized: false } : undefined,
    max: process.env.NODE_ENV === "production" ? 5 : 10,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
}

export const db = drizzle(pool, { schema });
