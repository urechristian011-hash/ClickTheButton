/** The play-test application form: one definition shared by the form, the server check and the admin view. */
export type Question =
  | { id: string; label: string; kind: "choice"; options: string[] }
  | { id: string; label: string; kind: "text"; required: boolean; max: number; hint?: string };

export const QUESTIONS: Question[] = [
  { id: "frequency", label: "How often do you get on the website?", kind: "choice", options: ["Several times a day", "About once a day", "A few times a week", "Once a week or less"] },
  { id: "tenure", label: "How long have you been using it?", kind: "choice", options: ["Less than a week", "1–4 weeks", "1–3 months", "More than 3 months"] },
  { id: "device", label: "What do you mostly play on?", kind: "choice", options: ["Phone", "Tablet", "Laptop or desktop"] },
  { id: "experience", label: "Have you tested games or reported bugs before?", kind: "choice", options: ["Never", "A little", "Quite a lot"] },
  { id: "hours", label: "How many hours a week could you spend play testing?", kind: "choice", options: ["Under 1", "1–3", "3–6", "More than 6"] },
  { id: "why", label: "Why do you want to be a play tester?", kind: "text", required: true, max: 500, hint: "A sentence or two is plenty." },
  { id: "notes", label: "Anything else we should know?", kind: "text", required: false, max: 500 },
];

export type Answers = Record<string, string>;
export type PlaytestStatus = "none" | "pending" | "approved" | "denied";

/** Returns clean answers, or an error message for the first problem. */
export function validateAnswers(raw: unknown): { ok: true; answers: Answers } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Fill in the form first." };
  const input = raw as Record<string, unknown>;
  const answers: Answers = {};
  for (const q of QUESTIONS) {
    const v = input[q.id];
    if (q.kind === "choice") {
      if (typeof v !== "string" || !q.options.includes(v)) return { ok: false, error: `Pick an answer for “${q.label}”` };
      answers[q.id] = v;
    } else {
      const text = typeof v === "string" ? v.trim() : "";
      if (q.required && text.length < 5) return { ok: false, error: `Please answer “${q.label}” (a few words at least).` };
      if (text.length > q.max) return { ok: false, error: `Keep “${q.label}” under ${q.max} characters.` };
      if (text) answers[q.id] = text;
    }
  }
  return { ok: true, answers };
}
