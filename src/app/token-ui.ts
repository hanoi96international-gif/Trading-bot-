// The page of one token of the wallet: what is held, its price and how it went, sending, selling, buying, the contract
// and what GoPlus says about one that is on no list. Also: adding a token by its address, hiding one (spam).
import { getAddress, isAddress } from 'ethers';
import { chainLabel, explorerOf } from '../chains.ts';
import { listedToken } from '../token-list.ts';
import type { Purse } from './accounts-ui.ts';
import { toneOf } from '../signed.ts';
import { type Child, glue, h, money, percent, priceMoney, shortAddress } from './dom.ts';
import { icon } from './icons.ts';
import { tokenAvatar } from './logos.ts';
import type { KeyValueStorage } from './platform.ts';
import { CHART_SPANS, type ChartSpan, type TokenChart, type TokenCharts, chartChange } from './token-chart.ts';
import type { TokenSafety } from './token-safety.ts';
import { type WalletToken, formatAmount } from './wallet-home.ts';

const HIDDEN_KEY = 'versteckteToken';

/** Tokens the user does not want to see in the wallet. */
export class HiddenTokens {
  private readonly set: Set<string>;

  constructor(private readonly storage: KeyValueStorage) {
    let list: unknown;
    try {
      list = JSON.parse(storage.get(HIDDEN_KEY) ?? '[]');
    } catch {
      list = [];
    }
    this.set = new Set(Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === 'string') : []);
  }

  has(token: { chainId: string; address?: string }): boolean {
    return token.address !== undefined && this.set.has(keyOf(token));
  }

  hide(token: { chainId: string; address?: string }): void {
    if (token.address) this.set.add(keyOf(token));
    this.save();
  }

  show(token: { chainId: string; address?: string }): void {
    this.set.delete(keyOf(token));
    this.save();
  }

  get size(): number {
    return this.set.size;
  }

  private save(): void {
    this.storage.set(HIDDEN_KEY, JSON.stringify([...this.set]));
  }
}

const keyOf = (token: { chainId: string; address?: string }) => `${token.chainId}:${(token.address ?? '').toLowerCase()}`;

export interface TokenHooks {
  charts: TokenCharts;
  hidden: HiddenTokens;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean, onClose?: () => void, close?: string): void;
  closeDialog(): void;
  toast(text: string, error?: boolean): void;
  send(purse: Purse, token: WalletToken): void;
  /** The swap form with the token as the one that is paid. */
  sell(token: WalletToken): void;
  /** The swap form with the token as the one that is bought; undefined where it cannot be. */
  buy(token: WalletToken): void;
  copyText(text: string): void;
  openUrl(url: string): void;
  safety(token: WalletToken): Promise<TokenSafety | undefined>;
  /** Chains a token can be added on. */
  chains(): string[];
  sparkline(points: readonly [number, number][]): SVGSVGElement;
  changed(): void;
  errorText(error: unknown): string;
}

export class TokenView {
  constructor(private readonly hooks: TokenHooks) {}

  open(purse: Purse, token: WalletToken): void {
    const each = token.usd !== undefined && token.amount > 0n ? token.usd / (Number(token.amount) / 10 ** token.decimals) : undefined;
    const listed = token.address ? listedToken(token.chainId, token.address) : undefined;
    const explorer = explorerOf(token.chainId);
    const price = h('strong', { class: 'token-price' }, each === undefined ? '–' : dollars(each));
    const change = h('span', { class: 'token-change' }, '');
    const chart = h('div', { class: 'token-chart', role: 'img', 'aria-label': `Kursverlauf ${token.symbol}` }, h('p', { class: 'small muted' }, 'Kurs wird geladen …'));
    const note = h('p', { class: 'small muted token-source' }, '');
    const spans = h('div', { class: 'segmented token-spans', role: 'group', 'aria-label': 'Zeitraum des Kurses' });
    let shown: ChartSpan | undefined;
    const show = (span: ChartSpan) => {
      shown = span;
      CHART_SPANS.forEach(({ label }, i) => spans.children[i]?.classList.toggle('active', label === span));
      void this.hooks.charts.of(token, span).then((line) => {
        if (shown !== span) return;
        // (up to now: the last closed candle is up to a day old)
        const full: TokenChart | undefined = line && each !== undefined && Math.abs(each / line.points[line.points.length - 1]![1] - 1) < 0.5 ? { ...line, points: [...line.points, [Date.now(), each]] } : line;
        if (!full) {
          chart.replaceChildren(h('p', { class: 'small muted' }, 'Für diesen Token gibt es gerade keinen Kursverlauf.'));
          change.textContent = '';
          note.textContent = '';
          return;
        }
        const { share, low, high, to } = chartChange(full);
        if (each === undefined) price.textContent = dollars(to);
        change.textContent = glue(`${percent(share * 100, true)} in ${SPAN_WORDS[span]}`);
        change.className = `token-change ${toneOf(percent(share * 100, true))}`;
        chart.replaceChildren(this.hooks.sparkline(full.points));
        chart.classList.toggle('down', share < 0);
        note.textContent = glue(`Tief ${dollars(low)} · Hoch ${dollars(high)} · Quelle: ${full.source}`);
      });
    };
    for (const { label } of CHART_SPANS) spans.appendChild(h('button', { type: 'button', 'aria-label': `Kurs ${label}`, onclick: () => show(label) }, label));
    const quick = (name: 'up' | 'swap' | 'plus', label: string, onclick: () => void) =>
      h('button', { type: 'button', class: `quick quick-${name}`, onclick }, h('span', { class: 'quick-icon' }, icon(name)), h('span', { class: 'quick-label' }, label));
    const safety = h('div', { class: 'token-safety' });
    if (token.address && !listed) {
      safety.replaceChildren(h('p', { class: 'small warning' }, icon('info'), h('span', {}, 'Steht auf keiner Liste der App. Geschenkte Token sind oft Betrug: Öffne keine Webseite, die im Namen steht.')));
      void this.hooks.safety(token).then((verdict) => {
        if (!verdict) return;
        if (verdict.block) safety.appendChild(h('p', { class: 'alert bad small' }, icon('shield'), h('span', {}, verdict.block)));
        for (const line of verdict.warnings) safety.appendChild(h('p', { class: 'small warning' }, icon('info'), h('span', {}, line)));
        if (!verdict.block && !verdict.warnings.length) safety.appendChild(h('p', { class: 'small good' }, icon('check'), h('span', {}, 'GoPlus findet keine Falle in diesem Vertrag.')));
      });
    }
    this.hooks.openDialog(
      `${token.symbol} auf ${chainLabel(token.chainId)}`,
      [
        h(
          'div',
          { class: 'token-head' },
          tokenAvatar(token.symbol, token.chainId, token.address),
          h('div', { class: 'token-holding' }, h('strong', {}, `${formatAmount(token.amount, token.decimals)} ${token.symbol}`), h('span', { class: 'muted' }, token.usd === undefined ? 'Wert unbekannt' : `≈ ${money(token.usd)}`)),
        ),
        h('div', { class: 'token-priceline' }, price, change),
        chart,
        spans,
        note,
        h(
          'div',
          { class: 'quick-actions token-actions' },
          quick('up', 'Senden', () => this.hooks.send(purse, token)),
          quick('swap', 'Verkaufen', () => this.hooks.sell(token)),
          quick('plus', 'Kaufen', () => this.hooks.buy(token)),
        ),
        safety,
        token.address
          ? h(
              'div',
              { class: 'token-contract' },
              h('span', { class: 'small muted' }, listed?.name ?? 'Vertrag'),
              h(
                'button',
                {
                  type: 'button',
                  class: 'link small mono',
                  title: 'Adresse kopieren',
                  onclick: () => {
                    this.hooks.copyText(token.address!);
                    this.hooks.toast('Adresse des Tokens kopiert.');
                  },
                },
                shortAddress(token.address),
              ),
              explorer ? h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Im Explorer öffnen', onclick: () => this.hooks.openUrl(`${explorer}/token/${token.address}`) }, icon('external')) : null,
              h(
                'button',
                {
                  type: 'button',
                  class: 'secondary small-button hide-token',
                  onclick: () => {
                    const gone = this.hooks.hidden.has(token);
                    if (gone) this.hooks.hidden.show(token);
                    else this.hooks.hidden.hide(token);
                    this.hooks.toast(gone ? `${token.symbol} steht wieder in der Liste.` : `${token.symbol} ist ausgeblendet.`);
                    this.hooks.closeDialog();
                    this.hooks.changed();
                  },
                },
                this.hooks.hidden.has(token) ? 'Einblenden' : 'Ausblenden',
              ),
            )
          : null,
      ],
      'Fertig',
      () => true,
      () => {
        shown = undefined;
      },
      '',
    );
    show('24 h');
  }

  /** A token by its address: read from the chain, then always looked at. */
  addDialog(purse: Purse): void {
    const chain = h('select', { 'aria-label': 'Chain des Tokens' }, ...this.hooks.chains().map((id) => h('option', { value: id }, chainLabel(id))));
    const address = h('input', { type: 'text', placeholder: '0x… Adresse des Tokens', 'aria-label': 'Adresse des neuen Tokens', autocomplete: 'off', spellcheck: false, autocapitalize: 'off' });
    const message = h('p', { class: 'small', role: 'alert' });
    let busy = false;
    this.hooks.openDialog(
      'Token hinzufügen',
      [
        h('p', { class: 'small muted' }, 'Bekannte Token zeigt die App von selbst. Fehlt einer, trag seine Vertragsadresse ein.'),
        h('label', { class: 'field' }, h('span', {}, 'Chain'), chain),
        h('label', { class: 'field' }, h('span', {}, 'Adresse'), address),
        message,
      ],
      'Hinzufügen',
      () => {
        if (busy) return false;
        const text = address.value.trim();
        message.className = 'small error';
        if (!isAddress(text)) {
          message.textContent = 'Das ist keine gültige Adresse (0x und 40 Zeichen).';
          return false;
        }
        busy = true;
        message.className = 'small muted';
        message.textContent = 'Lese den Token …';
        void purse.wallet
          .token(chain.value, getAddress(text))
          .then((meta) => {
            // (gone back meanwhile: nothing is added, and no other sheet closes)
            if (!message.isConnected) return;
            if (!meta) throw new Error(`Auf ${chainLabel(chain.value)} gibt es unter dieser Adresse keinen Token.`);
            purse.wallet.remember(chain.value, text);
            this.hooks.hidden.show({ chainId: chain.value, address: text });
            this.hooks.closeDialog();
            this.hooks.toast(`${meta.symbol} ist dabei. Er erscheint, sobald du etwas davon hast.`);
            purse.reload();
          })
          .catch((error) => {
            message.className = 'small error';
            message.textContent = this.hooks.errorText(error);
          })
          .finally(() => {
            busy = false;
          });
        return false;
      },
    );
  }

  /** The tokens that are hidden, to show them again. */
  hiddenDialog(purse: Purse): void {
    const hidden = (purse.balances?.tokens ?? []).filter((token) => this.hooks.hidden.has(token));
    this.hooks.openDialog(
      'Ausgeblendete Token',
      [
        hidden.length
          ? h(
              'ul',
              { class: 'wallet-tokens' },
              ...hidden.map((token) =>
                h(
                  'li',
                  { class: 'wallet-token' },
                  tokenAvatar(token.symbol, token.chainId, token.address),
                  h('span', { class: 'wallet-symbol' }, h('strong', {}, token.symbol), h('span', { class: 'small muted' }, chainLabel(token.chainId))),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'secondary small-button',
                      onclick: () => {
                        this.hooks.hidden.show(token);
                        this.hooks.changed();
                        this.hiddenDialog(purse);
                      },
                    },
                    'Einblenden',
                  ),
                ),
              ),
            )
          : h('p', { class: 'muted' }, 'Kein Token ist ausgeblendet.'),
      ],
      'Fertig',
      () => true,
      undefined,
      '',
    );
  }
}

const SPAN_WORDS: Record<ChartSpan, string> = { '24 h': '24 Stunden', '7 T': 'einer Woche', '30 T': 'einem Monat', '1 J': 'einem Jahr' };

/** A price: cents for the big ones, enough digits for the tiny ones. */
function dollars(value: number): string {
  return value >= 1 ? money(value) : priceMoney(value);
}
