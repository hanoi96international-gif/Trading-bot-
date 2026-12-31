// The savings plan's and the price order's choice of a token the wallet does not hold yet: a search over the funds,
// stocks, metals, baskets and coins that trade on the chain (src/buyable.ts), inside the bot's form, and a box that
// says what a buy costs before the bot exists: the loss of the swap, the gas, what a hook or the token itself keeps.
import { SOLANA_CHAIN } from '../bots.ts';
import { BUY_KINDS, BUY_KIND_NAMES, BUY_THIN_USD, type BuyKind, type BuyableToken, searchBuyable, usMarketOpen } from '../buyable.ts';
import { RWA_ISSUERS, RWA_SOLANA, type RwaToken, leverageNote, rwaLogoUrl } from '../rwa.ts';
import { assetLogoUrl } from '../stock-tokens.ts';
import type { BuyProbe } from './bot-runner.ts';
import { type Child, append, clear, dollarMoney as money, glue, h, num } from './dom.ts';
import { hookFeeStrip, transferFeeStrip } from './hook-fee-ui.ts';
import { icon } from './icons.ts';
import { tokenAvatar } from './logos.ts';

/** Rows shown at first, and more with each tap. */
const SHOWN = 8;
const MORE = 25;
/** From this many letters on a service is asked for more, once the typing pauses. */
const MORE_LETTERS = 2;
const MORE_WAIT_MS = 600;
/** Up to this part of the money a buy counts as cheap (percent). */
const CHEAP_PERCENT = 1;

const compact = (usd: number): string =>
  usd >= 1_000_000 ? `${num(usd / 1_000_000, 1)} Mio. $` : usd >= 1_000 ? `${num(usd / 1_000, 0)} Tsd. $` : `${num(usd, 0)} $`;

/** The entry goes by the ticker of a share or fund: no coin's logo for it. */
const isShare = (asset: RwaToken | undefined): boolean => asset !== undefined && (asset.ticker !== undefined || asset.kind === 'stock' || asset.kind === 'preipo');

export function buyAvatar(token: Pick<BuyableToken, 'chainId' | 'address' | 'symbol' | 'asset' | 'logoUrl'>): HTMLElement {
  const solana = token.chainId === SOLANA_CHAIN;
  const logo = token.asset ? (rwaLogoUrl(token.asset) ?? assetLogoUrl(token.asset.ticker)) : token.logoUrl;
  return tokenAvatar(token.symbol, solana ? RWA_SOLANA : token.chainId, solana ? undefined : token.address, logo, false, isShare(token.asset));
}

export interface BuySearch {
  element: HTMLElement;
  /** The chain changed: closed, the list of the new one is read when it opens. */
  close(): void;
}

/**
 * The button under the choice of a token and what it opens: a search with the kinds as chips. Stays in the form. With
 * `many` (a basket) it stays open: a tap puts a token in or takes it out again.
 */
export function buySearch(tokens: () => readonly BuyableToken[], place: () => string, onPick: (token: BuyableToken) => void, many?: { has(address: string): boolean; title: string }, more?: (term: string) => Promise<BuyableToken[]> | undefined): BuySearch {
  let kind: BuyKind | undefined;
  let shown = SHOWN;
  let list: readonly BuyableToken[] = [];
  let typing: ReturnType<typeof setTimeout> | undefined;
  // what a service found beyond the list, for the words typed now
  let extra: { term: string; found?: BuyableToken[]; failed?: boolean } | undefined;
  let asking: ReturnType<typeof setTimeout> | undefined;
  const askMore = () => {
    const term = input.value.trim();
    clearTimeout(asking);
    if (extra?.term === term) return;
    extra = undefined;
    if (!more || term.length < MORE_LETTERS) return;
    asking = setTimeout(() => {
      const answer = more(term);
      if (!answer) return;
      const mine = (extra = { term } as NonNullable<typeof extra>);
      draw();
      void answer.then(
        (found) => (mine.found = found),
        () => (mine.failed = true),
      ).then(() => {
        if (extra === mine) draw();
      });
    }, MORE_WAIT_MS);
  };
  const input = h('input', {
    type: 'search',
    placeholder: 'S&P 500, Nvidia, Gold, Halbleiter …',
    'aria-label': many ? 'Token für den Korb suchen' : 'ETF, Aktie oder anderen Token suchen',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: false,
    enterkeyhint: 'search',
  });
  const chips = h('div', { class: 'segmented groups wide buy-search-kinds' });
  const rows = h('div', { class: 'buy-search-list' });
  const panel = h('div', { class: 'buy-search-panel' }, h('div', { class: 'search-box' }, icon('search'), input), chips, rows);
  const button = h('button', { type: 'button', class: 'secondary small-button buy-search-open', 'aria-expanded': 'false' }, icon('search'), many?.title ?? 'ETF, Aktie, Metall oder Korb suchen');
  panel.hidden = true;

  const drawChips = () => {
    clear(chips);
    for (const value of [undefined, ...BUY_KINDS.filter((entry) => list.some((token) => token.kind === entry))]) {
      const chip = h('button', { type: 'button', class: kind === value ? 'active' : '', 'aria-pressed': String(kind === value) }, value ? BUY_KIND_NAMES[value] : 'Alle');
      chip.addEventListener('click', () => {
        kind = value;
        shown = SHOWN;
        drawChips();
        draw();
      });
      chips.appendChild(chip);
    }
  };
  const row = (token: BuyableToken) => {
    const notes = [token.name, token.issuer ?? '', token.asset?.leverage !== undefined ? `gehebelt ${num(token.asset.leverage, 1)}×` : '', token.unchecked ? 'nicht geprüft' : ''].filter(Boolean);
    return h(
      'button',
      {
        type: 'button',
        class: `nav-row token-pick buy-pick${many?.has(token.address) ? ' picked' : ''}`,
        'aria-label': many?.has(token.address) ? `${token.symbol} aus dem Korb nehmen` : many ? `${token.symbol} in den Korb` : `${token.symbol} wählen`,
        ...(many ? { 'aria-pressed': String(many.has(token.address)) } : {}),
        onclick: () => {
          if (!many) close();
          onPick(token);
          if (many) draw();
        },
      },
      h('span', { class: 'nav-icon' }, many?.has(token.address) ? h('span', { class: 'basket-check' }, icon('check')) : buyAvatar(token)),
      h('span', { class: 'nav-main' }, h('strong', {}, token.symbol), h('span', { class: 'small muted' }, notes.join(' · '))),
      token.traders ? h('span', { class: 'token-pick-side small' }, token.traders.hours ? 'Händler, Börsenzeit' : 'Händler') : token.liquidityUsd > 0 ? h('span', { class: `token-pick-side small${token.liquidityUsd < BUY_THIN_USD ? ' warning' : ''}` }, `Liq. ${compact(token.liquidityUsd)}`) : null,
    );
  };
  const draw = () => {
    const found = searchBuyable(list, input.value, kind);
    const content: Child[] = found.slice(0, shown).map(row);
    const beyond = !kind || kind === 'crypto' ? extra : undefined;
    const added = (beyond?.found ?? []).filter((token) => !list.some((known) => known.address === token.address));
    if (!found.length && !added.length && !(beyond && !beyond.found && !beyond.failed)) content.push(h('p', { class: 'small muted' }, `Auf ${place()} nicht gefunden. Auf einer anderen Chain kann es ihn geben: „Finden“ → „ETFs, Aktien“ zeigt alle.`));
    if (found.length > shown) {
      const more = h('button', { type: 'button', class: 'link token-pick-more' }, `Weitere zeigen (${num(found.length - shown, 0)})`);
      more.addEventListener('click', () => {
        shown += MORE;
        draw();
      });
      content.push(more);
    }
    if (beyond && !beyond.found && !beyond.failed) content.push(h('p', { class: 'small muted' }, 'Sucht bei Jupiter weiter …'));
    if (beyond?.failed) content.push(h('p', { class: 'small muted' }, 'Jupiter antwortet gerade nicht: Hier steht nur, was die App selbst kennt.'));
    if (added.length) content.push(h('p', { class: 'small muted buy-found' }, 'Weitere Krypto auf Solana (von Jupiter geprüft, ab 100 Tsd. $ Liquidität)'), ...added.map(row));
    clear(rows);
    append(rows, content);
  };
  const close = () => {
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  };
  button.addEventListener('click', () => {
    if (!panel.hidden) {
      close();
      return;
    }
    list = tokens();
    if (kind && !list.some((token) => token.kind === kind)) kind = undefined;
    shown = SHOWN;
    drawChips();
    draw();
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    input.focus();
  });
  input.addEventListener('input', () => {
    askMore();
    clearTimeout(typing);
    typing = setTimeout(() => {
      shown = SHOWN;
      draw();
    }, 150);
  });
  return { element: h('div', { class: 'buy-search' }, button, panel), close };
}

/** What a holder of the token should know, whatever it costs to buy. */
export function assetNotes(asset: RwaToken | undefined, startsAt?: number): HTMLElement[] {
  if (!asset) return [];
  const notes: HTMLElement[] = [];
  if (asset.leverage !== undefined) notes.push(h('p', { class: 'small etf-lever' }, icon('info'), leverageNote(asset.leverage)));
  const warning = RWA_ISSUERS[asset.issuer].warning;
  if (warning) notes.push(h('p', { class: 'small etf-lever etf-warning' }, icon('info'), warning));
  if (startsAt !== undefined && asset.ticker !== undefined && !usMarketOpen(startsAt)) {
    notes.push(
      h(
        'p',
        { class: 'small muted buy-hours' },
        'Dieser Kauf fällt in eine Zeit, in der die Börse in New York zu ist. Der Token handelt trotzdem, sein Kurs kann dann aber vom echten abweichen. Am nächsten dran ist er Montag bis Freitag von etwa 15:30 bis 22:00 Uhr deutscher Zeit: „Zu einem Termin“ legt die Uhrzeit fest.',
      ),
    );
  }
  return notes;
}

/**
 * What a buy costs now, large: green while it is cheap, a warning above, red where the bot would not buy. `order`: a
 * price order, which goes by the app's price of the token (a savings plan waits for one that fits).
 */
export function buyCostBox(probe: BuyProbe, symbol: string, order = false): HTMLElement {
  const paid = `${num(probe.paid, probe.paid >= 100 ? 2 : 6)} ${probe.symbolIn}${probe.capped ? ' (mehr lässt „Höchstens je Aktion“ nicht zu)' : ''}`;
  const amount = `${num(probe.out, probe.out >= 100 ? 2 : probe.out >= 1 ? 4 : 6)} ${probe.symbolOut}`;
  const strips: Child[] = [probe.hook ? hookFeeStrip(probe.hook) : null, probe.transferFeeBps ? transferFeeStrip({ bps: probe.transferFeeBps, symbol: probe.symbolOut }) : null];
  const priced = probe.paidUsd !== undefined && probe.gotUsd !== undefined && probe.paidUsd > 0;
  // more than was paid: one of the prices is wrong, so nobody can tell what the buy loses
  const doubtful = priced && probe.doubtful;
  if (!priced || doubtful) {
    return h(
      'div',
      { class: 'buy-cost bad', role: 'status' },
      h('div', { class: 'buy-cost-head' }, h('span', { class: 'buy-cost-number' }, '?'), h('strong', {}, doubtful ? `Kurs von ${symbol} passt nicht zum Pool` : `Kein Kurs für ${symbol}`)),
      h('p', { class: 'small' }, `Für ${paid} bekämst du etwa ${amount}. Was der Kauf kostet, kann die App nicht prüfen: ${
          order ? 'Die Order richtet sich nach dem Kurs der App, sie könnte zu früh, zu spät oder gar nicht auslösen.' : 'Automatisch kauft der Bot dann nicht, nur nach deiner Bestätigung.'
        }`),
      (probe.impact ?? 0) * 100 > probe.maxLossPercent
        ? h('p', { class: 'small buy-cost-refused' }, glue(`So kauft der Bot nicht: Es wären ${num(probe.impact! * 100, 0)} % weniger, als es für einen kleinen Betrag gäbe. Dafür ist zu wenig Liquidität da.`))
        : probe.unmeasured
          ? h(
              'p',
              { class: 'small buy-cost-refused' },
              probe.unmeasured === 'silent'
                ? 'So kauft der Bot nicht: Was der Kauf durch seine Größe verliert, ließ sich gerade nicht nachrechnen (keine Antwort). In ein paar Minuten geht es meist wieder.'
                : 'So kauft der Bot nicht: Was der Kauf durch seine Größe verliert, lässt sich nicht nachrechnen.',
            )
          : null,
      ...strips,
    );
  }
  const [paidUsd, gotUsd] = [probe.paidUsd!, probe.gotUsd!];
  const lostUsd = Math.max(0, paidUsd - gotUsd);
  const lossPercent = (lostUsd / paidUsd) * 100;
  const total = lostUsd + (probe.gasUsd ?? 0);
  const percent = (total / paidUsd) * 100;
  const refused = lossPercent > probe.maxLossPercent;
  const state = refused || probe.gasTooHigh ? 'bad' : percent > CHEAP_PERCENT ? 'warn' : 'good';
  const gas = probe.gasUsd === undefined ? '' : probe.gasUsd < 0.01 ? ', dazu Gas unter 0,01 $' : `, dazu Gas etwa ${money(probe.gasUsd)}`;
  return h(
    'div',
    { class: `buy-cost ${state}`, role: 'status' },
    h('div', { class: 'buy-cost-head' }, h('span', { class: 'buy-cost-number' }, percent < 0.01 ? 'unter 0,01\u00a0%' : `${num(percent, percent < 0.1 ? 2 : percent < 10 ? 1 : 0)}\u00a0%`), h('strong', {}, `kostet jeder Kauf, ${total < 0.01 ? 'also unter 0,01 $' : `etwa ${money(total)}`}`)),
    h('p', { class: 'small' }, glue(`Für ${paid} bekommst du jetzt etwa ${amount} (${money(gotUsd)}). Gebühr und Kurs des Tauschs: ${lostUsd < 0.01 ? 'unter 0,01 $' : money(lostUsd)}${gas}. Weg: ${probe.way}.`)),
    probe.note ? h('p', { class: 'small muted' }, glue(probe.note)) : null,
    refused ? h('p', { class: 'small buy-cost-refused' }, glue(`So kauft der Bot nicht: Er lässt höchstens ${num(probe.maxLossPercent, 1)} % Verlust zu. Nimm einen kleineren Betrag, einen anderen Token zum Zahlen, eine andere Chain oder einen Token mit mehr Liquidität.`)) : null,
    probe.gasTooHigh ? h('p', { class: 'small buy-cost-refused' }, 'So kauft der Bot nicht: Das Gas kostet hier zu viel für diesen Betrag. Nimm einen größeren Betrag oder eine Chain mit billigem Gas.') : null,
    ...strips,
  );
}
