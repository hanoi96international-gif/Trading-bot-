// What a way of a swap would really bring: each is played at the chain before it is offered, and the one taken once more
// before anything is sent or paid (src/rehearsal.ts). A quote alone does not know it: tokens keep part of a transfer, a
// hook takes more than the quoter says or refuses the quoter but not the swap, and some let nobody sell again
// (notes/tausch/README.md). No answer is never "it fails".
import { Interface } from 'ethers';
import { PERMIT2 } from '../dexes.ts';
import { MULTICALL3 } from '../multicall.ts';
import { GAIN, type RehearsalStep, type StepResult, playAsWallet, refusalWords, rehearse, wordOf } from '../rehearsal.ts';
import type { RawCaller } from '../swap-quoter.ts';
import { sleep } from '../timers.ts';

/** One swap of a way, as the transaction the app would send. */
export interface TrialSwap {
  /** Undefined: the gas coin goes in (an aggregator), or comes out. */
  tokenIn?: string;
  tokenOut?: string;
  to: string;
  /** The router takes the token through Permit2 (Uniswap V4), else by itself. */
  permit2?: boolean;
  /** The transaction's data for an amount in and the least out; `settleFirst`: src/uniswap-v4.ts, V4SwapInput. */
  data(amountIn: bigint, minOut: bigint, settleFirst: boolean): string;
  minOut: bigint;
  /** The data can ask for another least (an aggregator's transaction is built already: false). */
  bends: boolean;
  /** A swap after the first one: about what it gets, or exactly this much instead of all the one before brought. */
  expected?: bigint;
  fixed?: bigint;
  /** This swap is known to need it (found by an earlier trial). */
  settleFirst?: boolean;
}

export interface Trial {
  /** The gas coin is turned into this token first. */
  wrap?: string;
  amountIn: bigint;
  swaps: readonly TrialSwap[];
}

export type TrialResult =
  | {
      kind: 'goes';
      /** What arrives in the wallet. */
      out: bigint;
      /** Gas of the swaps as transactions of their own, without the allowances. */
      gas: bigint;
      /** It goes only if the router is asked for less than was quoted: what arrives counts. */
      bent?: boolean;
      /** It goes only if the token is paid in first. */
      settleFirst?: boolean;
    }
  /** Checked twice (or by a way that is certain): the chain would refuse it. */
  | { kind: 'fails'; reason: string }
  /** It failed in the trial, but the node cannot play it as the wallet's own transaction to be sure. */
  | { kind: 'doubt'; reason: string }
  | { kind: 'unknown' };

export type SaleResult =
  /** The part of what was paid that a sale right after the purchase brings back; `later`: not at once, but an hour later. */
  | { kind: 'sells'; back: number; later?: boolean }
  | { kind: 'fails'; reason: string; sure: boolean }
  | { kind: 'unknown' };

const UNKNOWN = { kind: 'unknown' } as const;
/** No trial holds a quote up for longer. */
const PATIENCE_MS = 8_000;
/** So many ways that failed are played once more as the wallet's own transactions (a request each, or up to three). */
const MOST_CHECKED = 4;
/** Sending a transaction costs this much gas before its call begins (its data is on top). */
const TX_GAS = 26_000n;

const calls = new Interface([
  'function balanceOf(address) view returns (uint256)',
  'function approve(address spender, uint256 amount)',
  'function deposit() payable',
  'function getEthBalance(address) view returns (uint256)',
]);
const permit2 = new Interface(['function approve(address token, address spender, uint160 amount, uint48 expiration)']);
const FOREVER = 2n ** 48n - 1n;

/** How a trial is played: as it would be sent, with any least, or with the token paid in first and any least. */
type Manner = 'asked' | 'bent' | 'settled';

interface Played {
  /** As transactions one after the other: the gas of a step has all of it. */
  plain: boolean;
  steps: RehearsalStep[];
  /** Places in `steps`: what the wallet holds of the token paid, the gas coin made its wrapped form, … */
  held: number;
  wrap?: number;
  swaps: number[];
  /** … the allowances of each swap, and the balance of the token bought around the last one. */
  allowed: number[][];
  before: number;
  after: number;
}

/** `plain`: for transactions one after the other, where no step can take over what the one before brought. */
function stepsOf(trial: Trial, wallet: string, manner: Manner, plain = false): Played {
  const steps: RehearsalStep[] = [];
  const add = (step: RehearsalStep) => steps.push(step) - 1;
  const holds = (token: string | undefined) =>
    add(token ? { to: token, data: calls.encodeFunctionData('balanceOf', [wallet]) } : { to: MULTICALL3, data: calls.encodeFunctionData('getEthBalance', [wallet]) });
  const first = trial.swaps[0]!;
  const held = holds(trial.wrap ? undefined : first.tokenIn);
  const wrap = trial.wrap ? add({ to: trial.wrap, data: calls.encodeFunctionData('deposit'), value: trial.amountIn }) : undefined;
  const swaps: number[] = [];
  const allowed: number[][] = [];
  let before = 0;
  trial.swaps.forEach((swap, index) => {
    // what the swap before brought: known only when it is through
    const gains = index > 0 && swap.fixed === undefined && !plain;
    const amount = index === 0 ? trial.amountIn : (swap.fixed ?? (plain ? ((swap.expected ?? 0n) * 999n) / 1000n : GAIN));
    const gainOf = gains ? { gainOf: swap.tokenIn! } : {};
    const mine: number[] = [];
    if (swap.tokenIn) {
      const spender = swap.permit2 ? PERMIT2 : swap.to;
      // (some tokens take a new allowance only after the old one is gone, others refuse one of 0)
      add({ to: swap.tokenIn, data: calls.encodeFunctionData('approve', [spender, 0n]), soft: true });
      mine.push(add({ to: swap.tokenIn, data: calls.encodeFunctionData('approve', [spender, amount]), soft: true, ...gainOf }));
      if (swap.permit2) mine.push(add({ to: PERMIT2, data: permit2.encodeFunctionData('approve', [swap.tokenIn, swap.to, amount, FOREVER]), soft: true, ...gainOf }));
    }
    allowed.push(mine);
    if (index === trial.swaps.length - 1) before = holds(swap.tokenOut);
    const least = manner === 'asked' || !swap.bends ? swap.minOut : 0n;
    const settleFirst = swap.settleFirst === true || (manner === 'settled' && swap.permit2 === true);
    swaps.push(add({ to: swap.to, data: swap.data(amount, least, settleFirst), value: swap.tokenIn ? 0n : amount, ...gainOf }));
  });
  return { plain, steps, held, wrap, swaps, allowed, before, after: holds(trial.swaps[trial.swaps.length - 1]!.tokenOut) };
}

function judge(trial: Trial, played: Played, results: readonly StepResult[] | undefined): TrialResult {
  if (!results) return { kind: 'fails', reason: 'er braucht mehr Gas, als die Chain für eine Probe hergibt' };
  const held = wordOf(results[played.held]);
  // the node does not know the wallet's money (it is behind), or the coin could not be wrapped: that says nothing of the way
  if (held === undefined || held < trial.amountIn || (played.wrap !== undefined && !results[played.wrap]!.ok)) return UNKNOWN;
  let gas = 0n;
  for (const [index, at] of played.swaps.entries()) {
    const swap = results[at]!;
    if (!swap.ok) {
      const refused = played.allowed[index]!.map((step) => results[step]!).find((step) => !step.ok);
      return { kind: 'fails', reason: refused ? `der Token nimmt die Freigabe nicht an: ${refusalWords(refused.data)}` : refusalWords(swap.data) };
    }
    gas += played.plain ? swap.gas : swap.gas + TX_GAS;
  }
  const [before, after] = [wordOf(results[played.before]), wordOf(results[played.after])];
  if (before === undefined || after === undefined) return UNKNOWN;
  if (after <= before) return { kind: 'fails', reason: 'es käme nichts im Wallet an' };
  return { kind: 'goes', out: after - before, gas };
}

/** The manners left to try after a way failed as it would be sent. */
function otherManners(trial: Trial): Manner[] {
  return [...(trial.swaps.some((swap) => swap.bends && swap.minOut > 0n) ? ['bent' as const] : []), ...(trial.swaps.some((swap) => swap.permit2 && !swap.settleFirst) ? ['settled' as const] : [])];
}

const inManner = (result: TrialResult, manner: Manner): TrialResult =>
  result.kind === 'goes' && manner !== 'asked' ? { ...result, bent: true, ...(manner === 'settled' ? { settleFirst: true } : {}) } : result;

async function patient<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([work.catch(() => undefined), sleep(ms).then(() => undefined)]);
}

/** Can this provider ask the node what the trial needs? (Test doubles cannot.) */
const canAsk = (node: Partial<RawCaller>): node is RawCaller => typeof node.send === 'function';

/**
 * Plays each way from the state of now. `exact`: only as it would be sent (before it is). Every way gets an answer; one
 * the node owes counts as unknown.
 */
export async function tryWays(node: Partial<RawCaller>, wallet: string, trials: readonly Trial[], { exact = false, patienceMs = PATIENCE_MS } = {}): Promise<TrialResult[]> {
  const results: TrialResult[] = trials.map(() => UNKNOWN);
  if (!trials.length || !canAsk(node)) return results;
  const end = Date.now() + patienceMs;
  const left = () => Math.max(0, end - Date.now());
  const asked = trials.map((trial) => stepsOf(trial, wallet, 'asked'));
  const first = await patient(rehearse(node, wallet, asked.map(({ steps }) => steps)), left());
  if (!first) return results;
  trials.forEach((trial, index) => (results[index] = judge(trial, asked[index]!, first[index])));
  const failed = () => results.flatMap((result, index) => (result.kind === 'fails' ? [index] : []));
  if (!exact) {
    const again = failed().flatMap((index) => otherManners(trials[index]!).map((manner) => ({ index, manner, played: stepsOf(trials[index]!, wallet, manner) })));
    const second = again.length ? await patient(rehearse(node, wallet, again.map(({ played }) => played.steps)), left()) : undefined;
    again.forEach(({ index, manner, played }, at) => {
      const result = second && judge(trials[index]!, played, second[at]);
      if (result?.kind === 'goes' && results[index]!.kind === 'fails') results[index] = inManner(result, manner);
    });
  }
  // the trial gives the wallet a contract's code, and some tokens and hooks turn contracts away
  await Promise.all(
    failed().map(async (index, nth) => {
      const { reason } = results[index] as { reason: string };
      const trial = trials[index]!;
      let certain: TrialResult | undefined;
      for (const manner of nth < MOST_CHECKED ? (['asked', ...(exact ? [] : otherManners(trial))] as Manner[]) : []) {
        const plain = stepsOf(trial, wallet, manner, true);
        const blocks = await patient(playAsWallet(node, wallet, [plain.steps]), left());
        const result = blocks && judge(trial, plain, blocks[0]);
        if (!result || result.kind === 'unknown') break;
        certain = inManner(result, manner);
        if (certain.kind === 'goes') break;
      }
      results[index] = certain ?? { kind: 'doubt', reason };
    }),
  );
  return results;
}

/**
 * Could the wallet sell again what a way buys? `buy` as it goes, `bought` what arrived, `paid` what the way back should
 * return at best; `sell` the way back (its `minOut` is not looked at). Traps let everybody buy and nobody sell.
 */
export async function trySale(
  node: Partial<RawCaller>,
  wallet: string,
  { buy, bought, paid }: { buy: Trial; bought: bigint; paid: bigint },
  sell: TrialSwap,
  patienceMs = PATIENCE_MS,
): Promise<SaleResult> {
  if (!canAsk(node) || bought <= 0n || paid <= 0n) return UNKNOWN;
  const end = Date.now() + patienceMs;
  const left = () => Math.max(0, end - Date.now());
  const round: Trial = { ...buy, swaps: [...buy.swaps, { ...sell, minOut: 0n, expected: bought }] };
  const manners: Manner[] = sell.permit2 ? ['asked', 'settled'] : ['asked'];
  const played = manners.map((manner) => stepsOf(round, wallet, manner));
  const answers = await patient(rehearse(node, wallet, played.map(({ steps }) => steps)), left());
  if (!answers) return UNKNOWN;
  const results = played.map((each, index) => judge(round, each, answers[index]));
  const part = (out: bigint) => Number((out * 1_000_000n) / paid) / 1_000_000;
  const good = results.find((result) => result.kind === 'goes');
  if (good) return { kind: 'sells', back: part(good.out) };
  const refused = results.find((result) => result.kind === 'fails');
  if (!refused) return UNKNOWN;
  // the purchase itself did not go through in this round: nothing is known of the sale
  const purchase = ({ swaps }: Played) => swaps[swaps.length - 2]!;
  if (answers.every((answer, index) => answer && !answer[purchase(played[index]!)]!.ok)) return UNKNOWN;
  // the wallet's own transactions, at once and an hour later (some tokens bar only the sale in the block of the purchase)
  const plain = manners.map((manner) => stepsOf(round, wallet, manner, true));
  const [now, later] = await Promise.all([
    Promise.all(plain.map((each) => patient(playAsWallet(node, wallet, [each.steps]), left()).then((blocks) => blocks && judge(round, each, blocks[0])))),
    Promise.all(
      plain.map((each) =>
        patient(playAsWallet(node, wallet, [each.steps.slice(0, purchase(each) + 1), each.steps.slice(purchase(each) + 1)]), left()).then(
          (blocks) => blocks && judge(round, each, [...blocks[0]!, ...blocks[1]!]),
        ),
      ),
    ),
  ]);
  const atOnce = now.find((result) => result?.kind === 'goes');
  if (atOnce) return { kind: 'sells', back: part((atOnce as { out: bigint }).out) };
  const afterwards = later.find((result) => result?.kind === 'goes');
  if (afterwards) return { kind: 'sells', back: part((afterwards as { out: bigint }).out), later: true };
  const certain = later.find((result) => result?.kind === 'fails');
  return { kind: 'fails', reason: ((certain ?? refused) as { reason: string }).reason, sure: certain !== undefined };
}
