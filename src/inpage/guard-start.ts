// Start of guard.ts in a page: the app puts its settings where the word stands, then this runs before the page.
import { type GuardConfig, startGuard } from './guard.ts';

declare const __GUARD_CONFIG__: GuardConfig;

(() => {
  const w = window as unknown as { aeroGuard?: Parameters<typeof startGuard>[1]; __conanGuard?: boolean };
  if (!w.aeroGuard || w.__conanGuard) return;
  Object.defineProperty(w, '__conanGuard', { value: true });
  const channel = w.aeroGuard;
  // the page has no use for the way to the app: it could listen to what the app answers, or show false warnings
  delete w.aeroGuard;
  startGuard(window, channel, __GUARD_CONFIG__);
})();
