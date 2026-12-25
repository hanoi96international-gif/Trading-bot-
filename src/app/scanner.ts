// Reads a QR code with the camera (address, payment link, WalletConnect). The pictures stay in the page: each one is
// looked at and forgotten, nothing is stored or sent. The device's own reader is used where there is one, else jsQR.
import jsqrModule from 'jsqr';
import { h } from './dom.ts';
import { icon } from './icons.ts';

type Decode = (data: Uint8ClampedArray, width: number, height: number, options?: { inversionAttempts?: 'attemptBoth' }) => { data: string } | null;
// (the package is CommonJS: the function itself, or under "default", by who bundles it)
const jsQR = ((jsqrModule as unknown as { default?: Decode }).default ?? jsqrModule) as unknown as Decode;

interface Detector {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}

/** Pictures looked at per second: enough to be quick, few enough to keep the phone cool. */
const LOOK_MS = 160;
const HINT = 'Halte den QR-Code in den Rahmen: eine Adresse, ein Zahlungslink oder WalletConnect.';
/** Without a picture for this long the user is told. */
const LATE_MS = 10_000;
/** Longest side of the picture jsQR gets. */
const MAX_SIDE = 720;

export function canScan(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';
}

/** Why the camera does not open, in words for the user. */
export function cameraProblem(error: unknown): string {
  const name = (error as { name?: string })?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Die Kamera ist für Conan Money nicht erlaubt. Erlaube sie in den Einstellungen des Geräts unter Apps → Conan Money → Berechtigungen.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Dieses Gerät hat keine Kamera, die sich öffnen lässt.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'Die Kamera ist gerade belegt. Schließe andere Apps, die sie benutzen, und versuch es noch einmal.';
  return 'Die Kamera lässt sich nicht öffnen.';
}

/** Opens the camera over the page. `onText` gets the first code that is read; the camera is off before that. */
export class Scanner {
  private stream?: MediaStream;
  private timer?: ReturnType<typeof setTimeout>;
  private late?: ReturnType<typeof setTimeout>;
  private box?: HTMLElement;
  private readonly hidden = () => {
    if (document.visibilityState === 'hidden') this.close();
  };

  constructor(private readonly root: HTMLElement) {}

  get isOpen(): boolean {
    return this.box !== undefined;
  }

  open(onText: (text: string) => void, onProblem: (text: string) => void): void {
    this.close();
    const video = h('video', { class: 'scanner-video', 'aria-label': 'Bild der Kamera' });
    video.muted = true;
    video.setAttribute('playsinline', '');
    const hint = h('p', { class: 'scanner-hint', role: 'status' }, HINT);
    clearTimeout(this.late);
    const wait = () => {
      this.late = setTimeout(() => {
        // (Android's question for the permission lies over the app: the time begins once it is answered)
        if (!document.hasFocus()) wait();
        else hint.textContent = 'Die Kamera liefert noch kein Bild. Schließe andere Apps, die sie benutzen, oder füge die Adresse von Hand ein.';
      }, LATE_MS);
    };
    wait();
    // (until the camera delivers, Android would show a large "play" sign in its place)
    video.addEventListener(
      'playing',
      () => {
        clearTimeout(this.late);
        hint.textContent = HINT;
        video.classList.add('on');
      },
      { once: true },
    );
    const lamp = h('button', { type: 'button', class: 'secondary scanner-lamp hidden', 'aria-pressed': 'false' }, 'Licht');
    const box = h(
      'div',
      { class: 'scanner', role: 'dialog', 'aria-label': 'QR-Code scannen' },
      video,
      h('div', { class: 'scanner-frame', 'aria-hidden': 'true' }),
      hint,
      h('div', { class: 'scanner-actions' }, lamp, h('button', { type: 'button', class: 'secondary scanner-close', onclick: () => this.close() }, icon('close'), 'Schließen')),
    );
    this.box = box;
    this.root.appendChild(box);
    document.addEventListener('visibilitychange', this.hidden);
    void (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
        // closed while Android asked for the permission
        if (this.box !== box) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        this.stream = stream;
        clearTimeout(this.late);
        wait();
        video.srcObject = stream;
        await video.play();
        this.lampOf(stream, lamp);
        const read = await reader();
        const look = async (): Promise<void> => {
          if (this.box !== box) return;
          const text = video.readyState >= 2 && video.videoWidth > 0 ? await read(video).catch(() => undefined) : undefined;
          if (this.box !== box) return;
          if (text) {
            this.close();
            onText(text);
            return;
          }
          this.timer = setTimeout(() => void look(), LOOK_MS);
        };
        await look();
      } catch (error) {
        if (this.box !== box) return;
        this.close();
        onProblem(cameraProblem(error));
      }
    })();
  }

  close(): void {
    clearTimeout(this.timer);
    clearTimeout(this.late);
    document.removeEventListener('visibilitychange', this.hidden);
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = undefined;
    this.box?.remove();
    this.box = undefined;
  }

  /** The lamp of the phone, where the camera has one that pages may switch. */
  private lampOf(stream: MediaStream, button: HTMLButtonElement): void {
    const track = stream.getVideoTracks()[0];
    const able = (track?.getCapabilities?.() as { torch?: boolean } | undefined)?.torch;
    if (!track || !able) return;
    let on = false;
    button.classList.remove('hidden');
    button.addEventListener('click', () => {
      on = !on;
      button.setAttribute('aria-pressed', String(on));
      void track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).catch(() => undefined);
    });
  }
}

/** The device's reader for QR codes, else jsQR over the pixels. */
async function reader(): Promise<(video: HTMLVideoElement) => Promise<string | undefined>> {
  const Native = (globalThis as { BarcodeDetector?: { new (options: { formats: string[] }): Detector; getSupportedFormats?(): Promise<string[]> } }).BarcodeDetector;
  if (Native) {
    const formats = await Native.getSupportedFormats?.().catch((): string[] => []);
    if (formats?.includes('qr_code')) {
      const detector = new Native({ formats: ['qr_code'] });
      return async (video) => (await detector.detect(video))[0]?.rawValue || undefined;
    }
  }
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    if (!context) return undefined;
    const scale = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return readPixels(context.getImageData(0, 0, canvas.width, canvas.height));
  };
}

export function readPixels(image: { data: Uint8ClampedArray; width: number; height: number }): string | undefined {
  // (codes of dark apps are light on dark: both ways)
  return jsQR(image.data, image.width, image.height, { inversionAttempts: 'attemptBoth' })?.data || undefined;
}
