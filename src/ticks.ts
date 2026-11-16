/** Ticked reminders on the Status screen, kept in this browser only. */
const KEY = 'dashboard.ticks.v1';

export function loadTicks(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, boolean>;
  } catch {
    return {};
  }
}

export function saveTicks(t: Record<string, boolean>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(t));
  } catch {
    /* ticks last for this visit only */
  }
}
