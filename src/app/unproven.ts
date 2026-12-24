// What the app can do but has never done with real money yet: tested against the real services as far as that goes
// without money (signatures, quotes, simulations, forks), the last step only played. Until it worked once in this app,
// the page says so where the money goes in, and asks for a small first try.
import { h } from './dom.ts';
import { icon } from './icons.ts';
import type { KeyValueStorage } from './platform.ts';

export type Unproven = 'perps' | 'carry' | 'crossChain' | 'traders' | 'hlp';

const NAMES: Record<Unproven, string> = {
  perps: 'Der Handel mit Perps',
  carry: 'Der Funding-Carry',
  crossChain: 'Der Umzug auf eine andere Chain',
  traders: 'Der Kauf bei einem Händler',
  hlp: 'Die Einzahlung in den HLP-Vault',
};
const FIRST_TRY: Record<Unproven, string> = {
  perps: 'Nimm zuerst ein kleines Budget (ab etwa 50 $) und sieh dir die erste Position auf Hyperliquid an.',
  carry: 'Nimm zuerst das kleinste Budget (50 $) und sieh dir beide Beine auf Hyperliquid an.',
  crossChain: 'Schalte ihn zuerst bei einer kleinen Position ein.',
  traders: 'Kauf zuerst für 10 bis 20 $.',
  hlp: 'Zahl zuerst einen kleinen Betrag ein. Er ist danach vier Tage gesperrt.',
};
const KEY = 'erprobt';

export class Proven {
  private readonly done: Set<string>;

  constructor(private readonly storage: KeyValueStorage) {
    let list: unknown;
    try {
      list = JSON.parse(storage.get(KEY) ?? '[]');
    } catch {
      list = undefined;
    }
    this.done = new Set(Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === 'string') : []);
  }

  has(what: Unproven): boolean {
    return this.done.has(what);
  }

  /** It worked with real money: the note goes for good. */
  mark(what: Unproven): void {
    if (this.done.has(what)) return;
    this.done.add(what);
    this.storage.set(KEY, JSON.stringify([...this.done]));
  }

  /** The words for the page, undefined once it worked. */
  text(what: Unproven): string | undefined {
    return this.done.has(what) ? undefined : `${NAMES[what]} ist in dieser App bisher nur geprüft und simuliert, noch nie mit echtem Geld gelaufen. ${FIRST_TRY[what]}`;
  }

  note(what: Unproven): HTMLElement | null {
    const text = this.text(what);
    return text === undefined ? null : h('p', { class: 'small alert warn first-try' }, icon('info'), h('span', {}, text));
  }
}
