import { ensureSchema } from "@/db/ensure";

type PgError = { code?: unknown; message?: unknown; cause?: unknown };

/**
 * Drizzle wraps driver errors, so the Postgres SQLSTATE usually lives on
 * `error.cause` (or deeper). Walk the chain looking for a `code`.
 */
function findInCauseChain(
  error: unknown,
  pick: (candidate: PgError) => string | null,
  depth = 0,
): string {
  if (!error || typeof error !== "object" || depth > 5) return "";
  const found = pick(error as PgError);
  if (found) return found;
  return findInCauseChain((error as PgError).cause, pick, depth + 1);
}

function errorCode(error: unknown): string {
  return findInCauseChain(error, (candidate) =>
    typeof candidate.code === "string" && candidate.code ? candidate.code : null,
  );
}

function errorMessage(error: unknown): string {
  return findInCauseChain(error, (candidate) =>
    typeof candidate.message === "string" && candidate.message ? candidate.message : null,
  );
}

/** SQLSTATEs: 42P01 undefined_table, 42703 undefined_column. */
export function isSchemaError(error: unknown): boolean {
  const code = errorCode(error);
  return code === "42P01" || code === "42703";
}

/**
 * TCP/DNS failures and Postgres connection-class SQLSTATEs (08xxx) plus
 * "server closed the connection" (53xxx) — typical when a hosted database
 * (Neon free tier, etc.) is asleep and the first attempt dies.
 */
export function isTransientDbError(error: unknown): boolean {
  const code = errorCode(error);
  if (["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "ENOTFOUND", "EPIPE"].includes(code)) {
    return true;
  }
  if (/^(08|57|53)/.test(code)) return true;
  const message = errorMessage(error);
  return /connection terminated|connection timeout|timeout exceeded|socket hang up|terminated/i.test(
    message,
  );
}

export function describeDbError(error: unknown): string {
  if (isSchemaError(error)) {
    return "The database is behind the app — sync it with `npm run db:push:remote` using your production DATABASE_URL (README, Step 2).";
  }
  if (isTransientDbError(error)) {
    return "The database is waking up — please try again in a few seconds.";
  }
  return "Could not complete that right now. Please try again.";
}

export function statusForDbError(error: unknown): number {
  return isSchemaError(error) || isTransientDbError(error) ? 503 : 500;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Run a database operation, with two fixes applied automatically:
 *  1. schema errors → try to self-heal the table, then retry once;
 *  2. transient connection errors → wait briefly, then retry once.
 */
export async function withDbRetry<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (isSchemaError(error)) {
      console.warn("schema drift detected, attempting self-heal", errorCode(error));
      await ensureSchema();
      return operation();
    }
    if (isTransientDbError(error)) {
      await sleep(700);
      return operation();
    }
    throw error;
  }
}
