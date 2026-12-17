/** Big Button Court: limits and timings. Pure constants + validators. */
const HOUR = 3_600_000;
export const COURT = {
  titleMin: 3,
  titleMax: 80,
  grievanceMin: 20,
  grievanceMax: 1500,
  statementMax: 700,
  /** Statements each side may make to the judge. */
  statements: 5,
  /** Open (not yet decided) cases one player may have as plaintiff. */
  maxOpen: 3,
  feeMax: 1_000_000_000,
  /** The plaintiff has this long after approval to pay the fee. */
  plaintiffPayMs: 72 * HOUR,
  /** The defendant has this long after approval to pay and show up; after that the plaintiff is heard alone. */
  defendantJoinMs: 48 * HOUR,
  /** A hearing is decided with whatever has been said once it has been open this long. */
  hearingMs: 24 * HOUR,
  /** A judge call that has been running this long is considered dead. */
  busyMs: 60_000,
  docket: 20,
} as const;

export type Verdict = "plaintiff" | "defendant" | "neither";
export const isVerdict = (v: unknown): v is Verdict => v === "plaintiff" || v === "defendant" || v === "neither";

export function validateFiling(raw: unknown): { ok: true; against: string; title: string; grievance: string } | { ok: false; error: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const against = typeof r.against === "string" ? r.against.trim() : "";
  const title = typeof r.title === "string" ? r.title.trim().replace(/\s+/g, " ") : "";
  const grievance = typeof r.grievance === "string" ? r.grievance.trim() : "";
  if (!against) return { ok: false, error: "Say who you are filing against (their username)." };
  if (title.length < COURT.titleMin || title.length > COURT.titleMax) return { ok: false, error: `The title must be ${COURT.titleMin}-${COURT.titleMax} characters.` };
  if (grievance.length < COURT.grievanceMin) return { ok: false, error: `Explain the grievance in at least ${COURT.grievanceMin} characters.` };
  if (grievance.length > COURT.grievanceMax) return { ok: false, error: `The grievance can be at most ${COURT.grievanceMax} characters.` };
  return { ok: true, against, title, grievance };
}

/** The most clicks the judge may move in one case: blank means 0 (none). */
export function validateMaxAward(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return 0;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= COURT.feeMax ? n : null;
}

export function validateFee(raw: unknown): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= COURT.feeMax ? n : null;
}
