/**
 * Short delays that must stay on time during a call.
 *
 * In a browser the app's tab is usually in the background while the user looks at their call, and browsers
 * slow background timers to once a second or less. Audio keeps arriving every 100 ms regardless, so the
 * browser app calls pump() on each audio chunk and due timers fire from there. An ordinary timer is set as
 * well, so the desktop app (which never pumps) behaves exactly as before.
 */
export interface Timer {
  at: number;
  fn: () => void;
  handle: ReturnType<typeof setTimeout>;
}

const pending = new Set<Timer>();

function fire(t: Timer): void {
  if (!pending.delete(t)) return; // already fired or cancelled
  clearTimeout(t.handle);
  t.fn();
}

export function after(ms: number, fn: () => void): Timer {
  const t: Timer = { at: Date.now() + ms, fn, handle: setTimeout(() => fire(t), ms) };
  pending.add(t);
  return t;
}

export function cancel(t: Timer | undefined): void {
  if (!t) return;
  pending.delete(t);
  clearTimeout(t.handle);
}

/** Fire every timer that is due now. */
export function pump(now = Date.now()): void {
  for (const t of [...pending]) if (t.at <= now) fire(t);
}
