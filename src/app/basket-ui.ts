// The basket of a savings plan in the bot's form and on its card: any funds, shares, metals and coins of the chain,
// equal shares or the user's own, what a buy of all of them costs, and how the basket stands against its shares.
import { BASKET_MAX_PARTS, type BasketPart, basketProblem, basketStand, evenWeight, weightSum } from '../basket.ts';
import { readable } from '../readable.ts';
import type { BasketHolding, BasketRun, DcaBot } from '../bots.ts';
import { SOLANA_CHAIN, dollarText, tokenLabel } from '../bots.ts';
import { BUY_KIND_NAMES, type BuyableToken, usMarketOpen } from '../buyable.ts';
import type { BuyProbe } from './bot-runner.ts';
import { assetNotes, buyAvatar, buySearch } from './buy-choice-ui.ts';
import { type Child, clear, dollarMoney as money, glue, h, num, parseNumber } from './dom.ts';
import { hookFeeStrip, transferFeeStrip } from './hook-fee-ui.ts';
import { icon } from './icons.ts';

/** Colours of the parts in the bar and the dots of the list, in their order. */
const COLOURS = 12;
const PROBE_WAIT_MS = 900;
const SOLANA_BREATH_MS = 1_200;
/** Up to this part of the money a buy counts as cheap (percent). */
const CHEAP_PERCENT = 1;

interface Entry {
  token: string;
  symbol: string;
  weight: number;
}

export interface BasketEditor {
  element: HTMLElement;
  parts(): BasketPart[];
  even(): boolean;
  hold(): boolean;
  /** The amount, the token to pay with or the limits changed: amounts and costs are worked out again. */
  refresh(): void;
  /** Another chain: funds and shares that trade there stay in the basket, the others leave it. */
  moveTo(place: (token: string) => { token: string; symbol: string } | undefined): void;
  add(token: string, symbol: string): void;
}

export interface BasketEditorHooks {
  tokens(): readonly BuyableToken[];
  /** Coins found by a service beyond that list (Solana). */
  more?(term: string): Promise<BuyableToken[]> | undefined;
  chain(): { id: string; name: string };
  labels: Record<string, string>;
  /** What the plan pays with, its symbol, and the money of one buy (whole tokens, cut to the limit per action). */
  pay(): { token: string; symbol: string; amount: number };
  probe(token: string, amount: number): Promise<BuyProbe>;
  /** When the first buy comes. */
  startsAt(): number;
}

export function basketEditor(start: Pick<DcaBot, 'basket' | 'basketEven' | 'basketHold'> | undefined, hooks: BasketEditorHooks): BasketEditor {
  const entries: Entry[] = (start?.basket ?? []).map((part) => ({ token: part.token, symbol: hooks.labels[part.token.toLowerCase()] ?? `${part.token.slice(0, 6)}…`, weight: part.weight }));
  let even = start?.basketEven ?? true;
  const holdSwitch = h('input', { type: 'checkbox', checked: start?.basketHold ?? false, 'aria-label': 'Aufteilung halten' });
  const list = h('div', { class: 'basket-list' });
  const sum = h('div', { class: 'basket-sum', role: 'status' });
  const cost = h('div', { class: 'basket-cost-holder' });
  const hours = h('div', {});
  const costs = new Map<string, HTMLElement>();
  /** Tokens put in from a search beyond the list: their names and logos. */
  const picked = new Map<string, BuyableToken>();
  const ways = h('div', { class: 'segmented basket-split' });
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const spread = () => {
    if (even) for (const entry of entries) entry.weight = evenWeight(entries.length);
  };

  const drawWays = () => {
    clear(ways);
    for (const [value, text] of [[true, 'Gleichmäßig'], [false, 'Eigene Aufteilung']] as const) {
      const button = h('button', { type: 'button', class: even === value ? 'active' : '', 'aria-pressed': String(even === value) }, text);
      button.addEventListener('click', () => {
        if (even === value) return;
        even = value;
        // own shares start from whole numbers that make 100
        if (!even) roundUp();
        spread();
        drawWays();
        draw();
        refresh();
      });
      ways.appendChild(button);
    }
  };
  const roundUp = () => {
    const total = weightSum(entries);
    let left = 100;
    entries.forEach((entry, index) => {
      entry.weight = index === entries.length - 1 ? Math.max(0, left) : Math.max(1, Math.round(total > 0 ? (entry.weight / total) * 100 : 100 / entries.length));
      left -= entry.weight;
    });
  };
  const drawSum = () => {
    clear(sum);
    if (!entries.length) return;
    const total = weightSum(entries);
    const problem = basketProblem(entries.map(({ token, weight }) => ({ token, weight })), hooks.pay().token);
    sum.classList.toggle('warning', problem !== undefined);
    sum.append(h('span', { class: 'small' }, problem ?? (even ? `${entries.length} Token zu je ${num(evenWeight(entries.length), 1)} %` : 'Zusammen 100 %')));
    if (!even && Math.abs(total - 100) > 0.2) {
      const fix = h('button', { type: 'button', class: 'link' }, 'Auf 100 % bringen');
      fix.addEventListener('click', () => {
        roundUp();
        draw();
        refresh();
      });
      sum.append(fix);
    }
  };
  const amountOf = (entry: Entry): string => {
    const { amount, symbol } = hooks.pay();
    const total = weightSum(entries);
    return amount > 0 && total > 0 ? `${num((amount * entry.weight) / total, 2)} ${symbol}` : '';
  };
  const draw = () => {
    clear(list);
    costs.clear();
    const known = hooks.tokens();
    if (!entries.length) list.append(h('p', { class: 'small muted' }, 'Noch leer. Such unten aus, was hinein soll: ETFs, Aktien, Edelmetalle, Rohstoffe, Körbe oder Krypto, auch gemischt.'));
    entries.forEach((entry, index) => {
      const found = known.find((token) => same(token.address, entry.token)) ?? picked.get(entry.token);
      const share = h('input', { type: 'text', inputmode: 'decimal', value: num(entry.weight, 1), 'aria-label': `Anteil ${entry.symbol} in Prozent`, autocomplete: 'off', disabled: even });
      const amount = h('span', { class: 'small muted basket-amount' }, amountOf(entry));
      share.addEventListener('input', () => {
        const value = parseNumber(share.value);
        entry.weight = Number.isFinite(value) && value > 0 ? value : 0;
        drawSum();
        [...list.querySelectorAll('.basket-amount')].forEach((node, at) => (node.textContent = entries[at] ? amountOf(entries[at]!) : ''));
        refresh();
      });
      const price = h('span', { class: 'small muted basket-row-cost' });
      costs.set(entry.token.toLowerCase(), price);
      const remove = h('button', { type: 'button', class: 'icon-button basket-remove', 'aria-label': `${entry.symbol} aus dem Korb nehmen` }, icon('close'));
      remove.addEventListener('click', () => {
        entries.splice(index, 1);
        spread();
        draw();
        refresh();
      });
      list.append(
        h(
          'div',
          { class: 'basket-row' },
          h('span', { class: `basket-colour c${index % COLOURS}`, 'aria-hidden': 'true' }),
          found ? buyAvatar(found) : null,
          h('span', { class: 'basket-name' }, h('strong', {}, entry.symbol), h('span', { class: 'small muted' }, found ? `${BUY_KIND_NAMES[found.kind]} · ${found.name}` : ''), amount, price),
          h('label', { class: 'basket-share' }, share, h('span', {}, '%')),
          remove,
        ),
        // leverage and what to know of its issuer, right under the token
        ...assetNotes(found?.asset),
      );
    });
    drawSum();
  };

  const add = (token: string, symbol: string) => {
    if (entries.some((entry) => same(entry.token, token)) || entries.length >= BASKET_MAX_PARTS) return;
    hooks.labels[token.toLowerCase()] = symbol;
    entries.push({ token, symbol, weight: even || !entries.length ? evenWeight(entries.length + 1) : 0 });
    spread();
    draw();
    refresh();
  };
  const search = buySearch(
    () => hooks.tokens().filter((token) => !same(token.address, hooks.pay().token)),
    () => hooks.chain().name,
    (token) => {
      picked.set(token.address, token);
      const at = entries.findIndex((entry) => same(entry.token, token.address));
      if (at < 0) return add(token.address, token.symbol);
      entries.splice(at, 1);
      spread();
      draw();
      refresh();
    },
    { has: (address) => entries.some((entry) => same(entry.token, address)), title: 'ETF, Aktie, Metall oder Krypto hinzufügen' },
    hooks.more && ((term) => hooks.more!(term)),
  );

  // what a buy of the whole basket costs: each part asked for on its own, one after the other
  let asked = 0;
  let last = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    const { token, amount, symbol } = hooks.pay();
    drawSum();
    // shares and funds trade closest to their real price while New York is open
    const listed = hooks.tokens().filter((known) => (known.asset?.ticker !== undefined || known.traders?.hours) && entries.some((entry) => same(entry.token, known.address)));
    clear(hours);
    if (listed.length && !usMarketOpen(hooks.startsAt())) hours.append(h('p', { class: 'small muted buy-hours' }, `Dieser Kauf fällt in eine Zeit, in der die Börse in New York zu ist: ${listed.map((known) => known.symbol).join(', ')} ${listed.length === 1 ? 'kann' : 'können'} dann vom echten Kurs abweichen${listed.some((known) => known.traders?.hours) ? ', oder die Händler verkaufen gerade nicht (er holt es nach)' : ''}. Am nächsten dran ist Montag bis Freitag von etwa 15:30 bis 22:00 Uhr deutscher Zeit: „Zu einem Termin“ legt die Uhrzeit fest.`));
    [...list.querySelectorAll('.basket-amount')].forEach((node, at) => (node.textContent = entries[at] ? amountOf(entries[at]!) : ''));
    const total = weightSum(entries);
    const question = [hooks.chain().id, token, amount, ...entries.map((entry) => `${entry.token}:${entry.weight}`)].join('|');
    if (question === last) return;
    last = question;
    const mine = ++asked;
    clearTimeout(timer);
    clear(cost);
    for (const node of costs.values()) node.textContent = '';
    if (!token || !(amount > 0) || entries.length < 2 || basketProblem(entries.map((entry) => ({ token: entry.token, weight: entry.weight })), token)) return;
    cost.append(h('p', { class: 'small muted buy-cost-wait' }, 'Prüfe, was ein Kauf des Korbs kostet …'));
    timer = setTimeout(async () => {
      let paid = 0;
      let lost = 0;
      const failed: string[] = [];
      // what a hook or the token itself keeps, and the deposit for new accounts: said as large as in a single buy
      const strips: Child[] = [];
      const notes = new Set<string>();
      for (const [index, entry] of [...entries].entries()) {
        const node = costs.get(entry.token.toLowerCase());
        // Jupiter answers about 60 requests a minute: one token after the other, with a breath between them
        if (index && hooks.chain().id === SOLANA_CHAIN) await new Promise((resolve) => setTimeout(resolve, SOLANA_BREATH_MS));
        if (mine !== asked) return;
        if (node) node.textContent = 'wird geprüft …';
        try {
          const probe = await hooks.probe(entry.token, (amount * entry.weight) / total);
          if (mine !== asked) return;
          if (probe.hook) strips.push(h('p', { class: 'small' }, h('strong', {}, entry.symbol)), hookFeeStrip(probe.hook));
          if (probe.transferFeeBps) strips.push(transferFeeStrip({ bps: probe.transferFeeBps, symbol: probe.symbolOut }));
          if (probe.note) notes.add(probe.note);
          const priced = probe.paidUsd !== undefined && probe.gotUsd !== undefined && probe.paidUsd > 0 && !probe.doubtful;
          const loss = priced ? Math.max(0, probe.paidUsd! - probe.gotUsd!) + (probe.gasUsd ?? 0) : 0;
          const percent = priced ? (loss / probe.paidUsd!) * 100 : undefined;
          const refused = priced && (((probe.paidUsd! - probe.gotUsd!) / probe.paidUsd!) * 100 > probe.maxLossPercent || probe.gasTooHigh);
          if (node) {
            node.textContent = percent === undefined ? 'Kein verlässlicher Kurs: kauft nur nach deiner Bestätigung' : refused ? `kostet ${num(percent, 1)} %: so kauft der Bot ihn nicht` : `kostet ${num(percent, percent < 1 ? 2 : 1)} %`;
            node.classList.toggle('warning', percent === undefined || refused || percent > CHEAP_PERCENT);
          }
          if (refused) failed.push(entry.symbol);
          else if (priced) {
            paid += probe.paidUsd!;
            lost += loss;
          }
        } catch (error) {
          if (mine !== asked) return;
          last = '';
          failed.push(entry.symbol);
          if (node) {
            node.textContent = readable((error as Error).message);
            node.classList.add('warning');
          }
        }
      }
      if (mine !== asked) return;
      clear(cost);
      const percent = paid > 0 ? (lost / paid) * 100 : undefined;
      cost.append(
        h(
          'div',
          { class: `buy-cost ${percent === undefined ? 'bad' : failed.length || percent > CHEAP_PERCENT ? 'warn' : 'good'}`, role: 'status' },
          h(
            'div',
            { class: 'buy-cost-head' },
            h('span', { class: 'buy-cost-number' }, percent === undefined ? '?' : `${num(percent, percent < 1 ? 2 : 1)}\u00a0%`),
            h('strong', {}, percent === undefined ? 'Der Korb lässt sich so gerade nicht kaufen' : `kostet jeder Kauf des Korbs, etwa ${money(lost)}`),
          ),
          h('p', { class: 'small' }, glue(`${entries.length} Tausche für zusammen ${num(amount, 2)} ${symbol}: Gebühren, Kurs und Netzwerkgebühr.`)),
          ...[...notes].map((note) => h('p', { class: 'small muted' }, glue(note))),
          ...strips,
          failed.length ? h('p', { class: 'small buy-cost-refused' }, `Gerade nicht so kaufbar: ${failed.join(', ')}. Diesen Teil versucht er dreimal, dann bleibt das Geld dafür im Wallet.`) : null,
        ),
      );
    }, PROBE_WAIT_MS);
  };

  drawWays();
  spread();
  draw();
  const element = h(
    'div',
    { class: 'basket-editor' },
    h('span', { class: 'bots-label' }, 'Korb'),
    ways,
    list,
    sum,
    search.element,
    h(
      'label',
      { class: 'switch basket-hold' },
      h('span', { class: 'big' }, 'Aufteilung halten', h('span', { class: 'switch-sub' }, 'Was zurückliegt, bekommt vom nächsten Kauf mehr. So bleiben die Anteile, ohne dass er etwas verkauft. Aus: Jeder Kauf wird gleich aufgeteilt.')),
      holdSwitch,
      h('span', { class: 'slider' }),
    ),
    hours,
    cost,
  );
  return {
    element,
    parts: () => entries.map(({ token, weight }) => ({ token, weight })),
    even: () => even,
    hold: () => holdSwitch.checked,
    refresh,
    moveTo: (place) => {
      const kept = entries.flatMap((entry) => {
        const at = place(entry.token);
        return at ? [{ ...entry, ...at }] : [];
      });
      entries.splice(0, entries.length, ...kept);
      for (const entry of entries) hooks.labels[entry.token.toLowerCase()] = entry.symbol;
      if (!even && entries.length) roundUp();
      spread();
      search.close();
      draw();
      refresh();
    },
    add,
  };
}

/** On the card: a bar of what the basket holds, and each token with its share now against the wanted one. */
export function basketBlock(bot: DcaBot, held: Readonly<Record<string, BasketHolding>> | undefined, run: BasketRun | undefined, sold = false): HTMLElement {
  const stand = basketStand(bot.basket!, (token) => {
    const part = held?.[token.toLowerCase()];
    if (!part || !(part.bought > 0)) return 0;
    return part.price === undefined ? undefined : part.bought * part.price;
  });
  const total = stand.reduce<number | undefined>((sum, part) => (sum === undefined || part.usd === undefined ? undefined : sum + part.usd), 0);
  const paid = Object.values(held ?? {}).reduce((sum, part) => sum + part.spentUsd, 0);
  const inBasket = new Set(bot.basket!.map((part) => part.token.toLowerCase()));
  const paidNow = Object.entries(held ?? {}).reduce((sum, [token, part]) => sum + (inBasket.has(token) ? part.spentUsd : 0), 0);
  const old = Object.keys(held ?? {}).filter((token) => !inBasket.has(token));
  const bar = h('div', { class: 'basket-bar', role: 'img', 'aria-label': 'Aufteilung des Korbs' });
  stand.forEach((part, index) => {
    const piece = h('span', { class: `c${index % COLOURS}` });
    piece.style.flexGrow = String(total ? (part.share ?? 0) : part.weight);
    bar.append(piece);
  });
  const rows: Child[] = stand.map((part, index) => {
    const open = run?.parts.find((entry) => entry.token.toLowerCase() === part.token.toLowerCase() && entry.state === 'open');
    return h(
      'li',
      {},
      h('span', { class: `basket-colour c${index % COLOURS}`, 'aria-hidden': 'true' }),
      h('span', { class: 'basket-name' }, h('strong', {}, tokenLabel(bot, part.token)), open ? h('span', { class: 'small warning' }, `Kauf offen${open.why ? `: ${open.why}` : ''}`) : null),
      h('span', { class: 'small basket-now' }, part.usd === undefined ? '–' : dollarText(part.usd)),
      h('span', { class: 'small muted basket-of' }, total ? `${num(part.share ?? 0, 1)} von ${num(part.weight, 1)} %` : `${num(part.weight, 1)} %`),
    );
  });
  const change = total !== undefined && paidNow > 0 ? total - paidNow : undefined;
  return h(
    'div',
    { class: 'basket-card' },
    h('span', { class: 'bots-label' }, 'Korb'),
    bar,
    h('ul', { class: 'basket-stand' }, ...rows),
    paid > 0
      ? h(
          'p',
          { class: 'small' },
          `Eingezahlt ${dollarText(paid)}${total !== undefined ? `, jetzt wert ${dollarText(total)}` : ''}`,
          change !== undefined && Math.abs(change) >= 0.005 ? h('strong', { class: change > 0 ? 'up' : 'down' }, ` (${change > 0 ? '+' : '−'}${dollarText(Math.abs(change))}, ${change > 0 ? '+' : '−'}${num(Math.abs((change / paidNow) * 100), Math.abs(change / paidNow) < 0.01 ? 2 : 1)} %)`) : null,
          '.',
          old.length ? h('span', { class: 'muted' }, ` Früher gekauft und nicht mehr im Korb: ${old.map((token) => tokenLabel(bot, token)).join(', ')} (nicht im Wert).`) : null,
        )
      : h('p', { class: 'small muted' }, `${sold ? 'Alles verkauft' : 'Noch nichts gekauft'}. Der Balken zeigt die gewünschte Aufteilung.`),
  );
}
