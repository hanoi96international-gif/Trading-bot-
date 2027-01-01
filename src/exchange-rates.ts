// What a franc, a pound or a yen is worth in dollars, read from the chain: Chainlink keeps the rates of the foreign
// exchange market in contracts of their own. The pools of a coin say what is paid for the coin, never what its currency is
// worth: only both together show that a coin lost it. Pure calldata and rules; the caller brings the node.
import { Interface } from 'ethers';

export interface RateFeed {
  chainId: string;
  address: string;
}

/** The contract of each currency's rate against the dollar ("CHF / USD", read on 30.12.2026 with its description()). */
export const RATE_FEEDS: Readonly<Record<string, RateFeed>> = {
  EUR: { chainId: '1', address: '0xb49f677943bc038e9857d61e7d053caa2c1734c1' },
  CHF: { chainId: '1', address: '0x449d117117838ffa61263b61da6301aa2a88b13a' },
  GBP: { chainId: '1', address: '0x5c0ab2d9b5a7ed9f470386e82bb36a3613cdd4b5' },
  JPY: { chainId: '1', address: '0xbce206cae7f0ec07b545edde332a47c2f75bbeb3' },
  AUD: { chainId: '1', address: '0x77f9710e7d0a19669a13c055f62cd80d313df022' },
  CAD: { chainId: '1', address: '0xa34317db73e77d453b1b8d04550c44d10e981c8e' },
  NZD: { chainId: '1', address: '0x3977cfc9e4f29c184d4675f4eb8e0013236e5f3e' },
  SGD: { chainId: '1', address: '0xe25277ff4bbf9081c75ab0eb13b4a13a721f3e13' },
  KRW: { chainId: '1', address: '0x01435677fb11763550905594a16b645847c1d0f3' },
  CNY: { chainId: '1', address: '0xef8a4af35cd47424672e3c590abd37fbb7a7759a' },
  TRY: { chainId: '1', address: '0xb09fc5fd3f11cf9eb5e1c5dba43114e3c9f477b5' },
  BRL: { chainId: '137', address: '0xb90da3ff54c3ed09115abf6fba0ff4645586af2c' },
  MXN: { chainId: '137', address: '0x171b16562ea3476f5c61d1b8dad031dba0768545' },
  PHP: { chainId: '137', address: '0x218231089bebb2a31970c3b77e96ecfb3ba006d1' },
  INR: { chainId: '137', address: '0xda0f8df6f5db15b346f4b8d1156722027e194e60' },
  PLN: { chainId: '137', address: '0xb34bce11040702f71c11529d00179b2959bce6c0' },
};

const FEED = new Interface(['function latestRoundData() view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80)']);
export const RATE_CALL = FEED.encodeFunctionData('latestRoundData');
const DECIMALS = 8;
/** The market is closed at the weekend and on holidays, and a rate that does not move is written once a day. */
const OLDEST_MS = 5 * 24 * 60 * 60_000;

export interface Rate {
  /** Dollars for one unit of the currency. */
  usd: number;
  /** When the feed wrote it (ms). */
  at: number;
}

/** The rate a feed answered; undefined for an answer that makes no sense or is too old to say anything. */
export function rateOf(answer: string, now = Date.now()): Rate | undefined {
  try {
    const [, value, , updatedAt] = FEED.decodeFunctionResult('latestRoundData', answer) as unknown as [bigint, bigint, bigint, bigint];
    const rate = { usd: Number(value) / 10 ** DECIMALS, at: Number(updatedAt) * 1000 };
    return rate.usd > 0 && rate.at > now - OLDEST_MS && rate.at < now + 60 * 60_000 ? rate : undefined;
  } catch {
    return undefined;
  }
}

/** The rates of these currencies (default: all with a feed); one nobody answered for is missing. */
export async function readRates(call: (feed: RateFeed, data: string) => Promise<string>, codes: readonly string[] = Object.keys(RATE_FEEDS)): Promise<Map<string, Rate>> {
  const rates = new Map<string, Rate>();
  await Promise.all(
    codes.map(async (code) => {
      const feed = RATE_FEEDS[code];
      const answer = feed ? await call(feed, RATE_CALL).catch(() => undefined) : undefined;
      const rate = answer ? rateOf(answer) : undefined;
      if (rate) rates.set(code, rate);
    }),
  );
  return rates;
}
