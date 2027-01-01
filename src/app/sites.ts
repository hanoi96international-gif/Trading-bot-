// Pages the user let use the wallet in the app's browser, besides the DEX pages the app knows. A page gets it only after
// the user said so for exactly this address. Known fraud pages never open at all (FraudList.java, compared on the phone).
import type { KeyValueStorage } from './platform.ts';

const SITES_KEY = 'erlaubteSeiten';
const MAX_SITES = 100;

export interface AllowedSite {
  host: string;
  at: number;
}

export class AllowedSites {
  private list: AllowedSite[];

  constructor(private readonly storage: KeyValueStorage) {
    let list: unknown;
    try {
      list = JSON.parse(storage.get(SITES_KEY) ?? '[]');
    } catch {
      list = [];
    }
    this.list = (Array.isArray(list) ? list : []).filter((entry): entry is AllowedSite => typeof entry?.host === 'string' && hostOk(entry.host) && entry.at > 0);
  }

  all(): AllowedSite[] {
    return [...this.list].sort((a, b) => a.host.localeCompare(b.host));
  }

  /** `origin`: "https://host" as the browser names the page that asks. */
  has(origin: string): boolean {
    const host = siteHost(origin);
    return host !== undefined && this.list.some((entry) => entry.host === host);
  }

  allow(url: string, now = Date.now()): void {
    const host = siteHost(url);
    if (!host || this.has(url)) return;
    this.list = [{ host, at: now }, ...this.list].slice(0, MAX_SITES);
    this.save();
  }

  remove(host: string): void {
    this.list = this.list.filter((entry) => entry.host !== host);
    this.save();
  }

  clear(): void {
    this.list = [];
    this.storage.remove(SITES_KEY);
  }

  private save(): void {
    this.storage.set(SITES_KEY, JSON.stringify(this.list));
  }
}

/** Host of an https page (lower case, letters of other alphabets as "xn--…"); undefined for everything else. */
export function siteHost(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || (parsed.port !== '' && parsed.port !== '443')) return undefined;
    return hostOk(parsed.hostname) ? parsed.hostname.toLowerCase() : undefined;
  } catch {
    return undefined;
  }
}

function hostOk(host: string): boolean {
  return /^(?=.{4,253}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host) && !/^[\d.]+$/.test(host);
}

/**
 * Real pages of a DEX that were in the hands of thieves before: in November 2023 and again on 22.11.2025 the names of the
 * first Aerodrome and Velodrome led to a page that emptied wallets (theblock.co, 265104 and 380037).
 */
const TAKEN_BEFORE = ['aerodrome.finance', 'velodrome.finance'];

/** What makes an address worth a second look, without asking anybody. */
export function siteDoubts(host: string, known: readonly string[]): string[] {
  const doubts: string[] = [];
  const taken = TAKEN_BEFORE.find((name) => host === name || host.endsWith(`.${name}`));
  if (taken) doubts.push(`${taken} war schon zweimal in den Händen von Betrügern (November 2023 und November 2025). Sieh dir jede Transaktion von dort genau an.`);
  if (host.includes('xn--')) doubts.push('Der Name enthält Zeichen aus einem anderen Alphabet. So werden bekannte Seiten nachgemacht.');
  const plain = (name: string) => name.replace(/^(www|app)\./, '');
  const twin = known.map(plain).find((name) => name !== plain(host) && !plain(host).endsWith(`.${name}`) && resembles(plain(host), name));
  if (twin) doubts.push(`Der Name sieht fast aus wie ${twin}, ist aber eine andere Seite.`);
  return doubts;
}

/** Letters that look like others on the screen of a phone ("aerodrorne", "un1swap"). */
const ALIKE: readonly (readonly [RegExp, string])[] = [
  [/rn/g, 'm'],
  [/vv/g, 'w'],
  [/0/g, 'o'],
  [/1/g, 'l'],
];
const look = (host: string) => ALIKE.reduce((name, [letters, as]) => name.replace(letters, as), host.split('.').slice(0, -1).join('.'));

/**
 * One letter changed, added or left out in the name or two of them swapped, the same name under another ending, or the
 * known name inside it. Letters that look the same count as the same.
 */
function resembles(host: string, known: string): boolean {
  const [a, b] = [look(host), look(known)];
  if (b.length < 4) return false;
  if (a === b || a.split(/[.-]/).includes(b)) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let [i, j, edits] = [0, 0, 0];
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else {
      const swapped = a[i] === b[j + 1] && a[i + 1] === b[j];
      i += swapped ? 2 : 1;
      j += swapped ? 2 : 1;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
