// The app's side of the wallet browser (BrowserPane.java): its start page with the sites and the stars, which pages may
// use the wallet, and what it is told when it opens. What the user keeps there is stored encrypted on Android.
import type { ConfirmRequest } from './browser-wallet.ts';
import { guardConfig } from './browser-guard.ts';
import type { AppPlatform, BrowserState } from './device.ts';
import { type Child, h } from './dom.ts';
import { icon } from './icons.ts';
import { inlineLogo } from './logos.ts';
import type { KeyValueStorage } from './platform.ts';
import { switchRow } from './rows.ts';
import { AllowedSites, siteDoubts, siteHost } from './sites.ts';
import type { VaultKeys } from './vault-secret.ts';

export interface BrowserSite {
  label: string;
  url: string;
  sub: string;
  logo?: string;
}

export interface Star {
  url: string;
  title: string;
}

export interface BrowserHooks {
  platform: AppPlatform;
  /** The DEXes and what else always has the wallet. */
  sites(): BrowserSite[];
  /** Hosts of all pages the app knows, also of those that have to ask first: what others are compared with. */
  names(): string[];
  /** True for the pages that always have the wallet. */
  known(origin: string): boolean;
  /** Name of the account the pages see. */
  account(): string;
  /** Changes with that account and with the keys of the app (their addresses, no secrets). */
  wallet(): string;
  keys(): VaultKeys | undefined;
  confirm(request: ConfirmRequest): Promise<boolean>;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean, onClose?: () => void, close?: string): void;
  closeDialog(): void;
  toast(text: string, error?: boolean): void;
  log(level: 'info' | 'warnung', text: string): void;
  opened(): void;
}

const STARS_KEY = 'favoriten';
const KEEP_KEY = 'behalten';
const MAX_STARS = 60;

/** Where the browser's memory lies: on Android sealed with a key of its own, in the web app with everything else. */
export function browserStorage(platform: AppPlatform): KeyValueStorage {
  if (!platform.browserMemory || !platform.saveBrowserMemory) return platform.storage;
  let data: Record<string, string> | undefined;
  const read = (): Record<string, string> => {
    if (data) return data;
    try {
      const kept = JSON.parse(platform.browserMemory!() ?? '{}') as unknown;
      data = kept && typeof kept === 'object' ? (kept as Record<string, string>) : {};
    } catch {
      data = {};
    }
    return data;
  };
  const write = () => {
    if (!platform.saveBrowserMemory!(JSON.stringify(read()))) throw new Error('Der Browser konnte sich das nicht merken (Android-Keystore).');
  };
  return {
    get: (key) => read()[key],
    set: (key, value) => {
      read()[key] = value;
      write();
    },
    remove: (key) => {
      delete read()[key];
      write();
    },
  };
}

export class BrowserView {
  readonly sites: AllowedSites;
  private readonly storage: KeyValueStorage;
  /** The wallet the pages that are open were given ({@link BrowserHooks.wallet}). */
  private given?: string;

  constructor(private readonly hooks: BrowserHooks) {
    this.storage = browserStorage(hooks.platform);
    this.sites = new AllowedSites(this.storage);
  }

  /** Is there a browser of the app on this device (Android)? */
  get exists(): boolean {
    return typeof this.hooks.platform.openWalletBrowser === 'function';
  }

  /** The pages that are open behind the app; undefined when there are none. */
  background(): BrowserState | undefined {
    return this.exists ? this.hooks.platform.walletBrowser?.() : undefined;
  }

  /** Back to the page that was on the screen. */
  resume(): void {
    this.show({});
  }

  /** Closes the pages behind the app: what they kept goes, as the user set it. */
  close(): void {
    this.hooks.platform.closeWalletBrowser?.();
  }

  private show(page: { url?: string; here?: boolean }): void {
    this.hooks.opened();
    // an account chosen or added meanwhile: pages that are open see the old one until they load again
    const wallet = this.hooks.wallet();
    const renew = this.background() !== undefined && this.given !== wallet;
    this.given = wallet;
    this.hooks.platform.openWalletBrowser!(JSON.stringify({ ...page, renew, ...this.state(), guard: guardConfig(this.hooks.keys()) }));
  }

  /**
   * Opens a page: in the app's own browser, in a tab of its own (`here`: in the one that was on the screen); where there
   * is none (iPhone), in the browser of the device.
   */
  open(url: string, here = false): void {
    if (!siteHost(url)) {
      this.hooks.toast('Das ist keine sichere Adresse (https).', true);
      return;
    }
    if (!this.exists) {
      if (this.hooks.known(new URL(url).origin)) this.hooks.platform.openBrowser(url);
      else this.hooks.platform.openUrl(url);
      return;
    }
    this.show({ url, here });
  }

  stars(): Star[] {
    try {
      const list = JSON.parse(this.storage.get(STARS_KEY) ?? '[]') as unknown;
      return Array.isArray(list) ? list.filter((star): star is Star => typeof star?.url === 'string' && siteHost(star.url) !== undefined && typeof star.title === 'string') : [];
    } catch {
      return [];
    }
  }

  /** Something the user did in the browser. */
  async event(kind: string, url: string, detail: string): Promise<void> {
    const host = siteHost(url) ?? '';
    if (kind === 'home') this.home(detail === 'here');
    else if (kind === 'star') this.star(url, detail);
    else if (kind === 'allow') await this.allow(url);
    else if (kind === 'forbid') {
      this.sites.remove(host);
      this.hooks.log('info', `Seite ${host} darf die Wallet nicht mehr benutzen.`);
      this.update();
      this.hooks.platform.toast(`${host} bekommt die Wallet nicht mehr.`);
    } else if (kind === 'blocked') this.hooks.log('warnung', `Wallet-Browser: Betrugsseite ${host} gesperrt.`);
    else if (kind === 'secret') this.hooks.log('warnung', `Wallet-Browser: ${detail === 'key' ? 'Privaten Schlüssel' : 'Seed-Phrase'} auf ${host} abgefangen, die Seite hat nichts bekommen.`);
  }

  /** The start page: the pages that are open, an address, the stars, the DEXes. `here`: from the page on the screen. */
  home(here = false): void {
    const open = this.background();
    const input = h('input', { type: 'text', inputmode: 'url', placeholder: 'z. B. app.uniswap.org', 'aria-label': 'Adresse', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, enterkeyhint: 'go' });
    const message = h('p', { class: 'error small', role: 'alert' });
    const go = (url: string) => {
      this.hooks.closeDialog();
      this.open(url, here);
    };
    const typed = (): boolean => {
      const url = typedAddress(input.value);
      if (!url) {
        message.textContent = 'Bitte eine genaue Adresse eingeben, z. B. app.uniswap.org. Eine Suche gibt es mit Absicht nicht: Gefälschte Seiten stehen dort oft ganz oben.';
        return false;
      }
      go(url);
      return true;
    };
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      typed();
    });
    const row = (site: BrowserSite, kind: string, end?: HTMLElement) =>
      h(
        'div',
        { class: 'browser-row' },
        h(
          'button',
          { type: 'button', class: `nav-row ${kind}`, 'aria-label': `${site.label} öffnen`, onclick: () => go(site.url) },
          h('span', { class: 'nav-icon' }, inlineLogo(site.logo, 'dex', site.label)),
          h('span', { class: 'nav-main' }, h('strong', {}, site.label), h('span', { class: 'small muted' }, site.sub)),
          end ? null : h('span', { class: 'nav-chevron' }, icon('chevron')),
        ),
        end ?? null,
      );
    const stars = this.stars();
    this.hooks.openDialog(
      this.exists ? 'Wallet-Browser' : 'Browser',
      [
        open
          ? h(
              'button',
              {
                type: 'button',
                class: 'nav-row browser-open',
                onclick: () => {
                  this.hooks.closeDialog();
                  this.resume();
                },
              },
              h('span', { class: 'nav-icon' }, icon('globe')),
              h('span', { class: 'nav-main' }, h('strong', {}, `Zurück zu ${open.host}`), h('span', { class: 'small muted' }, openText(open))),
              h('span', { class: 'nav-chevron' }, icon('chevron')),
            )
          : null,
        h('label', { class: 'field' }, h('span', {}, 'Adresse'), input),
        message,
        this.exists
          ? h(
              'p',
              { class: 'small browser-shield' },
              icon('shield'),
              h('span', {}, 'Prüft jede Seite auf bekannten Betrug, sperrt Tracker, hält deine Seed-Phrase zurück und vergisst beim Schließen alles.'),
            )
          : null,
        stars.length
          ? h(
              'div',
              { class: 'browser-stars' },
              h('h3', {}, 'Gemerkt'),
              ...stars.map((star) =>
                row(
                  { label: star.title || siteHost(star.url)!, url: star.url, sub: siteHost(star.url)! },
                  'browser-star',
                  h('button', { type: 'button', class: 'icon-button', 'aria-label': `${star.title || star.url} nicht mehr merken`, onclick: () => (this.star(star.url, ''), this.home()) }, icon('close')),
                ),
              ),
            )
          : null,
        h('div', { class: 'browser-sites' }, stars.length ? h('h3', {}, 'DEXe und mehr') : null, ...this.hooks.sites().map((site) => row(site, 'browser-site'))),
        h(
          'p',
          { class: 'small muted' },
          this.exists
            ? 'Auf diesen Seiten ist die Wallet verbunden. Eine andere Seite öffnet ohne Wallet; du erlaubst sie dort mit einem Tippen. Jede Transaktion siehst du vorher, mit dem, was sie bewegt.'
            : 'Die Seiten öffnen im Browser des Geräts. Dort verbindest du sie mit WalletConnect.',
        ),
      ],
      'Öffnen',
      typed,
    );
  }

  /** Options: what stays, and the pages that were let in. */
  settingsDialog(): void {
    const sites = this.sites.all();
    const wipe = h('input', { type: 'checkbox', checked: this.storage.get(KEEP_KEY) !== '1', 'aria-label': 'Beim Schließen alles löschen' });
    this.hooks.openDialog(
      'Wallet-Browser',
      [
        switchRow('Beim Schließen alles löschen', wipe, 'Cookies, Speicher und Verlauf aller Seiten. Aus: Seiten erkennen dich beim nächsten Mal wieder, du musst dich seltener neu verbinden.'),
        h('h3', {}, 'Seiten mit Wallet'),
        h('p', { class: 'small muted' }, 'Die Seiten der DEXe aus der App dürfen immer fragen. Diese hier hast du selbst erlaubt:'),
        sites.length
          ? h(
              'ul',
              { class: 'accounts-list contacts' },
              ...sites.map((site) =>
                h(
                  'li',
                  { class: 'account-row' },
                  h('span', { class: 'account-main' }, h('strong', { class: 'break' }, site.host)),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'icon-button',
                      'aria-label': `${site.host} entfernen`,
                      onclick: () => {
                        this.sites.remove(site.host);
                        this.hooks.toast(`${site.host} bekommt die Wallet nicht mehr.`);
                        this.settingsDialog();
                      },
                    },
                    icon('trash'),
                  ),
                ),
              ),
            )
          : h('p', { class: 'muted' }, 'Noch keine.'),
        h('p', { class: 'small muted' }, 'Was eine Seite an Token nehmen darf, steht unter „Freigaben“. Der Seitenkern ist der von Android (WebView): Halte „Android System WebView“ im Play Store aktuell.'),
      ],
      'Speichern',
      () => {
        this.storage.set(KEEP_KEY, wipe.checked ? '0' : '1');
        this.hooks.toast('Gespeichert.');
        return true;
      },
    );
  }

  /** The wallet is removed from the app: the browser forgets everything too. */
  clear(): void {
    this.close();
    this.sites.clear();
    this.storage.remove(STARS_KEY);
    this.storage.remove(KEEP_KEY);
  }

  private state(): { hosts: string[]; stars: string[]; account: string; keep: boolean } {
    return { hosts: this.sites.all().map((site) => site.host), stars: this.stars().map((star) => star.url), account: this.hooks.account(), keep: this.storage.get(KEEP_KEY) === '1' };
  }

  private update(): void {
    this.hooks.platform.updateWalletBrowser?.(JSON.stringify(this.state()));
  }

  private star(url: string, title: string): void {
    const stars = this.stars();
    const had = stars.some((star) => star.url === url);
    const next = had ? stars.filter((star) => star.url !== url) : [{ url, title: title.replace(/\s+/g, ' ').trim().slice(0, 60) }, ...stars].slice(0, MAX_STARS);
    this.storage.set(STARS_KEY, JSON.stringify(next));
    this.update();
    this.hooks.platform.toast(had ? 'Nicht mehr gemerkt.' : 'Gemerkt. Du findest die Seite auf der Startseite des Browsers.');
  }

  /** "Wallet erlauben": what that means, and what is odd about the name, in a dialog over the page. */
  private async allow(url: string): Promise<void> {
    const host = siteHost(url);
    if (!host || this.sites.has(url)) return;
    const doubts = siteDoubts(host, this.hooks.names());
    const yes = await this.hooks.confirm({
      title: 'Wallet für diese Seite?',
      lines: [host, `Sie sieht die Adresse von ${this.hooks.account()} und darf dich nach Transaktionen fragen.`, 'Jede bestätigst du einzeln und siehst vorher, was sie bewegt. Erlaube nur Seiten, deren Adresse du selbst kennst.'],
      warning: doubts.join(' ') || undefined,
      action: 'Erlauben',
    });
    if (!yes) return;
    this.sites.allow(url);
    this.hooks.log('info', `Seite ${host} darf die Wallet der App benutzen.`);
    this.update();
  }
}

/** "2 Tabs offen", or that a page waits for the user. */
export function openText(open: BrowserState): string {
  return open.asks ? 'Möchte dich etwas fragen' : open.tabs === 1 ? open.title || 'Die Seite ist noch offen' : `${open.tabs} Tabs offen`;
}

/** The https address of what was typed (the same rules as Hosts.address in the Android app); undefined when it is none. */
export function typedAddress(typed: string): string | undefined {
  const text = typed.trim().replace(/^https?:\/\//i, '');
  if (!text || /\s/.test(text) || /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text) || /^[^/?#]*@/.test(text)) return undefined;
  const url = `https://${text}`;
  return siteHost(url) ? new URL(url).href : undefined;
}
