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
let loggedOut = false;
let apply: ((reload?: boolean) => Promise<void>) | null = null;
const listeners = new Set<() => void>();

/**
 * Whether the site asks for its own login again. The copy on this device opens without one, and then new versions and
 * market data silently stay away.
 */
async function checkLogin(): Promise<void> {
  const r = await fetch('/sw.js', { redirect: 'manual', cache: 'no-store' }).catch(() => null);
  if (!r) return;
  loggedOut = r.type === 'opaqueredirect' || r.status === 401 || r.status === 403;
  listeners.forEach((l) => l());
}

/** Goes to the site's login, past the copy on this device, and comes back to the app. */
export const logIn = () => location.assign('/login');

export function startUpdates(): void {
  let lastCheck = Date.now();
  // After the login the app is at an address of its own.
  if (location.pathname === '/login') history.replaceState(null, '', '/');
  if (import.meta.env.PROD) void checkLogin();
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
        void checkLogin();
      });
    },
  });
}

/** Looks for a new version now. True when there is one, which then waits for a tap on Update. */
export async function lookForUpdate(): Promise<boolean> {
  if (ready) return true;
  if (!registration) throw new Error('This browser doesn\'t keep the app, so reloading the page gets the newest version.');
  await checkLogin();
  if (loggedOut) throw new Error('Your login to this site has run out. Log in again, and the new version comes by itself.');
  try {
    await registration.update();
  } catch {
    throw new Error('Couldn\'t look for a new version. Check your connection.');
  }
  return ready || !!registration.installing || !!registration.waiting;
}

/** Reloads into the new version. */
export function applyUpdate(): void {
  if (apply) void apply(true);
  else location.reload();
}

const listen = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useUpdateReady = (): boolean => useSyncExternalStore(listen, () => ready);
export const useLoggedOut = (): boolean => useSyncExternalStore(listen, () => loggedOut);
