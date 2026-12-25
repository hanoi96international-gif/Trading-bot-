// The accounts of the wallet on the page: the switch in the header, the list, the page of a further account (its
// balances, sending, swapping), adding, naming, showing and removing accounts, and the seed phrase of a wallet that was
// made in the app. Everything secret is shown only after fingerprint or PIN and with screenshots switched off.
import { type Accounts, type Account, type WalletSigner, newPhrase, quizPlaces } from './accounts.ts';
import { type Child, append, clear, h, money, shortAddress, time } from './dom.ts';
import { chainLabel } from '../chains.ts';
import { icon } from './icons.ts';
import { tokenAvatar } from './logos.ts';
import type { KeyValueStorage } from './platform.ts';
import type { Trader } from './trader.ts';
import { WalletHistory } from './wallet-history.ts';
import { type WalletBalances, type WalletHome, type WalletToken, formatAmount, shownTotal, withoutText } from './wallet-home.ts';

/** What "Senden" and "Tauschen" act with: the bot's account or the further one that is chosen. */
export interface Purse {
  account: Account;
  wallet: WalletHome;
  trader: Trader;
  history: WalletHistory;
  balances?: WalletBalances;
  /** Reads its balances again. */
  reload(): void;
}

interface SidePurse extends Purse {
  loading: boolean;
  /** Asked for while a reading was on its way: that one may still show what was there before (a transfer). */
  again?: boolean;
  failedAt: number;
}

export interface AccountsHooks {
  accounts: Accounts;
  storage: KeyValueStorage;
  /** A wallet of its own for a further account. */
  make(signer: () => WalletSigner | undefined): { wallet: WalletHome; trader: Trader };
  /** One of them sent something. */
  sent(): void;
  /** Chains that are read for further accounts. */
  chains(): string[];
  /** Tokens of the bot's account by chain, also such that are on no list: looked for on the further ones too. */
  knownTokens(): Map<string, string[]>;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean, onClose?: () => void, close?: string): void;
  closeDialog(): void;
  toast(text: string, error?: boolean): void;
  /** Fingerprint, face or PIN, always if the device has one. */
  confirmOwner(title: string): Promise<boolean>;
  setSecure(secure: boolean): void;
  copyText(text: string): void;
  /** The clipboard for secrets (Android hides and empties it after a minute), with what happens to it said to the user. */
  copySecret(text: string): void;
  secretField(rows: number, placeholder: string, label: string): HTMLTextAreaElement;
  receive(address: string, account: Account): void;
  openToken(purse: Purse, token: WalletToken): void;
  isHidden(token: WalletToken): boolean;
  /** "Token hinzufügen" and the hidden ones. */
  tokenLinks(purse: Purse): HTMLElement;
  send(purse: Purse): void;
  /** Opens the swap form for the chosen account. */
  swap(): void;
  browser(): void;
  /** Another account was chosen: the page is drawn from the top. */
  switched(): void;
  changed(): void;
  hidden(): boolean;
  errorText(error: unknown): string;
}

const READ_AGAIN_MS = 120_000;
const RETRY_MS = 15_000;

export class AccountsView {
  private readonly purses = new Map<string, SidePurse>();

  constructor(private readonly hooks: AccountsHooks) {}

  /** The purses of all further accounts. */
  all(): Purse[] {
    return this.hooks.accounts
      .list()
      .filter((account) => !account.bot)
      .map((account) => this.purseOf(account));
  }

  /** The purse of the further account that is chosen; undefined while the bot's account is. */
  acting(): Purse | undefined {
    const active = this.hooks.accounts.active();
    return active && !active.bot ? this.purseOf(active) : undefined;
  }

  /** Part of the page's signature: what the chosen account shows. */
  signature(): unknown {
    const purse = this.acting() as SidePurse | undefined;
    const all = this.hooks.accounts.list();
    return [all.map((account) => [account.address, account.name]), purse && [purse.account.address, purse.loading, purse.balances?.updatedAt, purse.history.list().length, purse.history.list()[0]?.status]];
  }

  /** The account in the header: its name and address, a tap shows all. */
  pill(): HTMLElement | null {
    const active = this.hooks.accounts.active();
    if (!active) return null;
    return h(
      'button',
      { class: 'address-pill account-pill', type: 'button', title: 'Konten', 'aria-label': `Konto ${active.name}, wechseln`, onclick: () => this.listDialog() },
      h('span', { class: 'account-dot', 'data-initial': active.name.slice(0, 1).toUpperCase() }),
      h('span', { class: 'account-pill-text' }, h('span', { class: 'account-pill-name' }, active.name), h('span', { class: 'account-pill-address' }, shortAddress(active.address))),
      icon('down'),
    );
  }

  /** The wallet card of a further account. */
  card(purse: Purse): HTMLElement {
    const side = purse as SidePurse;
    setTimeout(() => this.load(side), 0);
    const { balances } = side;
    const failed = !balances && side.failedAt > 0;
    const unread = failed ? '–' : '…';
    const total = balances && shownTotal(balances, (token) => this.hooks.isHidden(token));
    const quick = (name: 'down' | 'up' | 'swap' | 'globe', label: string, onclick: () => void) =>
      h('button', { type: 'button', class: `quick quick-${name}`, onclick }, h('span', { class: 'quick-icon' }, icon(name)), h('span', { class: 'quick-label' }, label));
    return h(
      'section',
      { class: 'card wallet-card side-account' },
      h(
        'div',
        { class: 'wallet-head' },
        h('span', { class: 'label' }, `Guthaben von ${side.account.name}`),
        h('span', { class: 'small muted' }, side.loading ? 'liest …' : balances ? `Stand ${time(balances.updatedAt)}` : failed ? 'nicht lesbar, neuer Versuch läuft' : ''),
      ),
      h('div', { class: 'wallet-total' }, total ? (total.usd !== undefined ? money(total.usd) : '–') : unread),
      total?.without.length ? h('p', { class: 'small muted wallet-without' }, withoutText(total.without)) : null,
      h(
        'div',
        { class: 'quick-actions' },
        quick('down', 'Empfangen', () => this.hooks.receive(side.account.address, side.account)),
        quick('up', 'Senden', () => this.hooks.send(side)),
        quick('swap', 'Tauschen', () => this.hooks.swap()),
        quick('globe', 'Browser', () => this.hooks.browser()),
      ),
      balances && !balances.tokens.some((token) => token.amount > 0n) && !side.loading
        ? h('p', { class: 'small muted' }, 'Noch kein Guthaben auf den gelesenen Chains.')
        : h(
            'ul',
            { class: 'wallet-tokens' },
            ...(balances?.tokens ?? []).filter((token) => !this.hooks.isHidden(token)).map((token) =>
              h(
                'li',
                { class: 'wallet-token opens', role: 'button', 'aria-label': `${token.symbol} auf ${chainLabel(token.chainId)}`, onclick: () => this.hooks.openToken(side, token) },
                tokenAvatar(token.symbol, token.chainId, token.address),
                h('span', { class: 'wallet-symbol' }, h('strong', {}, token.symbol), h('span', { class: 'small muted' }, chainLabel(token.chainId))),
                h(
                  'span',
                  { class: 'wallet-values' },
                  h('span', { class: 'wallet-usd' }, token.usd === undefined ? '–' : money(token.usd)),
                  h('span', { class: 'wallet-amount small muted' }, formatAmount(token.amount, token.decimals)),
                ),
              ),
            ),
          ),
      this.hooks.tokenLinks(side),
      balances?.failed.length ? h('p', { class: 'small warning' }, `Nicht erreichbar: ${balances.failed.join(', ')}`) : null,
      h('p', { class: 'small muted' }, 'Ein reines Wallet-Konto auf den EVM-Chains: Kein Bot fasst es an. Positionen, Bots, Solana und HyperCore gehören zum Bot-Konto.'),
    );
  }

  /** All accounts, to choose from, and the ways to more. */
  listDialog(): void {
    const { accounts } = this.hooks;
    const active = accounts.active()?.address;
    this.hooks.openDialog(
      'Konten',
      [
        h(
          'ul',
          { class: 'accounts-list' },
          ...accounts.list().map((account) => {
            const known = account.bot ? undefined : this.purses.get(account.address)?.balances;
            const worth = known && shownTotal(known).usd;
            return h(
              'li',
              { class: `account-row${account.address === active ? ' active' : ''}` },
              h(
                'button',
                {
                  type: 'button',
                  class: 'account-choose',
                  'aria-label': `${account.name} wählen`,
                  'aria-pressed': String(account.address === active),
                  onclick: () => {
                    accounts.choose(account.address);
                    this.hooks.closeDialog();
                    this.hooks.switched();
                  },
                },
                h('span', { class: 'account-dot', 'data-initial': account.name.slice(0, 1).toUpperCase() }),
                h(
                  'span',
                  { class: 'account-main' },
                  h('strong', {}, account.name),
                  h('span', { class: 'small muted' }, [shortAddress(account.address), account.bot ? 'mit Bots und Positionen' : worth !== undefined ? money(worth) : undefined].filter(Boolean).join(' · ')),
                ),
                account.address === active ? icon('check') : null,
              ),
              h('button', { type: 'button', class: 'icon-button', 'aria-label': `${account.name} bearbeiten`, onclick: () => this.accountDialog(account) }, icon('edit')),
            );
          }),
        ),
      ],
      'Konto hinzufügen',
      () => {
        this.addDialog();
        return false;
      },
      undefined,
      'Schließen',
    );
  }

  private addDialog(): void {
    const { accounts } = this.hooks;
    const message = h('p', { class: 'error', role: 'alert' });
    const fromPhrase = accounts.hasPhrase();
    const key = this.hooks.secretField(3, 'Privater Schlüssel (64 Zeichen, mit oder ohne 0x)', 'Privater Schlüssel des Kontos');
    const done = (account: Account) => {
      key.value = '';
      accounts.choose(account.address);
      this.hooks.closeDialog();
      this.hooks.switched();
      this.hooks.toast(`${account.name} ist angelegt.`);
    };
    this.hooks.setSecure(true);
    this.hooks.openDialog(
      'Konto hinzufügen',
      [
        fromPhrase
          ? h(
              'div',
              { class: 'account-new' },
              h('p', { class: 'small' }, 'Ein neues Konto aus deiner Seed-Phrase. Deine zwölf Wörter sichern es mit.'),
              h(
                'button',
                {
                  type: 'button',
                  class: 'primary wide new-account',
                  onclick: () => {
                    try {
                      done(accounts.addFromPhrase());
                    } catch (error) {
                      message.textContent = this.hooks.errorText(error);
                    }
                  },
                },
                'Neues Konto anlegen',
              ),
              h('p', { class: 'small muted account-or' }, 'oder ein vorhandenes Konto mit seinem Schlüssel:'),
            )
          : h('p', { class: 'small muted' }, 'Zu dieser Wallet kennt die App keine Seed-Phrase. Füge ein Konto mit seinem privaten Schlüssel hinzu, zum Beispiel ein weiteres aus MetaMask („Kontodetails“ → „Private Key“).'),
        key,
        message,
      ],
      'Mit Schlüssel hinzufügen',
      () => {
        try {
          done(accounts.addFromKey(key.value));
        } catch (error) {
          message.textContent = this.hooks.errorText(error);
        }
        return false;
      },
      () => {
        key.value = '';
        this.hooks.setSecure(false);
      },
    );
  }

  /** Name, address, keys and removal of one account. */
  private accountDialog(account: Account): void {
    const { accounts } = this.hooks;
    const name = h('input', { type: 'text', value: account.name, 'aria-label': 'Name des Kontos', autocomplete: 'off' });
    this.hooks.openDialog(
      account.name,
      [
        h('label', { class: 'field' }, h('span', {}, 'Name'), name),
        h('p', { class: 'small mono break account-address' }, account.address),
        account.index !== undefined ? h('p', { class: 'small muted' }, `Konto ${account.index + 1} deiner Seed-Phrase.`) : h('p', { class: 'small muted' }, 'Mit seinem Schlüssel hinzugefügt: Sichere ihn selbst, keine Phrase der App kennt ihn.'),
        h(
          'div',
          { class: 'row' },
          h('button', { type: 'button', class: 'secondary', onclick: () => void this.showKey(account) }, 'Schlüssel anzeigen'),
          account.bot && accounts.hasPhrase() ? h('button', { type: 'button', class: 'secondary', onclick: () => void this.showPhrase() }, 'Seed-Phrase anzeigen') : null,
          account.bot ? null : h('button', { type: 'button', class: 'secondary danger', onclick: () => this.removeDialog(account) }, 'Aus der App entfernen'),
        ),
        account.bot ? h('p', { class: 'small muted' }, 'Dieses Konto benutzen deine Bots. Entfernen lässt es sich nur mit der ganzen Wallet (Optionen → Wallet).') : null,
      ],
      'Speichern',
      () => {
        accounts.rename(account.address, name.value === account.name ? account.name : name.value);
        this.hooks.changed();
        return true;
      },
    );
  }

  /** What to say of the money on an account before it is removed: also without a price, and when nobody could look. */
  private moneyOn(account: Account): string {
    const balances = this.purses.get(account.address)?.balances;
    if (!balances) return 'Ob Geld darauf liegt, hat die App noch nicht gelesen. Wähle das Konto erst einmal aus und sieh nach.';
    const held = balances.tokens.filter((token) => token.amount > 0n);
    const { usd, without } = shownTotal(balances);
    const unread = balances.failed.length ? ` Nicht gelesen: ${balances.failed.join(', ')}.` : '';
    if (!held.length) return unread && `Auf den gelesenen Chains liegt nichts.${unread}`;
    const coins = without.length ? `${usd !== undefined ? 'dazu ' : ''}${without.slice(0, 3).join(', ')} ohne Kurs` : '';
    return `Darauf liegen ${[usd !== undefined ? money(usd) : '', coins].filter(Boolean).join(', ')}.${unread}`;
  }

  private removeDialog(account: Account): void {
    const warning = this.moneyOn(account);
    this.hooks.openDialog(
      `${account.name} entfernen?`,
      [
        warning ? h('p', { class: 'alert bad' }, warning) : null,
        h(
          'p',
          {},
          account.index !== undefined
            ? 'Das Konto verschwindet aus der App, sein Geld bleibt auf der Chain. Mit deiner Seed-Phrase kommst du wieder daran.'
            : 'Das Konto verschwindet aus der App, sein Geld bleibt auf der Chain. Ohne seinen privaten Schlüssel kommt niemand mehr daran: Hast du ihn gesichert?',
        ),
      ],
      'Entfernen',
      () => {
        void (async () => {
          if (!(await this.hooks.confirmOwner('Konto entfernen'))) return this.hooks.toast('Nicht bestätigt: nichts entfernt.', true);
          try {
            this.hooks.accounts.remove(account.address);
            this.purses.get(account.address)?.history.clear();
            this.purses.delete(account.address);
            this.hooks.toast(`${account.name} ist entfernt.`);
            this.hooks.switched();
          } catch (error) {
            this.hooks.toast(this.hooks.errorText(error), true);
          }
        })();
        return true;
      },
    );
  }

  private async showKey(account: Account): Promise<void> {
    if (!(await this.hooks.confirmOwner('Schlüssel anzeigen'))) return this.hooks.toast('Nicht bestätigt.', true);
    const { evm } = this.hooks.accounts.secretsOf(account.address);
    this.secretDialog(`Schlüssel von ${account.name}`, h('p', { class: 'mono break secret-text' }, evm), 'Wer diesen Schlüssel hat, hat das Geld auf diesem Konto. Niemand von einer Wallet, Börse oder App fragt je danach.', evm);
  }

  private async showPhrase(): Promise<void> {
    if (!(await this.hooks.confirmOwner('Seed-Phrase anzeigen'))) return this.hooks.toast('Nicht bestätigt.', true);
    const phrase = this.hooks.accounts.phrase();
    if (!phrase) return;
    this.secretDialog('Deine Seed-Phrase', phraseGrid(phrase), 'Wer diese Wörter hat, hat alle Konten daraus. Schreib sie auf Papier, mach kein Foto und gib sie nirgends ein außer in einer Wallet, die du selbst einrichtest.', phrase);
  }

  private secretDialog(title: string, content: HTMLElement, warning: string, text: string): void {
    this.hooks.setSecure(true);
    this.hooks.openDialog(
      title,
      [h('p', { class: 'alert bad small' }, warning), content],
      'Kopieren',
      () => {
        this.hooks.copySecret(text);
        return false;
      },
      () => {
        clear(content);
        this.hooks.setSecure(false);
      },
      'Fertig',
    );
  }

  /**
   * A new wallet: twelve words, to be written down and shown to be written down (three of them are asked). Only then
   * `done` gets the phrase; before that nothing is kept.
   */
  newWallet(done: (phrase: string) => void, phrase = newPhrase()): void {
    const content = phraseGrid(phrase);
    let asked = false;
    this.hooks.openDialog(
      'Deine neue Wallet',
      [
        h('p', {}, 'Diese zwölf Wörter sind deine Wallet. Schreib sie der Reihe nach auf Papier.'),
        content,
        h('p', { class: 'alert warn small' }, 'Ohne die Wörter ist dein Geld weg, wenn das Handy weg ist. Wer sie kennt, kann alles nehmen. Kein Foto, kein Chat, keine Cloud.'),
      ],
      'Ich habe sie aufgeschrieben',
      () => {
        asked = true;
        this.quiz(phrase, done);
        return false;
      },
      () => {
        if (!asked) clear(content);
      },
    );
  }

  private quiz(phrase: string, done: (phrase: string) => void): void {
    const words = phrase.split(' ');
    const places = quizPlaces(words.length);
    const picked = new Map<number, string>();
    let finished = false;
    const message = h('p', { class: 'error', role: 'alert' });
    const rows = places.map((place) => {
      const others = quizPlaces(words.length, words.length)
        .filter((other) => words[other] !== words[place])
        .sort(() => Math.random() - 0.5)
        .slice(0, 3)
        .map((other) => words[other]!);
      const options = [words[place]!, ...others].sort(() => Math.random() - 0.5);
      const buttons = options.map((word) =>
        h(
          'button',
          {
            type: 'button',
            class: 'chip',
            'aria-pressed': 'false',
            onclick: () => {
              picked.set(place, word);
              for (const button of buttons) button.setAttribute('aria-pressed', String(button.textContent === word));
              message.textContent = '';
            },
          },
          word,
        ),
      );
      return h('div', { class: 'phrase-question', 'data-id': String(place + 1) }, h('p', { class: 'small' }, `Welches ist Wort Nr. ${place + 1}?`), h('div', { class: 'chips' }, ...buttons));
    });
    this.hooks.openDialog(
      'Kurz prüfen',
      [...rows, message],
      'Prüfen',
      () => {
        if (places.some((place) => !picked.has(place))) {
          message.textContent = 'Wähle für jede Frage ein Wort.';
          return false;
        }
        if (places.some((place) => picked.get(place) !== words[place])) {
          message.textContent = 'Das stimmt nicht mit deiner Phrase überein. Sieh auf deinem Zettel nach.';
          return false;
        }
        finished = true;
        done(phrase);
        return true;
      },
      () => {
        // "Zurück" shows the same words again: they may be on paper already
        if (!finished) setTimeout(() => this.newWallet(done, phrase), 0);
      },
      'Zurück',
    );
  }

  /** The wallet is removed from the app: its further accounts leave nothing behind. */
  forgetAll(): void {
    for (const account of this.hooks.accounts.list()) if (!account.bot) this.purseOf(account).history.clear();
    this.purses.clear();
    this.hooks.accounts.forgetAll();
  }

  private purseOf(account: Account): SidePurse {
    const known = this.purses.get(account.address);
    if (known) {
      known.account = account;
      return known;
    }
    const { storage } = this.hooks;
    const own = (key: string) => `konto/${account.address}/${key}`;
    const { wallet, trader } = this.hooks.make(() => this.hooks.accounts.signer(account.address));
    const purse: SidePurse = {
      account,
      wallet,
      trader,
      history: new WalletHistory({ get: (key) => storage.get(own(key)), set: (key, value) => storage.set(own(key), value), remove: (key) => storage.remove(own(key)) }, () => this.hooks.sent()),
      loading: false,
      failedAt: 0,
      reload: () => this.load(purse, true),
    };
    this.purses.set(account.address, purse);
    return purse;
  }

  private load(purse: SidePurse, now = false): void {
    if (purse.loading && now) purse.again = true;
    if (purse.loading || this.hooks.hidden()) return;
    if (!now && purse.balances && Date.now() - purse.balances.updatedAt < READ_AGAIN_MS) return;
    if (!now && Date.now() - purse.failedAt < RETRY_MS) return;
    purse.loading = true;
    this.hooks.changed();
    void purse.wallet
      .balances(this.hooks.chains(), this.hooks.knownTokens())
      .then((balances) => {
        purse.balances = balances;
        purse.failedAt = 0;
      })
      .catch((error) => {
        if (!purse.failedAt) this.hooks.toast(`Guthaben von ${purse.account.name}: ${this.hooks.errorText(error)}`, true);
        purse.failedAt = Date.now();
      })
      .finally(() => {
        purse.loading = false;
        const { again } = purse;
        purse.again = undefined;
        this.hooks.changed();
        if (again) this.load(purse, true);
      });
  }
}

/** The words with their numbers, two or three beside each other. */
function phraseGrid(phrase: string): HTMLElement {
  const list = h('ol', { class: 'phrase-grid', 'aria-label': 'Seed-Phrase' });
  append(
    list,
    phrase.split(' ').map((word, i) => h('li', {}, h('span', { class: 'muted' }, String(i + 1)), h('strong', {}, word))),
  );
  return list;
}
