// Helpers for the tests on copies of real chains: a range the price leaves with a small move, and money for who moves it.
import { AbiCoder, Contract, type JsonRpcProvider, keccak256, toBeHex, zeroPadValue } from 'ethers';

/** How far behind the bound the price is pushed, in ticks (0.01 % each). */
const BEHIND = 20;

/**
 * A range of `width` ticks (a multiple of `spacing`) around the price, one bound as near to it as the spacing allows,
 * and where to push the price so that it leaves over that bound. The bot does not rebalance at a price more than 2 % off
 * the market (src/price-trust.ts), and the market does not move with the copy: a push over several spacings, as these
 * tests did it, made the bot wait, and rightly.
 */
export function rangeWithNearBound(tick: number, spacing: number, width: number) {
  const below = Math.floor(tick / spacing) * spacing;
  const down = tick - below <= spacing / 2;
  const lower = down ? below : below + spacing - width;
  const upper = lower + width;
  return { lower, upper, down, target: down ? lower - BEHIND : upper + BEHIND };
}

/** Writes `amount` of a token into `holder`'s balance: the slot of the balances is looked for. */
export async function deal(provider: JsonRpcProvider, token: string, holder: string, amount: bigint): Promise<void> {
  const erc20 = new Contract(token, ['function balanceOf(address) view returns (uint256)'], provider);
  for (let index = 0; index < 60; index++) {
    const slot = keccak256(AbiCoder.defaultAbiCoder().encode(['address', 'uint256'], [holder, index]));
    const before = (await provider.send('eth_getStorageAt', [token, slot, 'latest'])) as string;
    await provider.send('anvil_setStorageAt', [token, slot, zeroPadValue(toBeHex(amount), 32)]);
    if (((await erc20.balanceOf(holder)) as bigint) === amount) return;
    await provider.send('anvil_setStorageAt', [token, slot, zeroPadValue(before, 32)]);
  }
  throw new Error(`Guthaben von ${token} ließ sich nicht setzen`);
}
