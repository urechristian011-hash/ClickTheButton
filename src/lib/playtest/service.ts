import { sql } from "drizzle-orm";
import { HttpError } from "@/lib/http-error";
import { isAdminEmoji } from "@/lib/types";
import { validateAnswers } from "./rules";
import type { Answers, PlaytestStatus } from "./rules";

type Row = Record<string, unknown>;
export type Executor = { execute: (query: ReturnType<typeof sql>) => Promise<{ rows: Row[] }> };

export type Application = {
  id: string;
  playerId: string;
  name: string;
  emoji: string;
  clicks: number;
  status: Exclude<PlaytestStatus, "none">;
  answers: Answers;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
};

export function createPlaytest(db: Executor) {
  async function status(playerId: string): Promise<PlaytestStatus> {
    const res = await db.execute(sql`select status from playtest_applications where player_id = ${playerId}`);
    const s = res.rows[0]?.status;
    return s === "pending" || s === "approved" || s === "denied" ? s : "none";
  }

  /** Approved play testers and admins can open the games. */
  async function hasAccess(player: { id: string; emoji: string }): Promise<boolean> {
    return isAdminEmoji(player.emoji) || (await status(player.id)) === "approved";
  }

  async function apply(playerId: string, raw: unknown): Promise<{ status: PlaytestStatus }> {
    const checked = validateAnswers(raw);
    if (!checked.ok) throw new HttpError(checked.error, 400);
    const res = await db.execute(sql`
      insert into playtest_applications (player_id, answers, status)
      values (${playerId}, ${JSON.stringify(checked.answers)}::jsonb, 'pending')
      on conflict (player_id) do update
        set answers = excluded.answers, status = 'pending', created_at = now(), decided_at = null, decided_by = null
        where playtest_applications.status <> 'approved'
      returning status`);
    if (!res.rows[0]) throw new HttpError("You're already an approved play tester.", 409);
    return { status: "pending" };
  }

  async function list(): Promise<Application[]> {
    const res = await db.execute(sql`
      select a.id, a.player_id, a.answers, a.status, a.created_at, a.decided_at, a.decided_by,
             p.name, p.emoji, p.clicks
      from playtest_applications a join players p on p.id = a.player_id
      order by (a.status = 'pending') desc, coalesce(a.decided_at, a.created_at) desc
      limit 200`);
    return res.rows.map((r) => ({
      id: String(r.id),
      playerId: String(r.player_id),
      name: String(r.name),
      emoji: String(r.emoji),
      clicks: Number(r.clicks),
      status: r.status as Application["status"],
      answers: (r.answers ?? {}) as Answers,
      createdAt: new Date(String(r.created_at)).toISOString(),
      decidedAt: r.decided_at ? new Date(String(r.decided_at)).toISOString() : null,
      decidedBy: r.decided_by ? String(r.decided_by) : null,
    }));
  }

  async function decide(applicationId: string, action: unknown, adminName: string): Promise<void> {
    if (action !== "approve" && action !== "deny") throw new HttpError("Unknown action.", 400);
    const next = action === "approve" ? "approved" : "denied";
    const res = await db.execute(sql`
      update playtest_applications set status = ${next}, decided_at = now(), decided_by = ${adminName}
      where id = ${applicationId} returning id`);
    if (!res.rows[0]) throw new HttpError("That application no longer exists.", 404);
  }

  return { status, hasAccess, apply, list, decide };
}
