// Fetches what the Solana position test runs on from mainnet: the programs of Raydium CLMM and Token-2022 (the
// current ones, xStocks use extensions an older Token-2022 does not know) and a snapshot of the pools the test uses
// (pool, config, observation, vaults, mints, bitmap extension, tick arrays around the price). Written to
// e2e/solana-artefakte/ (gitignored). Run: NODE_USE_ENV_PROXY=1 npx tsx e2e/solana-artefakte.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { decodeBase64, encodeBase58 } from '../src/solana/base.ts';
import * as clmm from '../src/solana/raydium-clmm.ts';
import { TEST_POOLS } from './solana-svm.ts';

const RPC = process.env.SOLANA_RPC ?? 'https://solana-rpc.publicnode.com';
const OUT = new URL('./solana-artefakte/', import.meta.url).pathname;
const UPGRADEABLE_LOADER = 'BPFLoaderUpgradeab1e11111111111111111111111';

const PROGRAMS = { 'raydium-clmm': clmm.RAYDIUM_CLMM_PROGRAM, 'token-2022': 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' };
/** Tick arrays each side of the current one. */
const ARRAYS_EACH_SIDE = 8;

interface Json {
  lamports: number;
  owner: string;
  executable: boolean;
  data: [string, string];
}

async function call<T>(method: string, params: unknown[]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    const json = (await response.json()) as { result?: T; error?: { message: string } };
    if (!json.error) return json.result as T;
    if (attempt >= 3) throw new Error(`${method}: ${json.error.message}`);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
}

async function accounts(addresses: string[]): Promise<(Json | null)[]> {
  const out: (Json | null)[] = [];
  for (let i = 0; i < addresses.length; i += 10) {
    const result = await call<{ value: (Json | null)[] }>('getMultipleAccounts', [addresses.slice(i, i + 10), { encoding: 'base64' }]);
    out.push(...result.value);
  }
  return out;
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  for (const [name, id] of Object.entries(PROGRAMS)) {
    const [program] = await accounts([id]);
    if (!program || program.owner !== UPGRADEABLE_LOADER) throw new Error(`${name}: kein Programm`);
    const programData = encodeBase58(decodeBase64(program.data[0]).subarray(4, 36));
    const [data] = await accounts([programData]);
    // ProgramData: 4 bytes kind, 8 bytes slot, 1 + 32 bytes upgrade authority, then the ELF (padded with zeros)
    const elf = decodeBase64(data!.data[0]).subarray(45);
    writeFileSync(`${OUT}${name}.so`, elf);
    console.log(`${name}: ${elf.length} Bytes`);
  }
  const snapshot: Record<string, { lamports: number; owner: string; executable: boolean; data: string }> = {};
  const keep = (address: string, account: Json | null) => {
    if (account) snapshot[address] = { lamports: account.lamports, owner: account.owner, executable: account.executable, data: account.data[0] };
  };
  for (const [name, address] of Object.entries(TEST_POOLS)) {
    const [raw] = await accounts([address]);
    keep(address, raw);
    const pool = clmm.parsePool(address, decodeBase64(raw!.data[0]));
    const step = clmm.TICK_ARRAY_SIZE * pool.tickSpacing;
    const start = clmm.tickArrayStartIndex(pool.tickCurrent, pool.tickSpacing);
    const arrays = Array.from({ length: 2 * ARRAYS_EACH_SIDE + 1 }, (_, i) => clmm.tickArrayAddress(address, start + (i - ARRAYS_EACH_SIDE) * step));
    const list = [pool.ammConfig, pool.observation, pool.vault0, pool.vault1, pool.mint0, pool.mint1, clmm.bitmapExtensionAddress(address), ...arrays];
    const found = await accounts(list);
    list.forEach((entry, i) => keep(entry, found[i]));
    console.log(`${name}: Tick ${pool.tickCurrent}, ${found.slice(7).filter(Boolean).length} Tick-Arrays`);
  }
  const slot = await call<number>('getSlot', [{ commitment: 'confirmed' }]);
  const time = await call<number>('getBlockTime', [slot]);
  writeFileSync(`${OUT}accounts.json`, JSON.stringify({ slot, time, accounts: snapshot }));
  console.log(`${Object.keys(snapshot).length} Konten, Slot ${slot}`);
}

await main();
