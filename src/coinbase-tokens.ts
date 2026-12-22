// Coinbase's tokenized stocks and funds on Base, told by their address alone. They are tokens of Base's own standard
// (B20): a factory built into the chain makes them and derives each address from the variant of the token, the contract
// that asks for it and a salt of that contract's choice (IB20Factory in github.com/base/base-std: "the deterministic
// address derived from (variant, msg.sender, salt)"). Coinbase's contract takes a running number as its salt (1 NVDAc,
// 2 METAc …), so an address made from its own address and a number can only hold a token of Coinbase. Name, symbol and
// the link to Coinbase's page prove nothing: anyone can write them into a token of his own.
// Checked on 22.12.2026 with every token up to number 576 and Coinbase's 34 tokens at CoinGecko.
import { keccak256 } from 'ethers';
import { lazyInterface } from './lazy-interface.ts';
import { MULTICALL3, aggregate3Data, decodeAggregate3 } from './multicall.ts';

export const COINBASE_CHAIN = '8453';
/** Coinbase's contract that makes the tokens (a proxy; only accounts with its role may ask it for one). */
export const COINBASE_ISSUER = '0x4ba3e29e254f25e94e61c4c9d67b37027331534d';
/** The highest number when this version was made; new ones come every few days. */
export const COINBASE_LAST_NUMBER = 576;
/** Numbers told by an address: far more than there are today, computed once. */
const KNOWN_NUMBERS = 2_000;
/** A B20 token of the variant "asset": 0xb2, nine times 00, the variant (00), then nine bytes of the hash. */
const PREFIX = '0xb200000000000000000000';

/** The address (small letters) of Coinbase's token with this number, whether it exists yet or not. */
export function coinbaseTokenAddress(number: number): string {
  // abi.encode(address, uint256), written out: this runs for thousands of numbers
  return PREFIX + keccak256(`0x${COINBASE_ISSUER.slice(2).padStart(64, '0')}${number.toString(16).padStart(64, '0')}`).slice(2, 20);
}

let numbers: Map<string, number> | undefined;

/** The number of Coinbase's token at an address on Base (any case); undefined for every other address. */
export function coinbaseTokenNumber(address: string | undefined): number | undefined {
  const key = address?.toLowerCase();
  if (!key?.startsWith(PREFIX)) return undefined;
  if (!numbers) {
    numbers = new Map();
    for (let number = 1; number <= KNOWN_NUMBERS; number++) numbers.set(coinbaseTokenAddress(number), number);
  }
  return numbers.get(key);
}

/** Base's factory of such tokens, built into the chain. */
const FACTORY = '0xb20f000000000000000000000000000000000000';
const factory = lazyInterface(['function isB20Initialized(address token) view returns (bool)']);
/** Numbers asked in one call. */
const PER_CALL = 100;

/**
 * The highest number in use: reads on from the last known one until a whole call finds no token more. `call` makes one
 * eth_call on Base.
 */
export async function newestCoinbaseNumber(call: (to: string, data: string) => Promise<string>, known = COINBASE_LAST_NUMBER): Promise<number> {
  let newest = known;
  for (let from = known + 1; from <= KNOWN_NUMBERS; from += PER_CALL) {
    const numbers = Array.from({ length: PER_CALL }, (_, index) => from + index);
    const calls = numbers.map((number) => ({ to: FACTORY, data: factory.encodeFunctionData('isB20Initialized', [coinbaseTokenAddress(number)]) }));
    const answers = decodeAggregate3(await call(MULTICALL3, aggregate3Data(calls)), calls.length);
    if (!answers) throw new Error('Base antwortet nicht wie erwartet');
    const used = numbers.filter((_, index) => answers[index]!.success && /^0x0{63}1$/.test(answers[index]!.returnData));
    if (!used.length) break;
    newest = used[used.length - 1]!;
  }
  return newest;
}
