// A dress rehearsal: what several transactions of the wallet in a row would do, worked out by the node before anything is
// signed or paid. For one eth_call the wallet's address gets the code of scripts/rehearsal/Rehearsal.sol (a state override,
// which every node of the app's chains takes: notes/tausch/README.md). It plays the steps of each way from the state of now
// and undoes them again. A token that turns contracts away would refuse the wallet only here; `playAsWallet` plays the same
// steps as transactions of a plain wallet (eth_simulateV1), where the node knows that.
import { AbiCoder, Interface, getAddress, id, toBeHex } from 'ethers';
import { REHEARSAL_CODE } from './rehearsal-code.ts';
import type { RawCaller } from './swap-quoter.ts';

export interface RehearsalStep {
  to: string;
  data: string;
  value?: bigint;
  /** May fail without ending the way (an allowance set to 0 first). */
  soft?: boolean;
  /** What the wallet gained of this token since the beginning goes into the data wherever GAIN stands. */
  gainOf?: string;
}

/** What became of a step: its answer, or why it was refused. */
export interface StepResult {
  ok: boolean;
  gas: bigint;
  data: string;
}

/** Stands in the data of a step for "all the wallet gained of `gainOf`": a number no amount has. It fits a uint128. */
export const GAIN = 0x7e5a3e5a7e5a3e5a7e5a3e5a7e5a3e5an;
const GAIN_WORD = GAIN.toString(16).padStart(64, '0');

const STEP = 'tuple(address to, uint256 value, bytes data, bool soft, address gainOf, uint256[] gainAt)';
const DONE = 'tuple(bool ok, uint256 gas, bytes data)[]';
const contract = new Interface([`function compare(${STEP}[][] ways) returns (bytes[] answers)`]);
const coder = AbiCoder.defaultAbiCoder();
const NOBODY = '0x0000000000000000000000000000000000000000';

/** The bytes of a call at which GAIN stands (a V4 swap names the amount more than once). */
export function gainPlaces(data: string): number[] {
  const hex = data.slice(2).toLowerCase();
  const places: number[] = [];
  for (let at = hex.indexOf(GAIN_WORD); at >= 0; at = hex.indexOf(GAIN_WORD, at + 1)) if (at % 2 === 0) places.push(at / 2);
  return places;
}

/** The parameters of the eth_call (exported for tests). */
export function rehearsalCall(wallet: string, ways: readonly (readonly RehearsalStep[])[]): unknown[] {
  const me = getAddress(wallet);
  const encoded = ways.map((steps) =>
    steps.map(({ to, data, value, soft, gainOf }) => [to, value ?? 0n, data, soft === true, gainOf ?? NOBODY, gainOf ? gainPlaces(data) : []]),
  );
  return [{ from: me, to: me, data: contract.encodeFunctionData('compare', [encoded]) }, 'latest', { [me]: { code: REHEARSAL_CODE } }];
}

/**
 * Plays each way from the state of now. The answer of a way has one entry for each of its steps; those after one that
 * failed (and was not `soft`) were not played: not ok, no gas. Undefined: that way has no answer (it burned all its gas).
 * Throws if the node does not answer or cannot do it.
 */
export async function rehearse(node: RawCaller, wallet: string, ways: readonly (readonly RehearsalStep[])[]): Promise<(StepResult[] | undefined)[]> {
  if (!ways.length) return [];
  const answer = (await node.send('eth_call', rehearsalCall(wallet, ways))) as string;
  const answers = contract.decodeFunctionResult('compare', answer)[0] as string[];
  return ways.map((steps, index) => {
    try {
      const done = coder.decode([DONE], answers[index]!)[0] as { ok: boolean; gas: bigint; data: string }[];
      return done.length === steps.length ? done.map(({ ok, gas, data }) => ({ ok, gas, data })) : undefined;
    } catch {
      return undefined;
    }
  });
}

/** `LATER_S` after now: a token that allows no sale in the minute of the purchase allows it by then. */
const LATER_S = 3600;

/**
 * The same as transactions of the wallet as it is (no code at its address), one list of steps per block, the later blocks
 * an hour after the first. `gainOf` is not known there. Undefined: the node cannot do it, or did not answer.
 */
export async function playAsWallet(node: RawCaller, wallet: string, blocks: readonly (readonly RehearsalStep[])[], now = Date.now()): Promise<StepResult[][] | undefined> {
  const from = getAddress(wallet);
  const hex = (value: bigint) => toBeHex(value).replace(/^0x0+(?=.)/, '0x');
  try {
    const answer = (await node.send('eth_simulateV1', [
      {
        blockStateCalls: blocks.map((steps, index) => ({
          ...(index ? { blockOverrides: { time: hex(BigInt(Math.floor(now / 1000) + index * LATER_S)) } } : {}),
          calls: steps.map(({ to, data, value }) => ({ from, to, data, value: hex(value ?? 0n) })),
        })),
        validation: false,
        traceTransfers: false,
      },
      'latest',
    ])) as { calls?: { status?: string; gasUsed?: string; returnData?: string; error?: { data?: string } }[] }[];
    const played = blocks.map((steps, index) => {
      const calls = answer[index]?.calls;
      if (calls?.length !== steps.length) throw new Error('unvollständige Antwort');
      return calls.map((call): StepResult => {
        const ok = BigInt(call.status!) === 1n;
        return { ok, gas: BigInt(call.gasUsed ?? 0), data: (ok ? call.returnData : (call.error?.data ?? call.returnData)) ?? '0x' };
      });
    });
    return played;
  } catch {
    return undefined;
  }
}

/** The first number of an answer (a balance); undefined if there is none. */
export const wordOf = (result: StepResult | undefined): bigint | undefined => (result?.ok && result.data.length >= 66 ? BigInt(result.data.slice(0, 66)) : undefined);

// ---------------------------------------------------------------- why a step was refused

const ERRORS = new Interface([
  'error Error(string)',
  'error Panic(uint256)',
  'error ExecutionFailed(uint256 commandIndex, bytes message)',
  'error WrappedError(address target, bytes4 selector, bytes reason, bytes details)',
  'error UnexpectedRevertBytes(bytes revertData)',
]);
const code = (signature: string): string => id(signature).slice(0, 10);
/** What the PoolManager adds to a refusal: whom it called. */
const HOOK_CALL = code('HookCallFailed()');
const TOKEN_CALL = code('ERC20TransferFailed()');

const TOO_LITTLE = 'es käme weniger an, als die Slippage erlaubt';
const KNOWN: Readonly<Record<string, string>> = {
  [code('CurrencyNotSettled()')]: 'der Token behält beim Überweisen einen Teil, damit kommt dieser Pool nicht zurecht',
  [code('V4TooLittleReceived(uint256,uint256)')]: TOO_LITTLE,
  [code('V4TooLittleReceivedPerHopSingle(uint256,uint256)')]: TOO_LITTLE,
  [code('V3TooLittleReceived()')]: TOO_LITTLE,
  [code('TooLittleReceived()')]: TOO_LITTLE,
  [code('PoolNotInitialized()')]: 'den Pool gibt es nicht',
  [code('PriceLimitAlreadyExceeded(uint160,uint160)')]: 'im Pool liegt für diese Richtung kein Geld',
  [code('InsufficientAllowance(uint256)')]: 'der Token nimmt die Freigabe nicht an',
  [code('ERC20InsufficientAllowance(address,uint256,uint256)')]: 'der Token nimmt die Freigabe nicht an',
};
const KNOWN_TEXTS: [RegExp, string][] = [
  [/too little received|insufficient output|min(imum)? ?return|return amount is not enough/i, TOO_LITTLE],
  // (Uniswap V3 and its likes: less arrived at the pool than the swap owes)
  [/^IIA$/, 'der Token behält beim Überweisen einen Teil, damit kommt dieser Pool nicht zurecht'],
  [/^(STF|TF|ST|TRANSFER_FROM_FAILED|TRANSFER_FAILED|TransferHelper.*|SafeERC20.*)$/i, 'der Token lehnt die Überweisung ab'],
  [/^SPL$/, 'im Pool liegt für diese Richtung kein Geld'],
];

/** Why a step was refused, in a few words that follow a colon ("der Hook des Pools lehnt ab (0x1cf2b6fd)"). */
export function refusalWords(data: string | undefined): string {
  if (!data || data === '0x') return 'ohne Angabe eines Grundes abgelehnt';
  const known = KNOWN[data.slice(0, 10).toLowerCase()];
  if (known) return known;
  let parsed: ReturnType<Interface['parseError']> = null;
  try {
    parsed = ERRORS.parseError(data);
  } catch {
    // the selector of a known error over data that does not fit it
  }
  if (parsed?.name === 'ExecutionFailed') return refusalWords(parsed.args[1] as string);
  if (parsed?.name === 'UnexpectedRevertBytes') return refusalWords(parsed.args[0] as string);
  if (parsed?.name === 'WrappedError') {
    const reason = parsed.args[2] as string;
    const details = (parsed.args[3] as string).slice(0, 10);
    const inner = KNOWN[reason.slice(0, 10).toLowerCase()] ?? innerText(reason);
    const who = details === HOOK_CALL ? 'der Hook des Pools lehnt ab' : details === TOKEN_CALL ? 'der Token lehnt die Überweisung ab' : 'ein Vertrag auf dem Weg lehnt ab';
    return inner ? `${who} (${inner})` : who;
  }
  if (parsed?.name === 'Error') {
    const text = String(parsed.args[0]).trim();
    const meaning = KNOWN_TEXTS.find(([pattern]) => pattern.test(text))?.[1];
    return meaning ?? (text ? `abgelehnt (${shorten(text)})` : 'ohne Angabe eines Grundes abgelehnt');
  }
  return `abgelehnt (${data.slice(0, 10)})`;
}

function innerText(reason: string): string | undefined {
  if (reason === '0x' || reason.length < 10) return undefined;
  try {
    const parsed = ERRORS.parseError(reason);
    if (parsed?.name === 'Error') return shorten(String(parsed.args[0]).trim()) || undefined;
  } catch {
    // not one of the known errors: its code
  }
  return reason.slice(0, 10);
}

/** A stranger's text on one line, a few words of it. */
const shorten = (text: string): string => {
  const line = text.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim();
  return line.length > 60 ? `${line.slice(0, 57)} …` : line;
};
