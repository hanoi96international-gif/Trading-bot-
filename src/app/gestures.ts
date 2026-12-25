// Movements people know from apps: a sheet goes away when it is pulled down, a page reads again when it is pulled down
// at its top. Both only follow the finger; what happens is the same as with the buttons.

/** Pulled this far (px), or this fast (px per ms) and a little, and the sheet closes. */
const CLOSE_PX = 120;
const CLOSE_SPEED = 0.6;
/** Pulled this far and let go: read again. */
const REFRESH_PX = 72;
const MAX_PULL = 120;
/** Before that a movement can still be a tap or go sideways. */
const DECIDE_PX = 8;

/** Fields and rows that move by themselves keep their own movement. */
const OWN_MOVEMENT = 'input, select, textarea, .segmented, .tag-chips, .scanner, [class*="scroll"], input[type="range"], .apy-chart, .token-chart';

/**
 * Follows a touch to its end at the element it began on. The browser goes on telling that element alone: once a new
 * drawing has taken it out of the page, nothing of the touch reaches the page any more. Returns how to stop.
 */
export function followTouch(target: EventTarget, tell: (event: TouchEvent) => void, passive = true): () => void {
  const types = ['touchmove', 'touchend', 'touchcancel'];
  const stop = () => {
    for (const type of types) target.removeEventListener(type, on);
  };
  const on = (event: Event) => {
    if (event.type !== 'touchmove' && !(event as TouchEvent).touches?.length) stop();
    tell(event as TouchEvent);
  };
  for (const type of types) target.addEventListener(type, on, { passive });
  return stop;
}

/** Lets the sheet follow the finger downwards; `close` is what its close button does. */
export function sheetGesture(sheet: HTMLElement, close: () => void): void {
  let start: { x: number; y: number; at: number } | undefined;
  let pulling = false;
  let dy = 0;
  let stop: (() => void) | undefined;
  const settle = () => {
    sheet.style.transition = 'transform 0.2s ease-out';
    sheet.style.transform = '';
    setTimeout(() => {
      sheet.style.transition = '';
    }, 220);
  };
  sheet.addEventListener(
    'touchstart',
    (event) => {
      const touch = event.touches[0];
      // (a second finger: the sheet goes back up)
      cancel();
      dy = 0;
      if (!touch || event.touches.length > 1 || sheet.scrollTop > 0) return;
      if ((event.target as Element).closest?.(OWN_MOVEMENT)) return;
      start = { x: touch.clientX, y: touch.clientY, at: Date.now() };
      stop?.();
      // (a form draws its price anew meanwhile: the sheet must not stay half pulled down)
      stop = event.target ? followTouch(event.target, (told) => (told.type === 'touchmove' ? move(told) : told.type === 'touchend' ? end() : cancel()), false) : undefined;
    },
    { passive: true },
  );
  const move = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (!start || !touch) return;
    dy = touch.clientY - start.y;
    if (!pulling) {
      if (Math.abs(touch.clientX - start.x) > DECIDE_PX || dy < -DECIDE_PX || sheet.scrollTop > 0) {
        start = undefined;
        return;
      }
      if (dy < DECIDE_PX) return;
      pulling = true;
    }
    if (event.cancelable) event.preventDefault();
    sheet.style.transform = `translateY(${Math.max(0, dy)}px)`;
  };
  const end = () => {
    if (!start || !pulling) return;
    const speed = dy / Math.max(1, Date.now() - start.at);
    start = undefined;
    pulling = false;
    if (dy > CLOSE_PX || (dy > 40 && speed > CLOSE_SPEED)) {
      sheet.style.transition = 'transform 0.16s ease-in';
      sheet.style.transform = 'translateY(100%)';
      setTimeout(close, 150);
    } else settle();
  };
  const cancel = () => {
    if (pulling) settle();
    start = undefined;
    pulling = false;
  };
  // the browser must know before the first touch that a movement here may be held back, or it scrolls meanwhile
  sheet.addEventListener('touchmove', move, { passive: false });
}

/** Pulling the page down at its top: `mark` shows how far, `refresh` reads again. */
export function pullToRefresh(page: HTMLElement, options: { atTop(): boolean; allowed(): boolean; mark: HTMLElement; refresh(): void; ready?(): void }): void {
  const { mark } = options;
  let start: { x: number; y: number } | undefined;
  let pulling = false;
  let pull = 0;
  const show = (px: number, animated: boolean) => {
    mark.style.transition = animated ? 'transform 0.2s ease-out, opacity 0.2s' : '';
    mark.style.transform = `translate(-50%, ${px}px) rotate(${px * 3}deg)`;
    mark.style.opacity = String(Math.min(1, px / REFRESH_PX));
    mark.classList.toggle('ready', px >= REFRESH_PX);
  };
  let stop: (() => void) | undefined;
  page.addEventListener(
    'touchstart',
    (event) => {
      const touch = event.touches[0];
      // (a second finger ends the pull)
      end();
      pulling = false;
      start = touch && event.touches.length === 1 && options.atTop() && options.allowed() && !(event.target as Element).closest?.(OWN_MOVEMENT) ? { x: touch.clientX, y: touch.clientY } : undefined;
      stop?.();
      stop = start && event.target ? followTouch(event.target, (told) => (told.type === 'touchmove' ? move(told) : end())) : undefined;
    },
    { passive: true },
  );
  const move = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (!start || !touch) return;
    const dy = touch.clientY - start.y;
    if (!pulling) {
      if (Math.abs(touch.clientX - start.x) > DECIDE_PX || dy < -DECIDE_PX || !options.atTop()) {
        start = undefined;
        return;
      }
      if (dy < DECIDE_PX) return;
      pulling = true;
    }
    // (half as far as the finger: it feels held back)
    const before = pull;
    pull = Math.min(MAX_PULL, dy / 2);
    if (before < REFRESH_PX && pull >= REFRESH_PX) options.ready?.();
    show(pull, false);
  };
  const end = () => {
    if (!pulling) return;
    pulling = false;
    start = undefined;
    const go = pull >= REFRESH_PX;
    pull = 0;
    if (go) {
      show(REFRESH_PX, true);
      mark.classList.add('spinning');
      options.refresh();
      setTimeout(() => {
        mark.classList.remove('spinning');
        show(0, true);
      }, 900);
    } else show(0, true);
  };
}
