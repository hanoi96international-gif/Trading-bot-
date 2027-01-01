// What a swap costs in a Uniswap V4 pool with a hook, said before money goes in and so that it cannot be missed: a
// coloured box with the number large, on the pool's card, on top of "Im Bot anlegen" and in the last question. The same
// for a token on Solana that keeps a part of every transfer.
import { isBrokenDollar, isDoubtfulDollar } from '../currencies.ts';
import { type FalseDollar, type FinderPool, MAX_TRANSFER_FEE_BPS, type TransferFeeNote, transferFeeRefuses } from '../pools.ts';
import { type HookFee, hookFeeLines, pipsText } from '../uniswap-v4.ts';
import type { PoolDoubt } from '../pool-health.ts';
import type { CreatePlan } from './trader.ts';
import { type VaultCost, costEarnedIn, roundTrip, vaultCostText } from './vault-trader.ts';
import { formatUnits } from 'ethers';
import { h, money } from './dom.ts';

/** The box of a dialog: the number, who gets it, and `extra` (what it means for this deposit). */
export function hookFeeBox(fee: HookFee, extra?: string): HTMLElement {
  return h(
    'div',
    { class: `hook-fee${fee.hookPips > 0 ? '' : ' plain'}`, role: 'note' },
    h(
      'div',
      { class: 'hook-fee-head' },
      h('span', { class: 'hook-fee-number' }, pipsText(fee.totalPips)),
      h('strong', {}, fee.hookPips > 0 ? 'Gebühr je Tausch, mit Hook' : 'Gebühr je Tausch, setzt ein Hook'),
    ),
    ...(fee.hookPips > 0 ? [splitBar(fee)] : []),
    ...hookFeeLines(fee).map((line) => h('p', { class: 'small' }, line)),
    extra ? h('p', { class: 'hook-fee-extra' }, extra) : null,
  );
}

/** One line of a card: "1 % je Tausch · 0,7 % behält der Hook". */
export function hookFeeStrip(fee: HookFee): HTMLElement {
  return h(
    'div',
    { class: `hook-fee strip${fee.hookPips > 0 ? '' : ' plain'}`, role: 'note' },
    h('strong', {}, `${pipsText(fee.totalPips)} je Tausch`),
    h('span', {}, fee.hookPips > 0 ? `${pipsText(fee.hookPips)} behält der Hook, ${pipsText(fee.lpPips)} die Einzahler` : 'die Gebühr setzt ein Hook'),
  );
}

function splitBar(fee: HookFee): HTMLElement {
  const share = (pips: number) => `${Math.max(2, (100 * pips) / fee.totalPips)}%`;
  const lp = h('span', { class: 'lp' });
  lp.style.width = share(fee.lpPips);
  const hook = h('span', { class: 'taken' });
  hook.style.width = share(fee.hookPips);
  return h('div', { class: 'hook-fee-bar', 'aria-hidden': 'true' }, lp, hook);
}

/** What the swap to the ratio costs in this pool, for the last question before a new position. */
export function hookFeeOfPlan(plan: CreatePlan): string | undefined {
  const fee = plan.info.hook;
  if (!fee) return undefined;
  if (!plan.swap) return 'Beim Anlegen ist kein Tausch nötig: Jetzt kostet dich das nichts. Bei einem Rebalance schon.';
  const token = plan.swap.zeroForOne ? plan.info.token0 : plan.info.token1;
  const usd = plan.swap.zeroForOne ? plan.info.usd0 : plan.info.usd1;
  const amount = Number(formatUnits(plan.swap.amountIn, token.decimals));
  const cost = (amount * fee.totalPips) / 1_000_000;
  const text = usd !== undefined ? money(cost * usd) : `${cost.toLocaleString('de-DE', { maximumSignificantDigits: 3 })} ${token.symbol}`;
  return `Der Tausch beim Anlegen kostet dich etwa ${text}, jeder Rebalance ungefähr noch einmal so viel.`;
}

/** The box of a deposit into a vault that keeps a part of the money: how much, and how long the yield works for it. */
export function vaultCostBox(cost: VaultCost, apy?: number): HTMLElement {
  const wait = costEarnedIn(cost, apy);
  return h(
    'div',
    { class: 'hook-fee vault-cost', role: 'note' },
    h('div', { class: 'hook-fee-head' }, h('span', { class: 'hook-fee-number' }, pipsText(Math.round(roundTrip(cost) * 1_000_000))), h('strong', {}, 'Kosten, einmal rein und wieder raus')),
    h('p', { class: 'small' }, `Der Vault behält ${vaultCostText(cost)}.`),
    wait ? h('p', { class: 'hook-fee-extra' }, `Beim jetzigen APY ist das erst nach ${wait} wieder verdient.`) : null,
  );
}

/** The box of a dialog for a token that keeps a part of every transfer. */
export function transferFeeBox(fee: TransferFeeNote): HTMLElement {
  const part = pipsText(fee.bps * 100);
  return h(
    'div',
    { class: 'hook-fee', role: 'note' },
    h('div', { class: 'hook-fee-head' }, h('span', { class: 'hook-fee-number' }, part), h('strong', {}, `Gebühr bei jeder Bewegung von ${fee.symbol}`)),
    h('p', { class: 'small' }, `Das behält der Herausgeber des Tokens, nicht der Pool: beim Einzahlen, beim Auszahlen und bei jedem Tausch. Er kann die Gebühr ändern; über 3 % zahlt die App nicht mehr ein.`),
    h(
      'p',
      { class: 'hook-fee-extra' },
      `Einmal anlegen kostet dich etwa ${pipsText(fee.bps * 100)} des Einsatzes, jeder Rebalance etwa ${pipsText(fee.bps * 150)} (die Hälfte der Position in ${fee.symbol}: raus, tauschen, wieder rein).`,
    ),
  );
}

/** One line of a card: "0,5 % je Bewegung · behält der Herausgeber von QUANTUM"; `refusal`: why the app stays out. */
export function transferFeeStrip(fee: TransferFeeNote, refusal = ''): HTMLElement {
  return h(
    'div',
    { class: 'hook-fee strip', role: 'note' },
    h('strong', {}, `${pipsText(fee.bps * 100)} je Bewegung`),
    h('span', {}, `behält der Herausgeber von ${fee.symbol}${refusal}`),
  );
}

/** What speaks against a pool's price, in a form before money goes in: an alarm, or where nobody could speak a plain note. */
export function doubtLine({ warning, alone }: Pick<PoolDoubt, 'warning' | 'alone'>): HTMLElement {
  return alone ? h('p', { class: 'small muted pool-alone' }, warning) : h('p', { class: 'small warning' }, `⚠ ${warning}`);
}

/**
 * Tokens nobody has checked, said before money goes in: on Solana dozens of pools hold a "BTC", "USDT" or "MONERO" that
 * is none; on the EVM chains a token with a famous name, or that of a stock, that no list of the app has (`strangers`).
 */
export function uncheckedText(symbols: readonly string[], onSolana: boolean): string {
  const names = symbols.join(' und ');
  const several = symbols.length > 1;
  const why = onSolana ? `${several ? 'sind' : 'ist'} bei Jupiter nicht geprüft` : `${several ? 'stehen' : 'steht'} in keiner Token-Liste der App`;
  return `${names} ${why}: Fälschungen tragen oft den Namen eines bekannten Coins oder einer Aktie.`;
}

/** The tokens among these that call themselves a dollar and are none (isDoubtfulDollar), by the names the caller has for them. */
export const falseDollars = (chainId: string, tokens: readonly string[], names: readonly string[]): FalseDollar[] =>
  tokens.flatMap((token, index) => (isDoubtfulDollar(chainId, token) ? [{ symbol: names[index] || 'Einer der Token', broken: isBrokenDollar(chainId, token) }] : []));

/**
 * Said before such a coin is bought or money goes into its pool: its own pools name the price, and nearly all a source
 * counts there can be the coin itself (USAD on Base on 31.12.2026: 51 million of it against 320 USDT).
 */
export const falseDollarText = ({ symbol, broken }: FalseDollar): string =>
  broken ? `${symbol} hat seinen Dollarwert verloren und ist weniger wert, als der Name sagt.` : `${symbol} nennt sich Dollar, aber niemand Bekanntes steht dafür ein: Der Coin kann wertlos sein.`;

/** What a pool's card says besides its fee: a hook's part, a token's transfer fee, tokens nobody has checked, dollars that are none. */
export function feeStrips(pool: Pick<FinderPool, 'hook' | 'transferFee' | 'solana' | 'unchecked' | 'falseDollars'>): (HTMLElement | null)[] {
  const refusal = !transferFeeRefuses(pool)
    ? ''
    : pool.transferFee!.bps > MAX_TRANSFER_FEE_BPS
      ? '. Über 3\u00a0% zahlt die App nicht ein'
      : '. Bei Meteora zahlt die App solche Token nicht ein';
  return [
    pool.hook ? hookFeeStrip(pool.hook) : null,
    pool.transferFee ? transferFeeStrip(pool.transferFee, refusal) : null,
    pool.unchecked?.length ? h('p', { class: 'small warning pool-note pool-unchecked' }, uncheckedText(pool.unchecked, pool.solana !== undefined)) : null,
    ...(pool.falseDollars ?? []).map((coin) => h('p', { class: 'small warning pool-note pool-false-dollar' }, falseDollarText(coin))),
  ];
}
