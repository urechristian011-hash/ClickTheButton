/**
 * Keeps background polling from hammering the server when nobody is looking.
 *
 * - A hidden tab never polls.
 * - A visible tab that hasn't seen a click, key press or tap for IDLE_MS polls only every IDLE_EVERY-th time
 *   (an open-but-forgotten tab used to cost ~1 request a second, all day).
 *
 * Usage: `const gate = createPollGate(); setInterval(() => { if (gate()) void load(); }, 5000)`.
 */
const IDLE_MS = 90_000;
const IDLE_EVERY = 6;

let lastInput = 0;
let listening = false;

function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  lastInput = Date.now();
  const touch = () => {
    lastInput = Date.now();
  };
  for (const ev of ["pointerdown", "keydown", "wheel", "touchstart", "mousemove"]) {
    window.addEventListener(ev, touch, { passive: true });
  }
}

export function isIdle(): boolean {
  return Date.now() - lastInput > IDLE_MS;
}

export function createPollGate(): () => boolean {
  listen();
  let skipped = 0;
  return () => {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return false;
    if (!isIdle()) {
      skipped = 0;
      return true;
    }
    skipped += 1;
    if (skipped >= IDLE_EVERY) {
      skipped = 0;
      return true;
    }
    return false;
  };
}
