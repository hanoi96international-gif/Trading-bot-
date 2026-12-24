// Start of guard.ts in a page: the app puts its settings where the word stands, then this runs before the page.
import { type GuardConfig, startGuard } from './guard.ts';

declare const __GUARD_CONFIG__: GuardConfig;

(() => {
  const w = window as unknown as { aeroGuard?: Parameters<typeof startGuard>[1]; __conanGuard?: boolean };
  if (!w.aeroGuard || w.__conanGuard) return;
  Object.defineProperty(w, '__conanGuard', { value: true });
  startGuard(window, w.aeroGuard, __GUARD_CONFIG__);
})();
