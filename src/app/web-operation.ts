/**
 * The web app (iPhone, iPad) runs only while it is in front: iOS stops the page as soon as another app opens or the
 * screen locks. A rebalance that started then waits, with its tokens out of the position, until the app is opened
 * again. `OperationWatch` keeps the screen on while an operation of the bot is open, reminds the user when the app
 * leaves the front in the middle of one, and notices afterwards how long the page stood still.
 */

/** A gap of the page's heartbeat at least this long counts as a stop (browsers delay timers of hidden tabs to 1 min). */
export const FROZEN_MS = 90_000;
/** How often the page notes that it runs. */
export const BEAT_MS = 5_000;
/** Tag of the reminder: the next one replaces it, and it goes away when the app is in front again. */
export const REMINDER_TAG = 'conan-operation';

export interface OperationWatchHost {
  now(): number;
  /** The bot runs: without it nothing goes on anyway. */
  botEnabled(): boolean;
  /** The user switched "Bildschirm anlassen" on: the screen stays on in any case. */
  keepAwake(): boolean;
  visible(): boolean;
  /** Screen Wake Lock on or off; may fail (low battery mode, an old iOS): asked again with the next change. */
  setScreenOn(on: boolean): void;
  /** A notification (only if the user allowed them). */
  remind(title: string, text: string, tag: string): void;
  /** Takes the reminder away again. */
  forget(tag: string): void;
  /** The page did not run from `from` to `to`. */
  frozen(from: number, to: number): void;
}

export class OperationWatch {
  private open = false;
  private text = '';
  private lastBeat: number;

  constructor(private readonly host: OperationWatchHost) {
    this.lastBeat = host.now();
  }

  /** The app says whether an operation is open (`text`: what runs, for the reminder). */
  setOperation(open: boolean, text: string): void {
    this.open = open;
    this.text = text;
    if (!open) this.host.forget(REMINDER_TAG);
    this.sync();
  }

  get operationOpen(): boolean {
    return this.open;
  }

  /** Bot switched on or off, "Bildschirm anlassen" changed. */
  sync(): void {
    this.host.setScreenOn(this.screenWanted());
  }

  screenWanted(): boolean {
    return this.host.botEnabled() && this.host.visible() && (this.host.keepAwake() || this.open);
  }

  /** The app left the front: iOS stops it in a moment, so the reminder goes out now. */
  hidden(): void {
    this.beat();
    this.sync();
    if (this.open && this.host.botEnabled()) {
      this.host.remind(
        'Nicht fertig: App öffnen',
        `${this.text || 'Ein Rebalance'} läuft noch. Das iPhone hält Conan Money im Hintergrund an. Öffne die App, damit es weitergeht.`,
        REMINDER_TAG,
      );
    }
  }

  /** The app is in front again. */
  shown(): void {
    this.host.forget(REMINDER_TAG);
    this.beat();
    this.sync();
  }

  /**
   * Called by the heartbeat (every `BEAT_MS`) and when the app comes back: a long gap since the last call means the
   * page was stopped in between. Reported once.
   */
  beat(): void {
    const now = this.host.now();
    const last = this.lastBeat;
    this.lastBeat = now;
    if (now - last >= FROZEN_MS) this.host.frozen(last, now);
  }
}

/**
 * Log entry after a stop of the page during an operation: from … to …, and that it goes on now. `what`: the operation
 * and its step, "Rebalance (Schritt „neue Position anlegen“)".
 */
export function frozenNote(from: number, to: number, what: string): string {
  const clock = (at: number) => new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const minutes = Math.round((to - from) / 60_000);
  const span = minutes >= 1 ? `${minutes} min` : `${Math.round((to - from) / 1000)} s`;
  return (
    `Die App lief von ${clock(from)} bis ${clock(to)} nicht (${span}): Auf dem iPhone hält iOS sie an, sobald eine andere ` +
    `App vorne ist oder der Bildschirm gesperrt wird. In dieser Zeit ging nichts weiter: ${what}. Jetzt geht es weiter; ` +
    'lass die App offen, bis alles fertig ist.'
  );
}
