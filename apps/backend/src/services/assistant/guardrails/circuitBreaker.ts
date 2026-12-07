/**
 * In-memory circuit breaker for OpenAI calls.
 *
 * Tracks outcomes in a rolling 5-minute window. When at least MIN_SAMPLES
 * attempts have been seen in the window and the failure ratio exceeds
 * MAX_FAILURE_RATIO, the circuit opens for OPEN_DURATION_MS and the LLM
 * client throws CircuitOpenError without making a network call.
 *
 * Single-process limitation: multi-process deploys would each track their
 * own counter. Documented in services/assistant/README.md.
 */

const WINDOW_MS = 5 * 60 * 1000;
const OPEN_DURATION_MS = 5 * 60 * 1000;
const MIN_SAMPLES = 10;
const MAX_FAILURE_RATIO = 0.1;

interface Event {
  ts: number;
  ok: boolean;
}

const events: Event[] = [];
let openUntil: number | null = null;

export class CircuitOpenError extends Error {
  constructor() {
    super("Assistant circuit breaker is open");
    this.name = "CircuitOpenError";
  }
}

function prune(now: number): void {
  const cutoff = now - WINDOW_MS;
  while (events.length > 0 && events[0].ts < cutoff) {
    events.shift();
  }
}

export function isOpen(): boolean {
  const now = Date.now();
  if (openUntil && now < openUntil) return true;
  if (openUntil && now >= openUntil) {
    // Cooldown elapsed. Close + reset the window for a fresh start.
    openUntil = null;
    events.length = 0;
  }
  return false;
}

export function recordOutcome(ok: boolean): void {
  const now = Date.now();
  prune(now);
  events.push({ ts: now, ok });

  if (events.length < MIN_SAMPLES) return;

  const failures = events.reduce((acc, e) => acc + (e.ok ? 0 : 1), 0);
  const ratio = failures / events.length;
  if (ratio > MAX_FAILURE_RATIO) {
    openUntil = now + OPEN_DURATION_MS;
    console.error(
      `[assistant] circuit breaker opened: ${failures}/${events.length} failures in 5 min`,
    );
  }
}

/** For tests + /_debug. */
export function _breakerSnapshot() {
  return {
    sampleCount: events.length,
    failureCount: events.reduce((a, e) => a + (e.ok ? 0 : 1), 0),
    openUntil,
  };
}
