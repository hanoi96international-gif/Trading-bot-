// Where each V3-style position manager keeps its numbered list of pools (storage slots), on every chain of the app.
// For a new DEX: NODE_USE_ENV_PROXY=1 npx tsx scripts/pool-scan/speicherplaetze.ts
import { AbiCoder, keccak256, toBeHex } from 'ethers';
import { DEX_IDS, dexContracts, isDexId } from '../../src/dexes.ts';
import { isV3Style } from '../../src/dex-adapter.ts';
import { CHAINS } from '../../src/chains.ts';
import { providerOf } from '../finder-list.ts';
const coder = AbiCoder.defaultAbiCoder();
const slotOf = (key: bigint, slot: number) => keccak256(coder.encode(['uint256', 'uint256'], [key, slot]));
await Promise.all(CHAINS.map(async ({ id, name }) => {
  const provider = providerOf(id);
  for (const dex of DEX_IDS) {
    const contracts = dexContracts(dex, id);
    if (!contracts || !isV3Style(dex)) continue;
    const npm = contracts.positionManager;
    try {
      const plain = await Promise.all(Array.from({ length: 24 }, (_, slot) => provider.getStorage(npm, slot)));
      const maps = await Promise.all(Array.from({ length: 40 }, async (_, slot) => {
        const at = slotOf(1n, slot);
        const [a, b] = await Promise.all([provider.getStorage(npm, at), provider.getStorage(npm, toBeHex(BigInt(at) + 1n, 32))]);
        return { slot, a, b };
      }));
      const lists = maps.filter(({ a, b }) => /^0x0{24}[0-9a-f]{36,40}$/.test(a) && BigInt(a) > 2n ** 100n && BigInt(b) > 2n ** 100n);
      const counters = plain.map((value, slot) => ({ slot, high: BigInt(value) >> 176n, low: BigInt(value) & ((1n << 176n) - 1n) })).filter(({ high, low }) => high > 0n && high < 10n ** 9n && low > 0n && low < 10n ** 10n);
      console.log(`${id} ${name} ${dex}: Listen an Slot ${lists.map(({ slot, a, b }) => `${slot} [${a.slice(26, 34)}… ${b.slice(2, 26).replace(/^0+/, '') || '0'}|${b.slice(26, 34)}…]`).join('; ') || 'keine'} | Zaehler ${counters.map(({ slot, high, low }) => `Slot ${slot}: Pools ${high}, Positionen ${low}`).join('; ') || 'keiner'}`);
    } catch (error) {
      console.log(`${id} ${name} ${dex}: ${(error as Error).message.slice(0, 120)}`);
    }
  }
}));
process.exit(0);
