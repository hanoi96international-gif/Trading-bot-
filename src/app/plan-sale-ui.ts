// "Verkaufen" at a savings plan: everything it bought or a share of it back into the token it pays with. What each
// token brings and costs is asked for and shown before anything is sent.
import { type BotState, type BotToken, type DcaBot, NATIVE, dollarText, tokenLabel } from '../bots.ts';
import { planHoldings } from '../plan-book.ts';
import { readable } from '../readable.ts';
import { signed, toneOf } from '../signed.ts';
import type { BotRunner, SaleOffer } from './bot-runner.ts';
import { type Child, clear, dollarMoney as money, glue, h, num, parseNumber } from './dom.ts';
import { hookFeeStrip, transferFeeStrip } from './hook-fee-ui.ts';
import { icon } from './icons.ts';
import type { TaxToken } from './tax-ui.ts';

const SHARES = [25, 50, 75, 100];
const PROBE_WAIT_MS = 700;
/** Up to this part of the money a sale counts as cheap (percent). */
const CHEAP_PERCENT = 1;

export interface PlanSaleHooks {
  runner: BotRunner;
  /** What a sale means for the tax (src/app/tax-ui.ts). */
  taxNote?(sale: TaxToken): HTMLElement | null;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean): void;
  closeDialog(): void;
  toast(text: string, error?: boolean): void;
  runTrade(title: string, run: (progress: (text: string) => void) => Promise<void>): Promise<void>;
  confirm(title: string, text: string, action: string, onConfirm: () => void): void;
}

/** Dollars a sale of the offer loses against the prices, and whether the bot would make it. */
export function saleCost(offer: SaleOffer): { usd?: number; lost?: number; percent?: number; refused: boolean } {
  const { probe } = offer;
  if (!probe || probe.paidUsd === undefined || probe.gotUsd === undefined || !(probe.paidUsd > 0)) return { refused: Boolean(offer.error) };
  const slip = probe.paidUsd - probe.gotUsd;
  const lost = Math.max(0, slip) + (probe.gasUsd ?? 0);
  return { usd: probe.gotUsd, lost, percent: (lost / probe.paidUsd) * 100, refused: (slip / probe.paidUsd) * 100 > probe.maxLossPercent };
}

function saleDialog(bot: DcaBot, state: BotState, hooks: PlanSaleHooks): void {
  const holdings = planHoldings(bot, state);
  const into = tokenLabel(bot, bot.tokenIn);
  const label = (token: BotToken) => tokenLabel(bot, token);
  const chosen = new Set(holdings.map(({ token }) => token));
  const offers = new Map<BotToken, SaleOffer>();
  const share = h('input', { type: 'text', inputmode: 'decimal', value: '100', 'aria-label': 'Anteil in Prozent', autocomplete: 'off' });
  const chips = h('div', { class: 'segmented compact plan-sale-shares' });
  const list = h('div', { class: 'plan-sale-list' });
  const cost = h('div', { class: 'plan-sale-cost' });
  const stop = h('input', { type: 'checkbox', checked: true, 'aria-label': 'Sparplan danach ausschalten' });
  const stopLine = h(
    'label',
    { class: 'switch' },
    h('span', { class: 'big' }, 'Sparplan ausschalten', h('span', { class: 'switch-sub' }, 'Sonst kauft er beim nächsten Termin wieder.')),
    stop,
    h('span', { class: 'slider' }),
  );
  let stopTouched = false;
  stop.addEventListener('change', () => (stopTouched = true));
  const percent = () => parseNumber(share.value);
  let asked = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const row = ({ token, bought, old }: (typeof holdings)[number]) => {
    const on = h('input', { type: 'checkbox', checked: chosen.has(token), 'aria-label': `${label(token)} verkaufen` });
    on.addEventListener('change', () => {
      if (on.checked) chosen.add(token);
      else chosen.delete(token);
      drawCost();
    });
    const offer = offers.get(token);
    const { usd, percent: lost, refused } = offer ? saleCost(offer) : { usd: undefined, percent: undefined, refused: false };
    const amount = offer?.amount ?? (bought * (percent() > 0 ? percent() : 0)) / 100;
    return h(
      'label',
      { class: 'plan-sale-row', 'data-token': token },
      holdings.length > 1 ? on : null,
      h(
        'span',
        { class: 'plan-sale-name' },
        h('strong', {}, label(token)),
        h('span', { class: 'small muted' }, `${num(amount, amount >= 100 ? 2 : 6)} ${label(token)}${old ? ' · früher gekauft' : ''}`),
        offer?.short ? h('span', { class: 'small warning' }, 'Mehr liegt nicht mehr frei im Wallet.') : null,
        offer?.probe?.transferFeeBps ? transferFeeStrip({ bps: offer.probe.transferFeeBps, symbol: offer.probe.symbolOut }) : null,
        offer?.probe?.hook ? hookFeeStrip(offer.probe.hook) : null,
        offer?.error ? h('span', { class: 'small warning' }, readable(offer.error)) : null,
      ),
      h(
        'span',
        { class: 'plan-sale-value' },
        h('span', {}, offer?.probe ? `${num(offer.probe.out, 2)} ${offer.probe.symbolOut}` : offer ? '–' : '…'),
        lost !== undefined
          ? h('span', { class: `small ${refused || lost > CHEAP_PERCENT ? 'warning' : 'muted'}` }, refused ? `kostet ${num(lost, 1)} %: so verkauft er nicht` : `kostet ${num(lost, lost < 1 ? 2 : 1)} %`)
          : usd === undefined && offer?.probe
            ? h('span', { class: 'small warning' }, 'kein verlässlicher Kurs')
            : null,
      ),
    );
  };
  const draw = () => {
    clear(list);
    list.append(...holdings.map(row));
    drawCost();
  };
  const drawCost = () => {
    clear(cost);
    const picked = holdings.filter(({ token }) => chosen.has(token));
    const waiting = picked.some(({ token }) => !offers.has(token));
    if (!picked.length) return void cost.append(h('p', { class: 'small warning' }, 'Bitte mindestens einen Token wählen.'));
    if (!(percent() > 0 && percent() <= 100)) return void cost.append(h('p', { class: 'small warning' }, 'Bitte einen Anteil zwischen 1 und 100 % eingeben.'));
    if (waiting) return void cost.append(h('p', { class: 'small muted buy-cost-wait' }, 'Prüfe, was der Verkauf bringt und kostet …'));
    let paid = 0;
    let lost = 0;
    let out = 0;
    let gain = 0;
    let gains = 0;
    const refused: string[] = [];
    const taxes: (HTMLElement | null)[] = [];
    for (const { token } of picked) {
      const offer = offers.get(token)!;
      const priced = saleCost(offer);
      if (priced.refused || !offer.probe) {
        refused.push(label(token));
        continue;
      }
      out += offer.probe.out;
      taxes.push(hooks.taxNote?.({ chainId: bot.chainId, token: token === NATIVE ? undefined : token, symbol: label(token), amount: offer.amount, usd: offer.probe.gotUsd }) ?? null);
      if (priced.lost !== undefined) {
        paid += offer.probe.paidUsd!;
        lost += priced.lost;
      }
      if (offer.gainUsd !== undefined) {
        gain += offer.gainUsd;
        gains++;
      }
    }
    const share = paid > 0 ? (lost / paid) * 100 : undefined;
    cost.append(
      h(
        'div',
        { class: `buy-cost ${share === undefined ? 'bad' : refused.length || share > CHEAP_PERCENT ? 'warn' : 'good'}`, role: 'status' },
        h(
          'div',
          { class: 'buy-cost-head' },
          h('span', { class: 'buy-cost-number' }, share === undefined ? '?' : `${num(share, share < 1 ? 2 : 1)}\u00a0%`),
          h('strong', {}, share === undefined ? (out > 0 ? 'Was der Verkauf kostet, ist nicht bekannt' : 'So lässt sich gerade nichts verkaufen') : `kostet der Verkauf, etwa ${money(lost)}`),
        ),
        out > 0 ? h('p', {}, glue(`Du bekommst etwa ${num(out, 2)} ${into}.`)) : null,
        gains ? h('p', { class: 'small' }, `${gain < 0 ? 'Verlust' : 'Gewinn'} gegenüber den Käufen: `, h('strong', { class: toneOf(signed(gain, dollarText(Math.abs(gain)))) }, signed(gain, dollarText(Math.abs(gain))))) : null,
        h('p', { class: 'small muted' }, 'Gebühren, Kurs und Netzwerkgebühr sind darin. Ein Verkauf zählt für die Steuer.'),
        refused.length ? h('p', { class: 'small buy-cost-refused' }, `Gerade nicht so verkäuflich: ${refused.join(', ')}. Das versucht er dreimal, dann bleibt es im Wallet.`) : null,
      ),
      ...taxes.filter((note) => note !== null),
    );
  };
  const refresh = () => {
    const mine = ++asked;
    clearTimeout(timer);
    offers.clear();
    clear(chips);
    for (const value of SHARES) {
      const chip = h('button', { type: 'button', class: percent() === value ? 'active' : '', 'aria-pressed': String(percent() === value) }, value === 100 ? 'Alles' : `${value} %`);
      chip.addEventListener('click', () => {
        share.value = String(value);
        refresh();
      });
      chips.append(chip);
    }
    if (!stopTouched) stop.checked = percent() === 100;
    draw();
    if (!(percent() > 0 && percent() <= 100)) return;
    timer = setTimeout(() => {
      void hooks.runner.saleOffer(
        bot.id,
        percent(),
        (offer) => {
          offers.set(offer.token, offer);
          draw();
        },
        // (closed or another share meanwhile)
        () => mine !== asked || !list.isConnected,
      );
    }, PROBE_WAIT_MS);
  };
  share.addEventListener('input', refresh);
  hooks.openDialog(
    bot.basket ? 'Korb verkaufen' : `${label(bot.tokenOut)} verkaufen`,
    [
      h('p', { class: 'small muted' }, `Verkauft, was dieser Sparplan gekauft hat, und tauscht es in ${into}. Andere Token im Wallet bleiben unberührt.`),
      chips,
      h('label', { class: 'field' }, h('span', {}, 'Oder ein eigener Anteil (%)'), share),
      list,
      cost,
      bot.enabled ? stopLine : null,
    ],
    'Jetzt verkaufen',
    () => {
      const tokens = holdings.filter(({ token }) => chosen.has(token)).map(({ token }) => token);
      const part = percent();
      if (!tokens.length || !(part > 0 && part <= 100)) {
        hooks.toast(tokens.length ? 'Bitte einen Anteil zwischen 1 und 100 % eingeben.' : 'Bitte mindestens einen Token wählen.', true);
        return false;
      }
      // (nobody sells before the costs stand there)
      if (tokens.some((token) => !offers.has(token))) {
        hooks.toast('Einen Moment: Erst wird geprüft, was der Verkauf kostet.', true);
        return false;
      }
      const off = bot.enabled && stop.checked;
      void hooks.runTrade('Sparplan verkaufen', async (progress) => {
        if (off) hooks.runner.setEnabled(bot.id, false);
        hooks.toast(await hooks.runner.sellPlan(bot.id, part, tokens, progress));
      });
      return true;
    },
  );
  refresh();
}

/** On the plan's page: "Verkaufen", a sale under way, and what the sales brought so far. */
export function planSaleBlock(bot: DcaBot, state: BotState, hooks: PlanSaleHooks): HTMLElement | null {
  const { sale, sold } = state;
  const some = planHoldings(bot, state).length > 0;
  if (!sale && !sold && !some) return null;
  return h(
    'div',
    { class: 'plan-sale' },
    sale
      ? h(
          'div',
          { class: 'alert warn small', role: 'status' },
          `Verkauf läuft: ${sale.parts.filter((part) => part.state === 'done').length} von ${sale.parts.length} Token sind verkauft.`,
          h(
            'button',
            {
              type: 'button',
              class: 'small-button secondary',
              onclick: () =>
                hooks.confirm('Verkauf beenden?', 'Was schon verkauft ist, bleibt verkauft. Der Rest bleibt im Wallet und zählt weiter zum Sparplan.', 'Beenden', () => {
                  if (!hooks.runner.endSale(bot.id)) hooks.toast('Gerade wird etwas gesendet. Versuch es gleich noch einmal.', true);
                }),
            },
            'Beenden',
          ),
        )
      : null,
    sold
      ? h('p', { class: 'small' }, `Bisher verkauft für ${dollarText(sold.usd)}`, Math.abs(sold.gainUsd) >= 0.005 ? h('strong', { class: sold.gainUsd > 0 ? 'up' : 'down' }, ` (${signed(sold.gainUsd, dollarText(Math.abs(sold.gainUsd)))})`) : null, '.')
      : null,
    some && !sale
      ? h('button', { type: 'button', class: 'secondary plan-sell', disabled: hooks.runner.halted, onclick: () => saleDialog(bot, state, hooks) }, icon('swap'), bot.basket ? 'Korb verkaufen' : 'Verkaufen')
      : null,
  );
}
