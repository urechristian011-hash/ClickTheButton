import { clean } from "@/lib/moderation/filter";
/** Smallest single gift, in clicks. There is no upper limit and no daily limit: send as much as you have. */
export const MIN_SEND = 10;
export const MAX_NOTE_LENGTH = 80;

/** A gift note with control characters removed, trimmed, cut to length and any inappropriate words masked. */
export function cleanNote(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return Array.from(raw)
    .filter((c) => c >= " " && c !== String.fromCharCode(127))
    .join("")
    .trim()
    .slice(0, MAX_NOTE_LENGTH)
    .replace(/^[\s\S]*$/, (t) => clean(t));
}
