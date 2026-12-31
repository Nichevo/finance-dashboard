/**
 * New versions of the app. The service worker downloads a new version in the
 * background; the app then shows "Update" and only reloads when tapped, so an
 * update never interrupts what's on screen. Updating needs no Google sign-in:
 * the offline copy is kept across versions.
 */
import { useSyncExternalStore } from 'react';
import { registerSW } from 'virtual:pwa-register';

const CHECK_EVERY_MS = 60 * 60 * 1000;

let ready = false;
let registration: ServiceWorkerRegistration | null = null;
let apply: ((reload?: boolean) => Promise<void>) | null = null;
const listeners = new Set<() => void>();

export function startUpdates(): void {
  let lastCheck = Date.now();
  apply = registerSW({
    immediate: true,
    onNeedRefresh() {
      ready = true;
      listeners.forEach((l) => l());
    },
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      registration = reg;
      // Look for a new version when the app comes back to the screen, at most hourly.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || Date.now() - lastCheck < CHECK_EVERY_MS) return;
        lastCheck = Date.now();
        void reg.update().catch(() => undefined);
      });
    },
  });
}

/** Looks for a new version now. True when there is one, which then waits for a tap on Update. */
export async function lookForUpdate(): Promise<boolean> {
  if (ready) return true;
  if (!registration) throw new Error('This browser doesn\'t keep the app, so reloading the page gets the newest version.');
  try {
    await registration.update();
  } catch {
    throw new Error('Couldn\'t look for a new version. Check your connection, and sign in again if the site asks for it.');
  }
  return ready || !!registration.installing || !!registration.waiting;
}

/** Reloads into the new version. */
export function applyUpdate(): void {
  if (apply) void apply(true);
  else location.reload();
}

export function useUpdateReady(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => ready,
  );
}
