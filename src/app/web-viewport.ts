// Keeps the tab bar of the web app at the bottom of what the iPhone shows.
//
// Seen on an iPhone (web app on the home screen, iOS 26): after typing in a field the tab bar stood in the middle of
// the screen, cut off at the left ("ersicht" instead of "Übersicht"), with the page going on below it. Two things
// of iOS meet there:
// - A field with text smaller than 16 px makes iOS zoom in when it gets the focus (15 px in this app), and a web app
//   on the home screen often stays zoomed after the keyboard is gone. Fixed elements belong to the layout viewport,
//   so the bar is then cut off and off its place. The viewport of web/pwa/index.html (maximum-scale=1) and the
//   16 px of the fields on iOS (web/style.css) stop the zoom.
// - After the keyboard closes, iOS sometimes keeps the fixed elements where the keyboard ended (the layout viewport
//   stays short). This file measures where the bar is and where the visible area ends (visualViewport) and moves the
//   bar down by the difference (CSS variables --bar-shift-x/-y, used by .tabbar); only down, the one way it went
//   wrong. While the keyboard is open the bar is hidden (class `typing` on body): it would stand in the middle of the
//   page, and showing it again places it anew.
// - Seen again with 1.35.0: after the keyboard iOS kept the fixed elements (bar, strip behind the clock) where the
//   document stood and moved them with it when scrolling; what JavaScript measures was fine. Since 1.36.1 the document
//   of the web app does not scroll at all (the page scrolls inside #app, web/style.css), so the fixed elements have
//   nothing to follow. iOS may still scroll the document to show a field above the keyboard: once no field has the
//   focus, this file puts it back to the top.
// Only in the web app (web-main.ts); Android resizes its WebView for the keyboard and needs none of this.

/** Where the visible area is, in CSS pixels of the layout viewport (window.visualViewport). */
export interface VisibleArea {
  offsetTop: number;
  offsetLeft: number;
  height: number;
  width: number;
  scale: number;
}

/** Where the bar is now (getBoundingClientRect, with the shift applied) and the shift applied. */
export interface BarPlace {
  bottom: number;
  left: number;
  height: number;
  shiftX: number;
  shiftY: number;
}

/** Below this the bar stays where it is (rounding, a pixel of the border). */
export const SHIFT_MIN_PX = 2;

/** The keyboard is open when the visible area is this much shorter than the layout viewport. */
export const KEYBOARD_MIN_PX = 120;

/**
 * The shift that puts the bar's bottom on the bottom of the visible area and its left edge on the visible left edge.
 * Down only: a bar that ends below the visible area stays (that is the open keyboard, the bar is hidden then). No
 * shift while zoomed in (the user pinched: fixed elements then behave as iOS makes them, like in Safari), for a
 * hidden bar, or for a difference below SHIFT_MIN_PX.
 */
export function barShift(area: VisibleArea, bar: BarPlace): { x: number; y: number } {
  if (!(bar.height > 0) || Math.abs(area.scale - 1) > 0.01) return { x: 0, y: 0 };
  const naturalBottom = bar.bottom - bar.shiftY;
  const naturalLeft = bar.left - bar.shiftX;
  let y = area.offsetTop + area.height - naturalBottom;
  let x = area.offsetLeft - naturalLeft;
  if (y < SHIFT_MIN_PX) y = 0;
  if (Math.abs(x) < SHIFT_MIN_PX) x = 0;
  return { x: Math.round(x), y: Math.round(y) };
}

/** The keyboard is open: a field that opens it has the focus and the visible area is much shorter than the page's. */
export function keyboardOpen(focused: boolean, layoutHeight: number, area: VisibleArea): boolean {
  return focused && layoutHeight - area.height * area.scale >= KEYBOARD_MIN_PX;
}

/** A field the keyboard opens for (the bar hides while it has the focus). */
export function opensKeyboard(element: Element | null): boolean {
  if (!element) return false;
  const tag = element.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const type = ((element as HTMLInputElement).type || 'text').toLowerCase();
    return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'color', 'file', 'image', 'hidden'].includes(type);
  }
  return (element as HTMLElement).isContentEditable === true;
}

/**
 * Starts watching: on every change of the visible area, scrolling, focus and the body's classes (a dialog closes),
 * the bar is measured and moved if needed. Returns a function that stops it.
 */
export function watchViewport(win: Window = window, doc: Document = document): () => void {
  const root = doc.documentElement;
  let shift = { x: 0, y: 0 };
  let frame = 0;
  const timers: ReturnType<typeof setTimeout>[] = [];

  const apply = (next: { x: number; y: number }): void => {
    if (next.x === shift.x && next.y === shift.y) return;
    shift = next;
    root.style.setProperty('--bar-shift-x', `${next.x}px`);
    root.style.setProperty('--bar-shift-y', `${next.y}px`);
  };

  const check = (): void => {
    frame = 0;
    const vv = win.visualViewport;
    if (!vv) return;
    const area = { offsetTop: vv.offsetTop, offsetLeft: vv.offsetLeft, height: vv.height, width: vv.width, scale: vv.scale };
    const field = opensKeyboard(doc.activeElement);
    const typing = keyboardOpen(field, root.clientHeight, area);
    doc.body?.classList.toggle('typing', typing);
    // the document of the web app stays at the top (iOS scrolls it to show a field: left alone while one has the focus)
    if (!field && (win.scrollY !== 0 || win.scrollX !== 0)) win.scrollTo(0, 0);
    const bar = doc.querySelector('.tabbar');
    if (!bar || typing) return;
    const rect = bar.getBoundingClientRect();
    apply(barShift(area, { bottom: rect.bottom, left: rect.left, height: rect.height, shiftX: shift.x, shiftY: shift.y }));
  };

  const soon = (): void => {
    if (!frame) frame = win.requestAnimationFrame(check);
  };

  // iOS moves the keyboard away in an animation: look again when it should be gone
  const afterKeyboard = (): void => {
    soon();
    for (const ms of [120, 400, 900]) timers.push(setTimeout(soon, ms));
    while (timers.length > 12) clearTimeout(timers.shift());
  };

  const vv = win.visualViewport;
  vv?.addEventListener('resize', soon);
  vv?.addEventListener('scroll', soon);
  win.addEventListener('scroll', soon, { passive: true });
  win.addEventListener('resize', soon);
  win.addEventListener('orientationchange', afterKeyboard);
  win.addEventListener('pageshow', afterKeyboard);
  doc.addEventListener('visibilitychange', afterKeyboard);
  doc.addEventListener('focusin', soon);
  doc.addEventListener('focusout', afterKeyboard);
  // a dialog closes (body.modal) or the page is drawn anew: the bar may be back
  const observer = new MutationObserver(soon);
  if (doc.body) observer.observe(doc.body, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
  soon();

  return () => {
    vv?.removeEventListener('resize', soon);
    vv?.removeEventListener('scroll', soon);
    win.removeEventListener('scroll', soon);
    win.removeEventListener('resize', soon);
    win.removeEventListener('orientationchange', afterKeyboard);
    win.removeEventListener('pageshow', afterKeyboard);
    doc.removeEventListener('visibilitychange', afterKeyboard);
    doc.removeEventListener('focusin', soon);
    doc.removeEventListener('focusout', afterKeyboard);
    observer.disconnect();
    for (const timer of timers) clearTimeout(timer);
    if (frame) win.cancelAnimationFrame(frame);
  };
}
