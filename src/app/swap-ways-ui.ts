// The ways of a swap as a list to choose from: what each brings, how far it is behind the best one, its gas, what a hook
// costs there, and why a way does not go. In the swap form, in the sheets that swap on the way (a position paid with
// another token), after a swap that failed, and on Solana.
import { MAX_HOOK_SWAP_COST_PIPS, pipsText } from '../uniswap-v4.ts';
import { type Child, append, clear, h, money, percent } from './dom.ts';
import { type Brings, type SwapPlan, gapText, isTrap, lostPercent, saleWarning } from './trader.ts';
import { formatAmount } from './wallet-home.ts';

/** One way as the list writes it. */
export interface WayLine {
  /** The same way has the same id in the next offer. */
  id: string;
  label: string;
  /** What it brings, written out; undefined: it does not go, `facts` say why. */
  out?: string;
  /** Small, under the name: how it compares, its gas. */
  facts: string[];
  /** To be seen before it is chosen. */
  warnings: string[];
  /** The way the app takes by itself. */
  best: boolean;
  chosen: boolean;
}

/** More ways than this wait behind a tap, so that the button under them stays in sight (the chosen one never waits). */
const SHOWN = 3;

/** The ways of a plan for the list, in the order of the plan. `failed`: the way that was just tried in vain. */
export function wayLines(plan: Pick<SwapPlan, 'quotes' | 'nativeOut' | 'tokenOut' | 'usdOut'>, failed?: string): WayLine[] {
  const { quotes, usdOut } = plan;
  const decimals = plan.nativeOut ? 18 : plan.tokenOut.decimals;
  const best = quotes.find((quote) => quote.best);
  const weighed = quotes.every((quote) => quote.amountOut === undefined || quote.net !== undefined);
  return quotes.map((quote): WayLine => {
    const { id, label, amountOut, gasUsd, hookPips, tried } = quote;
    if (amountOut === undefined) return { id, label, facts: [quote.error ?? 'kein Angebot'], warnings: [], best: false, chosen: false };
    const dear = hookPips !== undefined && hookPips > MAX_HOOK_SWAP_COST_PIPS;
    const facts = [
      best && quote !== best ? behindBest(quote, best, weighed, decimals, usdOut) : '',
      gasUsd !== undefined ? `Gas ${money(gasUsd)}` : '',
      hookPips !== undefined && !dear ? `Hook: ein Tausch kostet ${pipsText(hookPips)}` : '',
      tried ? 'geprobt' : '',
    ];
    const warnings = [
      id === failed ? 'eben gescheitert' : '',
      dear ? `Hook: ein Tausch kostet ${pipsText(hookPips)}` : '',
      quote.doubt ? 'in der Probe gescheitert' : '',
      quote.sale?.kind === 'fails' ? (quote.sale.sure ? 'danach nicht wieder verkäuflich' : 'gleich danach nicht wieder verkäuflich') : '',
      quote.sale?.kind === 'sells' && isTrap(quote.sale) ? `beim Verkauf wären ${lostPercent(quote.sale.back)} % weg` : '',
    ];
    return { id, label, out: formatAmount(amountOut, decimals), facts: facts.filter(Boolean), warnings: warnings.filter(Boolean), best: quote.best && id !== failed, chosen: quote.chosen };
  });
}

/** "0,43 $ weniger (1,4 %)": in dollars and as a share, so that it says something for small and for large amounts. */
export function behindBest(quote: Brings, best: Brings, weighed: boolean, decimals: number, usdOut: number | undefined): string {
  const gap = gapText(quote, best, weighed, decimals, usdOut);
  if (usdOut === undefined || gap === 'gleich viel') return gap;
  const ours = Number(weighed ? quote.net : quote.amountOut);
  const theirs = Number(weighed ? best.net : best.amountOut);
  return theirs > 0 ? `${gap} (${percent((Math.abs(theirs - ours) / theirs) * 100)})` : gap;
}

export interface WaysOptions {
  /** What the amounts are ("WETH"), over their column. */
  symbol: string;
  pick(id: string): void;
  /** A section that folds and remembers whether it is open. */
  fold(key: string, summary: string, ...rows: HTMLElement[]): HTMLElement;
}

/** (each list has its own group of buttons: a sheet lies over the page with another one) */
let lists = 0;

/** The list. A tap on a way takes it; what does not go stands at the end, with the reason. */
export function waysList(lines: readonly WayLine[], { symbol, pick, fold }: WaysOptions): HTMLElement {
  const name = `swap-way-${++lists}`;
  const goes = lines.filter((line) => line.out !== undefined);
  const row = (line: WayLine): HTMLElement => {
    const { id, label, out, facts, warnings, best, chosen } = line;
    const words: Child[] = [
      h('span', { class: 'swap-way-name' }, label, best ? h('span', { class: 'badge ok' }, 'bester Weg') : null),
      out !== undefined ? h('span', { class: 'swap-way-out' }, out) : null,
      facts.length ? h('span', { class: 'swap-way-facts' }, facts.join(' · ')) : null,
      ...warnings.map((warning) => h('span', { class: 'swap-way-warning' }, `⚠ ${warning}`)),
    ];
    if (out === undefined) return h('div', { class: 'swap-way failed', 'data-id': id }, ...words);
    // (nothing to choose where only one goes and the app took it; one it does not take by itself wants a tap)
    const button = goes.length > 1 || !chosen ? h('input', { type: 'radio', name, value: id, checked: chosen, onchange: () => pick(id) }) : null;
    return h('label', { class: `swap-way${best ? ' best' : ''}${chosen ? ' chosen' : ''}${button ? '' : ' only'}`, 'data-id': id }, button, ...words);
  };
  const first = goes.length <= SHOWN + 1 ? goes : goes.filter((line, index) => index < SHOWN || line.chosen);
  const more = goes.filter((line) => !first.includes(line));
  const refused = lines.filter((line) => line.out === undefined);
  return h(
    'div',
    { class: 'swap-ways' },
    h('div', { class: 'swap-ways-head' }, h('span', {}, goes.length > 1 || goes.some(({ chosen }) => !chosen) ? 'Weg wählen' : 'Weg'), h('span', {}, symbol)),
    h(
      'div',
      { role: 'radiogroup', 'aria-label': 'Weg des Tauschs' },
      ...first.map(row),
      more.length ? fold('swap-ways-more', `${more.length} weitere Wege`, ...more.map(row)) : null,
    ),
    refused.length ? fold('swap-ways-refused', refused.length === 1 ? 'Ein Weg geht gerade nicht' : `${refused.length} Wege gehen gerade nicht`, ...refused.map(row)) : null,
  );
}

/** What the sheet of a swap needs to change its way. */
export interface ChoiceHooks {
  /** The same swap by another way. */
  choose(plan: SwapPlan, id: string): Promise<SwapPlan>;
  /** The same swap with the numbers of now. */
  renew(plan: SwapPlan): Promise<SwapPlan>;
  errorText(error: unknown): string;
  fold: WaysOptions['fold'];
  /** Said under the numbers of the way chosen (what is known of the token bought, the tax). */
  notes(plan: SwapPlan): Child[];
}

/** What a sheet shows is asked for anew after this time: the least it promises is from then. */
const SHOWN_MS = 60_000;
/** Said when the app takes none of the ways by itself and nobody has chosen one yet. */
export const NO_WAY_CHOSEN = 'Von selbst nimmt die App hier keinen Weg. Lies die Hinweise und tippe einen an.';

/**
 * The swap in a sheet: what it costs and brings, with its ways to choose from. The sheet's button takes what `taken` gives.
 */
export class SwapChoice {
  readonly element = h('div', { class: 'swap-choice' });
  /** The swap on the screen (undefined: its ways are still being worked out). */
  private shown?: SwapPlan;
  private shownAt = 0;
  /** What is on the screen is about to change: nothing to take until then. */
  private waiting = false;
  private turn = 0;
  private readonly message = h('p', { class: 'error small swap-choice-message', role: 'alert' });

  /** `list`: the ways can be chosen here (the swap form has its own list). `failed`: the way that was just tried in vain. */
  constructor(
    plan: SwapPlan | Promise<SwapPlan>,
    private readonly hooks: ChoiceHooks,
    private readonly options: { list: boolean; failed?: string },
  ) {
    if (plan instanceof Promise) {
      this.element.appendChild(h('p', { class: 'small muted', role: 'status' }, 'Rechne die Wege neu …'));
      this.await(plan, '');
    } else {
      this.show(plan);
    }
  }

  /** The swap to send; undefined after saying what is missing. */
  taken(): SwapPlan | undefined {
    if (this.waiting) {
      this.say('Einen Moment, die App rechnet noch.');
      return undefined;
    }
    const plan = this.shown;
    if (!plan) return undefined;
    if (plan.mustChoose) {
      this.say('Tippe erst einen Weg an.');
      return undefined;
    }
    if (Date.now() - this.shownAt > SHOWN_MS) {
      this.say('Das Angebot ist älter als eine Minute, die App rechnet neu …');
      this.await(this.hooks.renew(plan), 'Neu gerechnet, denn das Angebot war älter als eine Minute. Passt es noch, tippe noch einmal.');
      return undefined;
    }
    return plan;
  }

  say(text: string): void {
    this.message.textContent = text;
    if (!this.message.isConnected) this.element.appendChild(this.message);
  }

  private show(plan: SwapPlan): void {
    this.shown = plan;
    this.shownAt = Date.now();
    clear(this.element);
    append(this.element, [
      ...planLines(plan).map((line, index) => h('p', { class: index === 0 ? 'big' : 'small break' }, line)),
      this.options.list ? waysList(wayLines(plan, this.options.failed), { symbol: plan.symbolOut, pick: (id) => this.await(this.hooks.choose(plan, id), ''), fold: this.hooks.fold }) : null,
      ...planWarnings(plan).map((warning) => h('p', { class: 'warning small' }, `⚠ ${warning}`)),
      ...this.hooks.notes(plan),
      this.message,
    ]);
  }

  /** The next plan of this sheet; an older answer never overwrites a newer one. */
  private await(next: Promise<SwapPlan>, then: string): void {
    const mine = ++this.turn;
    this.waiting = true;
    next.then(
      (plan) => {
        if (mine !== this.turn) return;
        this.waiting = false;
        this.show(plan);
        this.say(then);
      },
      (error: unknown) => {
        if (mine !== this.turn) return;
        this.waiting = false;
        if (this.shown) this.show(this.shown);
        else clear(this.element);
        this.say(this.hooks.errorText(error));
      },
    );
  }
}

/** What a swap costs and brings, for a sheet: without the line that names the other ways (the list does). */
export function planLines(plan: SwapPlan): string[] {
  // (nothing is chosen: the numbers of a way nobody took say nothing)
  return plan.mustChoose ? plan.lines.slice(0, 1) : plan.lines.filter((line) => line !== plan.compared);
}

/** What to be careful about with the way chosen, or that one has to be chosen first: a token nobody can sell again is said at once. */
export function planWarnings(plan: SwapPlan): string[] {
  if (!plan.mustChoose) return plan.warnings;
  const goes = plan.quotes.filter((quote) => quote.amountOut !== undefined);
  const trap = goes.every((quote) => isTrap(quote.sale)) ? goes[0]?.sale : undefined;
  const warning = trap && saleWarning(trap, plan.symbolOut);
  return [...(warning ? [warning] : []), NO_WAY_CHOSEN];
}
