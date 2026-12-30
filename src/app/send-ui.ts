// "Senden" on the EVM chains, for the bot's account and every further one: to an address, a name (alice.eth), a contact
// or an own account, from a scanned code or a payment link. Before anything is signed the user sees the full address,
// what the app knows about it, and a loud warning when it only looks like a known one.
import { amountHint, typedValue } from '../numbers.ts';
import type { Account } from './accounts.ts';
import type { AddressBook, AddressCheck, Family } from './address-book.ts';
import type { Purse } from './accounts-ui.ts';
import { chainLabel } from '../chains.ts';
import { type Nft, isLock } from '../nfts.ts';
import { type Child, h, money, shortAddress } from './dom.ts';
import { icon } from './icons.ts';
import { NameError, resolveName } from './names.ts';
import { type Scanned, readLink } from './payment-link.ts';
import { type SendPlan, SendError, type WalletToken, formatAmount } from './wallet-home.ts';
import { formatUnits } from 'ethers';

/** The connection broke while a transfer went out. */
const UNCLEAR = 'Die Verbindung ist beim Senden abgebrochen. Die Überweisung ist vielleicht trotzdem unterwegs: Die App prüft es (siehe Verlauf). Bitte nicht noch einmal senden.';

/** (an NFT cannot be tried with a small part) */
export const NFT_ADVICE = 'Vergleiche sie Zeichen für Zeichen.';

export type PayRequest = Extract<Scanned, { kind: 'pay' }>;

export interface SendHooks {
  book: AddressBook;
  accounts(): readonly Account[];
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean, onClose?: () => void, close?: string): void;
  toast(text: string, error?: boolean): void;
  authenticate(title: string): Promise<boolean>;
  /** Opens the camera; undefined: this device or app version has none. */
  scan?(onText: (text: string) => void): void;
  /** A code or link that is no EVM address (Solana, WalletConnect, a page) goes where it belongs. */
  route(scanned: Scanned): void;
  log(level: 'info' | 'warnung' | 'meldung', text: string): void;
  changed(): void;
  errorText(error: unknown): string;
}

/** So long the app offers to save a new receiver. */
const OFFER_MS = 10 * 60_000;

/** An amount for the field, with a comma. */
const plainAmount = (raw: bigint, decimals: number) => formatUnits(raw, decimals).replace(/\.0$/, '').replace('.', ',');

export class SendView {
  constructor(private readonly hooks: SendHooks) {}

  /** `token`: the balance to start with (from its page). */
  open(purse: Purse, request?: PayRequest, token?: WalletToken): void {
    const all = (purse.balances?.tokens ?? []).filter((token) => token.amount > 0n);
    if (!all.length) {
      this.hooks.toast(purse.balances ? `Kein Guthaben zum Senden${purse.account.bot ? '' : ` auf ${purse.account.name}`}.` : 'Guthaben wird noch gelesen …', true);
      purse.reload();
      return;
    }
    const wanted = request ? wantedToken(all, request) : token ? Math.max(0, all.findIndex((entry) => entry.chainId === token.chainId && entry.address === token.address)) : 0;
    const select = h('select', { 'aria-label': 'Token' }, ...all.map((token, i) => h('option', { value: String(i), selected: i === wanted }, `${token.symbol} · ${chainLabel(token.chainId)} (${formatAmount(token.amount, token.decimals)})`)));
    const to = h('input', { type: 'text', placeholder: '0x…, name.eth oder Kontakt', 'aria-label': 'Empfänger', autocomplete: 'off', spellcheck: false, autocapitalize: 'off', value: request?.to ?? '' });
    const amountInput = h('input', { type: 'text', inputmode: 'decimal', placeholder: 'Betrag', 'aria-label': 'Betrag', autocomplete: 'off' });
    const known = h('div', { class: 'send-known', role: 'status' });
    const message = h('p', { class: 'error small', role: 'alert' });
    const usd = h('span', { class: 'small muted send-usd' });
    const chosen = () => all[Number(select.value)]!;
    const showUsd = () => {
      const token = chosen();
      const value = typedValue(amountInput.value);
      const each = token.usd !== undefined && token.amount > 0n ? token.usd / Number(formatUnits(token.amount, token.decimals)) : undefined;
      usd.textContent = each !== undefined && value !== undefined ? `≈ ${money(value * each)}` : '';
    };
    if (request?.raw !== undefined && wanted >= 0) amountInput.value = plainAmount(request.raw, all[wanted]!.decimals);
    if (request?.amount !== undefined && wanted >= 0) amountInput.value = request.amount.replace('.', ',');
    const own = this.hooks.accounts().filter((account) => account.address !== purse.account.address);
    const showKnown = () => known.replaceChildren(...this.knownLines(this.hooks.book.check(this.addressOf(to.value) ?? '', 'evm', own), this.addressOf(to.value) !== undefined));
    const fill = (scanned: Scanned) => {
      if (scanned.kind === 'pay' && scanned.family === 'evm') {
        this.open(purse, scanned);
        return;
      }
      this.hooks.route(scanned);
    };
    // a pasted payment link fills the form like a scanned one
    to.addEventListener('input', () => {
      message.textContent = '';
      if (/^(ethereum|solana|wc):/i.test(to.value.trim())) fill(readLink(to.value));
      else showKnown();
    });
    amountInput.addEventListener('input', () => {
      message.textContent = amountHint(amountInput.value);
      showUsd();
    });
    select.addEventListener('change', () => {
      // an amount never stays with another token
      amountInput.value = '';
      message.textContent = '';
      showUsd();
    });
    const max = h('button', { type: 'button', class: 'secondary small-button' }, 'Max');
    max.addEventListener('click', () => {
      const token = chosen();
      const before = amountInput.value;
      void (token.address ? Promise.resolve(plainAmount(token.amount, token.decimals)) : purse.wallet.maxNative(token.chainId, this.addressOf(to.value) ?? '').then((text) => text.replace('.', ',')))
        .then((text) => {
          // (the user went on meanwhile: not the amount of the token chosen before)
          if (chosen() !== token || amountInput.value !== before) return;
          amountInput.value = text;
          showUsd();
        })
        .catch((error) => {
          message.textContent = this.hooks.errorText(error);
        });
    });
    let busy = false;
    let closed = false;
    this.hooks.openDialog(
      'Senden',
      [
        purse.account.bot && own.length === 0 ? null : h('p', { class: 'small muted send-from' }, `Von ${purse.account.name} (${shortAddress(purse.account.address)})`),
        request && wanted < 0 ? h('p', { class: 'alert warn small' }, `Der Link verlangt ${this.tokenWords(request)}. Davon hat dieses Konto nichts.`) : null,
        h('label', { class: 'field' }, h('span', {}, 'Token und Chain'), select),
        h(
          'div',
          { class: 'field' },
          h('span', {}, 'An'),
          h('div', { class: 'row-input' }, to, this.hooks.scan ? h('button', { type: 'button', class: 'secondary small-button', 'aria-label': 'QR-Code scannen', onclick: () => this.hooks.scan!((text) => fill(readLink(text))) }, icon('scan')) : null),
        ),
        known,
        this.choices(own, (address) => {
          to.value = address;
          message.textContent = '';
          showKnown();
        }, purse.account.address),
        h('div', { class: 'field' }, h('span', {}, 'Betrag ', usd), h('div', { class: 'row-input' }, amountInput, max)),
        message,
        h('p', { class: 'small muted' }, 'Eine Überweisung lässt sich nicht zurückholen. Im nächsten Schritt siehst du alles noch einmal.'),
      ],
      'Weiter',
      () => {
        if (busy) return false;
        busy = true;
        message.textContent = '';
        const token = chosen();
        void this.receiverOf(to.value, purse)
          .then(({ address, name }) => purse.wallet.prepareSend({ chainId: token.chainId, token: token.address, to: address, amount: amountInput.value }).then((plan) => {
            // (gone back meanwhile: no question pops up for it any more)
            if (!closed) this.confirm(purse, plan, own, name);
          }))
          .catch((error) => {
            message.textContent = error instanceof SendError || error instanceof NameError ? error.message : this.hooks.errorText(error);
          })
          .finally(() => {
            busy = false;
          });
        return false;
      },
      () => {
        closed = true;
      },
    );
    showKnown();
    showUsd();
  }

  /** One NFT to an address; `gone` hears when it is out of the account for good. */
  openNft(purse: Purse, nft: Nft, title: string, gone: (amount: bigint) => void): void {
    const own = this.hooks.accounts().filter((account) => account.address !== purse.account.address);
    const to = h('input', { type: 'text', placeholder: '0x…, name.eth oder Kontakt', 'aria-label': 'Empfänger', autocomplete: 'off', spellcheck: false, autocapitalize: 'off' });
    const count = h('input', { type: 'text', inputmode: 'numeric', value: '1', 'aria-label': 'Wie viele', autocomplete: 'off' });
    const known = h('div', { class: 'send-known', role: 'status' });
    const message = h('p', { class: 'error small', role: 'alert' });
    const showKnown = () => known.replaceChildren(...this.knownLines(this.hooks.book.check(this.addressOf(to.value) ?? '', 'evm', own), this.addressOf(to.value) !== undefined, NFT_ADVICE));
    const fill = (text: string) => {
      const scanned = readLink(text);
      if (scanned.kind === 'pay' && scanned.family === 'evm') {
        to.value = scanned.to;
        showKnown();
      } else this.hooks.route(scanned);
    };
    to.addEventListener('input', () => {
      message.textContent = '';
      if (/^(ethereum|solana|wc):/i.test(to.value.trim())) fill(to.value);
      else showKnown();
    });
    let busy = false;
    let closed = false;
    this.hooks.openDialog(
      'NFT senden',
      [
        h('p', { class: 'big' }, title),
        h('p', { class: 'small muted send-from' }, `Von ${purse.account.name} (${shortAddress(purse.account.address)}) auf ${chainLabel(nft.chainId)}`),
        h(
          'div',
          { class: 'field' },
          h('span', {}, 'An'),
          h('div', { class: 'row-input' }, to, this.hooks.scan ? h('button', { type: 'button', class: 'secondary small-button', 'aria-label': 'QR-Code scannen', onclick: () => this.hooks.scan!(fill) }, icon('scan')) : null),
        ),
        known,
        this.choices(own, (address) => {
          to.value = address;
          message.textContent = '';
          showKnown();
        }, purse.account.address),
        nft.kind === '1155' && BigInt(nft.amount ?? '1') > 1n ? h('label', { class: 'field' }, h('span', {}, `Wie viele (du hast ${nft.amount})`), count) : null,
        message,
        h('p', { class: 'small muted' }, `Ein gesendetes NFT lässt sich nicht zurückholen. Der Empfänger braucht eine Wallet auf ${chainLabel(nft.chainId)}, keine Einzahladresse einer Börse. Im nächsten Schritt siehst du alles noch einmal.`),
      ],
      'Weiter',
      () => {
        if (busy) return false;
        busy = true;
        message.textContent = '';
        void this.receiverOf(to.value, purse)
          .then(({ address, name }) =>
            purse.wallet
              .prepareNftSend({ chainId: nft.chainId, contract: nft.contract, id: nft.id, kind: nft.kind === '1155' ? '1155' : '721', title, collection: nft.collection, symbol: nft.symbol, to: address, amount: count.value })
              .then((plan) => {
                if (closed) return;
                if (isLock(nft)) plan.warnings.unshift('In diesem NFT stecken gesperrte Token. Wer es bekommt, bekommt auch sie.');
                this.confirm(purse, plan, own, name, () => gone(plan.amount));
              }),
          )
          .catch((error) => {
            message.textContent = error instanceof SendError || error instanceof NameError ? error.message : this.hooks.errorText(error);
          })
          .finally(() => {
            busy = false;
          });
        return false;
      },
      () => {
        closed = true;
      },
    );
  }

  /** The contacts, to look at, add, rename and remove. */
  contactsDialog(): void {
    const { book } = this.hooks;
    const contacts = book.contacts();
    this.hooks.openDialog(
      'Adressbuch',
      [
        contacts.length
          ? h(
              'ul',
              { class: 'accounts-list contacts' },
              ...contacts.map((contact) =>
                h(
                  'li',
                  { class: 'account-row' },
                  h(
                    'span',
                    { class: 'account-main' },
                    h('strong', {}, contact.name),
                    h('span', { class: 'small muted' }, `${shortAddress(contact.address)} · ${contact.family === 'evm' ? 'EVM-Chains' : 'Solana'}`),
                  ),
                  h('button', { type: 'button', class: 'icon-button', 'aria-label': `${contact.name} bearbeiten`, onclick: () => this.contactDialog(contact.address, contact.family, contact.name) }, icon('edit')),
                ),
              ),
            )
          : h('p', { class: 'muted' }, 'Noch kein Kontakt. Nach jeder Überweisung bietet die App an, den Empfänger zu speichern.'),
        h('p', { class: 'small muted' }, 'Die Kontakte bleiben auf diesem Gerät und kommen mit in die Sicherung.'),
      ],
      'Kontakt hinzufügen',
      () => {
        this.contactDialog();
        return false;
      },
      undefined,
      'Schließen',
    );
  }

  /** Saves a contact; with an address: that one, only its name is asked. */
  contactDialog(address?: string, family: Family = 'evm', oldName?: string): void {
    const { book } = this.hooks;
    const name = h('input', { type: 'text', value: oldName ?? '', placeholder: 'Zum Beispiel: Börse, Oma', 'aria-label': 'Name des Kontakts', autocomplete: 'off' });
    const input = h('input', { type: 'text', placeholder: '0x… oder Solana-Adresse', 'aria-label': 'Adresse des Kontakts', autocomplete: 'off', spellcheck: false, autocapitalize: 'off' });
    const message = h('p', { class: 'error small', role: 'alert' });
    this.hooks.openDialog(
      oldName === undefined ? 'Kontakt speichern' : 'Kontakt bearbeiten',
      [
        h('label', { class: 'field' }, h('span', {}, 'Name'), name),
        address === undefined
          ? h('label', { class: 'field' }, h('span', {}, 'Adresse'), input)
          : h('p', { class: 'small mono break' }, address),
        oldName === undefined || address === undefined
          ? null
          : h(
              'button',
              {
                type: 'button',
                class: 'secondary danger',
                onclick: () => {
                  book.remove(address);
                  this.hooks.toast(`${oldName} ist gelöscht.`);
                  this.contactsDialog();
                },
              },
              'Kontakt löschen',
            ),
        message,
      ],
      'Speichern',
      () => {
        try {
          if (address !== undefined) book.save({ name: name.value, address, family });
          else {
            const scanned = readLink(input.value);
            if (scanned.kind !== 'pay' || scanned.name) throw new SendError(scanned.kind === 'unknown' ? scanned.reason : 'Hier gehört eine Adresse hin.');
            book.save({ name: name.value, address: scanned.to, family: scanned.family });
          }
          this.hooks.toast('Kontakt gespeichert.');
          this.hooks.changed();
          return true;
        } catch (error) {
          message.textContent = this.hooks.errorText(error);
          return false;
        }
      },
    );
  }

  /** What the app knows about an address, for a form: name, sent before, new, or a dangerous twin. */
  knownLines(check: AddressCheck, valid: boolean, advice = 'Sende zuerst einen kleinen Betrag.'): HTMLElement[] {
    if (!valid) return [];
    if (check.lookalike) {
      return [
        h(
          'p',
          { class: 'alert bad small' },
          icon('shield'),
          h(
            'span',
            {},
            `Vorsicht: Diese Adresse sieht fast aus wie ${check.lookalike.name ? `„${check.lookalike.name}“` : 'eine, an die du schon gesendet hast'} (${check.lookalike.address}), ist aber eine andere. So arbeiten Betrüger: Kopiere Adressen nie aus dem Verlauf.`,
          ),
        ),
      ];
    }
    if (check.name) return [h('p', { class: 'small good' }, icon('check'), h('span', {}, `${check.name}${check.before ? ` · schon ${check.before.count}-mal gesendet` : ''}`))];
    if (check.before) return [h('p', { class: 'small good' }, icon('check'), h('span', {}, `Schon ${check.before.count}-mal dorthin gesendet`))];
    return [h('p', { class: 'small warning' }, icon('info'), h('span', {}, `Neue Adresse: Von hier ging noch nie etwas dorthin. ${advice}`))];
  }

  /** Chips under the address: own accounts, contacts, the last receivers. */
  choices(own: readonly Account[], pick: (address: string) => void, from: string, family: Family = 'evm'): HTMLElement | null {
    const { book } = this.hooks;
    // (never the account the money comes from)
    const seen = new Set<string>([from]);
    const chip = (label: string, address: string, kind: string) => {
      if (seen.has(address)) return null;
      seen.add(address);
      return h('button', { type: 'button', class: `chip send-choice ${kind}`, title: address, onclick: () => pick(address) }, label);
    };
    const chips = [
      ...own.map((account) => chip(account.name, account.address, 'own')),
      ...book.contacts(family).map((contact) => chip(contact.name, contact.address, 'contact')),
      ...book.receivers(family).slice(0, 4).map((receiver) => chip(shortAddress(receiver.address), receiver.address, 'recent')),
    ].filter((entry) => entry !== null);
    return chips.length ? h('div', { class: 'chips send-choices' }, ...chips) : null;
  }

  /** The address in the field: typed, or a contact's by its name. */
  private addressOf(text: string): string | undefined {
    const typed = text.trim();
    const contact = this.hooks.book.contacts('evm').find((entry) => entry.name.toLowerCase() === typed.toLowerCase());
    if (contact) return contact.address;
    const scanned = readLink(typed);
    return scanned.kind === 'pay' && scanned.family === 'evm' && !scanned.name ? scanned.to : undefined;
  }

  private async receiverOf(text: string, purse: Purse): Promise<{ address: string; name?: string }> {
    const address = this.addressOf(text);
    if (address) return { address };
    const scanned = readLink(text);
    if (scanned.kind === 'secret') throw new SendError('Das sieht nach einem privaten Schlüssel oder einer Seed-Phrase aus. Gib so etwas nie als Empfänger ein und zeig es niemandem.');
    if (scanned.kind === 'pay' && scanned.family === 'solana') throw new SendError('Das ist eine Solana-Adresse. Auf der Übersicht fragt „Senden“, ob du von Solana senden willst.');
    if (scanned.kind === 'pay' && scanned.name) return { address: await resolveName(scanned.to, (chainId) => purse.wallet.provider(chainId)), name: scanned.to };
    if (scanned.kind === 'unknown' && /Prüfsumme/.test(scanned.reason)) throw new SendError(scanned.reason);
    throw new SendError('Die Empfängeradresse ist ungültig (0x und 40 Zeichen, oder ein Name wie alice.eth).');
  }

  private tokenWords(request: PayRequest): string {
    return `${request.token ? `den Token ${shortAddress(request.token)}` : 'die Münze der Chain'}${request.chainId ? ` auf ${chainLabel(request.chainId)}` : ''}`;
  }

  private confirm(purse: Purse, plan: SendPlan, own: readonly Account[], name?: string, gone?: () => void): void {
    const { book } = this.hooks;
    const check = book.check(plan.to, 'evm', own);
    const shown = plan.what ?? `${formatAmount(plan.amount, plan.decimals)} ${plan.symbol}`;
    this.hooks.openDialog(
      'Überweisung bestätigen',
      [
        ...plan.lines.map((line, index) => h('p', { class: index === 0 ? 'big' : 'small break' }, line)),
        name ? h('p', { class: 'small muted' }, `„${name}“ zeigt gerade auf diese Adresse.`) : null,
        ...this.knownLines(check, true, plan.what ? NFT_ADVICE : undefined),
        ...plan.warnings.map((warning) => h('p', { class: 'warning small' }, `⚠ ${warning}`)),
      ],
      'Jetzt senden',
      () => {
        void (async () => {
          if (!(await this.hooks.authenticate('Überweisung bestätigen'))) {
            this.hooks.toast('Nicht bestätigt: nichts gesendet.', true);
            return;
          }
          try {
            const isNew = !check.name && !check.before;
            let known = false;
            let number: number | undefined;
            const note = (hash: string) => {
              if (known) return;
              known = true;
              book.used(plan.to, 'evm');
              purse.history.add({ at: Date.now(), chainId: plan.chainId, kind: 'send', title: `${shown} gesendet`, detail: `an ${check.name ?? name ?? shortAddress(plan.to)}`, hash, status: 'pending', ...(number !== undefined ? { nonce: number } : {}) });
              this.hooks.changed();
              this.hooks.log('meldung', `Gesendet: ${shown} auf ${chainLabel(plan.chainId)} an ${plan.to}: ${hash}`);
            };
            let unclear = false;
            const hash = await purse.wallet.send(plan, {
              signed: (_hash, nonce) => (number = nonce),
              // in the history before anyone waits for an answer
              unclear: (each) => {
                unclear = true;
                note(each);
                this.hooks.toast(UNCLEAR, true);
              },
              refused: (each) => purse.history.setStatus(plan.chainId, each, 'failed'),
            });
            note(hash);
            if (!unclear) this.hooks.toast(`${shown} gesendet. Warte auf die Bestätigung …`);
            const ok = await purse.wallet.confirmed(plan.chainId, hash);
            if (ok !== undefined) purse.history.setStatus(plan.chainId, hash, ok ? 'ok' : 'failed');
            if (ok) gone?.();
            if (ok === false) this.hooks.toast('Die Überweisung ist fehlgeschlagen (siehe Verlauf).', true);
            else if (ok) this.hooks.toast(`${shown} ${plan.what && plan.amount === 1n ? 'ist' : 'sind'} angekommen.`);
            else this.hooks.toast(`${shown}: noch keine Bestätigung. Der Verlauf zeigt, was daraus wird; bitte nicht noch einmal senden.`, true);
            this.hooks.log(ok ? 'info' : 'warnung', ok === false ? `Überweisung fehlgeschlagen: ${hash}` : ok ? `Überweisung bestätigt: ${hash}` : `Überweisung noch ohne Bestätigung: ${hash}`);
            purse.reload();
            if (ok && isNew) this.offerContact(plan.to);
          } catch (error) {
            this.hooks.toast(error instanceof SendError ? error.message : this.hooks.errorText(error), true);
          }
        })();
        return true;
      },
    );
  }

  /** The last new receiver, to be saved with a name if the user likes; a dialog right after sending would get in the way. */
  private unnamed?: { address: string; at: number };

  private offerContact(address: string): void {
    this.unnamed = { address, at: Date.now() };
    this.hooks.changed();
  }

  /** A line under the wallet: the last new receiver can be saved with a name. */
  offer(): HTMLElement | null {
    const address = this.unnamed && Date.now() - this.unnamed.at < OFFER_MS ? this.unnamed.address : undefined;
    if (!address) return null;
    const done = () => {
      this.unnamed = undefined;
      this.hooks.changed();
    };
    return h(
      'div',
      { class: 'send-offer' },
      h('span', { class: 'small' }, `${shortAddress(address)} als Kontakt speichern?`),
      h(
        'button',
        {
          type: 'button',
          class: 'secondary small-button',
          onclick: () => {
            this.unnamed = undefined;
            this.contactDialog(address);
          },
        },
        'Speichern',
      ),
      h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Nicht speichern', onclick: done }, icon('close')),
    );
  }
}

/** The balance a payment request means: its token and chain, else the largest one that fits; −1 without one. */
export function wantedToken(tokens: readonly WalletToken[], request: PayRequest): number {
  let best = -1;
  tokens.forEach((token, i) => {
    if (request.chainId && token.chainId !== request.chainId) return;
    if (request.token ? token.address?.toLowerCase() !== request.token.toLowerCase() : !request.plain && token.address !== undefined) return;
    if (best < 0 || (token.usd ?? 0) > (tokens[best]!.usd ?? 0)) best = i;
  });
  return best;
}
