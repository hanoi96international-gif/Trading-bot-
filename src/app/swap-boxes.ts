// The two boxes of a swap, one look for every form of the tab "Swap": what is paid above (amount and token), what comes
// below, the button between them turns the swap round.
import { typedValue } from '../numbers.ts';
import { type Child, h, money } from './dom.ts';
import { icon } from './icons.ts';

export interface SwapToken {
  symbol: string;
  avatar: Child;
  /** The choice of the token: it lies unseen over the pill. */
  select: HTMLElement;
}

export interface SwapBoxes {
  pay: SwapToken & { input: HTMLInputElement; balance?: string; max: () => void; place: Child; /** Dollars of one token. */ price?: number };
  get: SwapToken & { /** Beside "Du bekommst". */ side: string; /** What the offer brings, once there is one. */ amount?: string; usd?: number };
  /** Turns the swap round; undefined where the wallet has nothing of the other token. */
  turn?: () => void;
}

const pill = (token: SwapToken): HTMLElement =>
  h('span', { class: 'swap-token' }, h('span', { class: 'swap-token-logo' }, token.avatar), h('span', { class: 'swap-token-symbol' }, token.symbol), icon('unfold'), token.select);

/** The amount one gets, in letters small enough that all its digits fit beside the token. */
export function showOut(out: HTMLElement, text: string, quoted: boolean): void {
  out.textContent = text;
  out.classList.toggle('quoted', quoted);
  out.classList.toggle('long', quoted && text.length > 8 && text.length <= 12);
  out.classList.toggle('longer', quoted && text.length > 12);
}

export function swapBoxes({ pay, get, turn }: SwapBoxes): { parts: HTMLElement[]; /** The offer no longer fits what is typed. */ forget: () => void } {
  const worth = h('span', { class: 'swap-usd' });
  const showWorth = () => {
    const amount = typedValue(pay.input.value);
    worth.textContent = amount && pay.price !== undefined ? `≈ ${money(amount * pay.price)}` : '';
  };
  pay.input.classList.add('swap-amount');
  pay.input.addEventListener('input', showWorth);
  showWorth();
  const out = h('div', { class: 'swap-out', 'aria-label': 'Du bekommst', role: 'status' });
  showOut(out, get.amount ?? '0', get.amount !== undefined);
  const outUsd = h('span', { class: 'swap-usd swap-out-usd' }, get.usd !== undefined ? `≈ ${money(get.usd)}` : '');
  return {
    parts: [
      h(
        'div',
        { class: 'swap-box pay' },
        h(
          'div',
          { class: 'swap-box-head' },
          h('span', {}, 'Du zahlst'),
          h(
            'span',
            { class: 'swap-box-side' },
            pay.balance !== undefined ? h('span', { class: 'swap-balance' }, `Guthaben ${pay.balance}`) : null,
            h('button', { type: 'button', class: 'swap-max', onclick: pay.max }, 'Max'),
          ),
        ),
        h('div', { class: 'swap-box-main' }, pay.input, pill(pay)),
        h('div', { class: 'swap-box-foot' }, worth, h('span', { class: 'swap-chain' }, pay.place)),
      ),
      h(
        'div',
        { class: 'swap-flip-row' },
        h('button', { type: 'button', class: 'swap-flip', 'aria-label': 'Richtung umdrehen', title: 'Richtung umdrehen', disabled: !turn, onclick: () => turn?.() }, icon('sort')),
      ),
      h(
        'div',
        { class: 'swap-box get' },
        h('div', { class: 'swap-box-head' }, h('span', {}, 'Du bekommst'), h('span', { class: 'swap-box-side muted' }, get.side)),
        h('div', { class: 'swap-box-main' }, out, pill(get)),
        h('div', { class: 'swap-box-foot' }, outUsd),
      ),
    ],
    forget: () => {
      showOut(out, '0', false);
      outUsd.textContent = '';
    },
  };
}
