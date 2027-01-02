// Fetches what the Solana position tests run on from mainnet: the programs of Raydium CLMM, Byreal, PancakeSwap, Orca
// Whirlpool and Token-2022 (the current ones: xStocks use extensions an older Token-2022 does not know) and a snapshot of the pools
// the tests use (pool, config, observation or oracle, vaults, mints, bitmap extension, tick arrays around the price).
// Written to e2e/solana-artefakte/ (gitignored). Run: NODE_USE_ENV_PROXY=1 npx tsx e2e/solana-artefakte.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { decodeBase64, encodeBase58, findProgramAddress, publicKeyBytes } from '../src/solana/base.ts';
import { tickArrayStart } from '../src/solana/clmm-math.ts';
import { RAYDIUM_TICKS_PER_ARRAY, parseRaydiumPool, raydiumBitmapExtension, raydiumTickArrayAddress } from '../src/solana/raydium-clmm.ts';
import { ORCA_TICKS_PER_ARRAY, WHIRLPOOL_PROGRAM, orcaTickArrayAddress, parseOrcaPool } from '../src/solana/whirlpool.ts';
import { binArrayIndex, meteoraBinArrayAddress, meteoraBitmapExtension, parseDlmmPair } from '../src/solana/meteora-dlmm.ts';
import { ARTEFACTS, METEORA_TEST_PAIRS, SOLANA_PROGRAMS, TEST_POOLS } from './solana-svm.ts';

const RPC = process.env.SOLANA_RPC ?? 'https://solana-rpc.publicnode.com';
const UPGRADEABLE_LOADER = 'BPFLoaderUpgradeab1e11111111111111111111111';
/** Tick arrays each side of the current one. */
const ARRAYS_EACH_SIDE = 8;
/** Orca and Raydium: the tests move the price three ranges on, some 5 % (0.6 % an array at a tick spacing of 1). */
const CLMM_ARRAYS_EACH_SIDE = 14;

interface Json {
  lamports: number;
  owner: string;
  executable: boolean;
  data: [string, string];
}

async function call<T>(method: string, params: unknown[]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(RPC, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      const json = (await response.json()) as { result?: T; error?: { message: string } };
      if (!json.error) return json.result as T;
      if (attempt >= 3) throw new Error(`${method}: ${json.error.message}`);
    } catch (failure) {
      if (attempt >= 3) throw failure;
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
}

/** publicnode answers at most 10 accounts per call. */
async function accounts(addresses: string[]): Promise<(Json | null)[]> {
  const out: (Json | null)[] = [];
  for (let i = 0; i < addresses.length; i += 10) {
    const result = await call<{ value: (Json | null)[] }>('getMultipleAccounts', [addresses.slice(i, i + 10), { encoding: 'base64' }]);
    out.push(...result.value);
  }
  return out;
}

async function main(): Promise<void> {
  mkdirSync(ARTEFACTS, { recursive: true });
  for (const [id, file] of Object.entries(SOLANA_PROGRAMS)) {
    if (existsSync(`${ARTEFACTS}${file}`) && !process.env.SOLANA_REFRESH && !process.env.SOLANA_REFRESH_PROGRAMS) continue;
    const [program] = await accounts([id]);
    if (!program || program.owner !== UPGRADEABLE_LOADER) throw new Error(`${file}: kein Programm`);
    const programData = encodeBase58(decodeBase64(program.data[0]).subarray(4, 36));
    const [data] = await accounts([programData]);
    // ProgramData: 4 bytes kind, 8 bytes slot, 1 + 32 bytes upgrade authority, then the ELF (padded with zeros)
    const elf = decodeBase64(data!.data[0]).subarray(45);
    writeFileSync(`${ARTEFACTS}${file}`, elf);
    console.log(`${file}: ${elf.length} Bytes`);
  }
  await meteoraSnapshot();
  // the snapshot stays (the tests are repeatable); SOLANA_REFRESH=1 takes a new one of mainnet
  // and only pools the tests got since are added to it
  const file = `${ARTEFACTS}accounts.json`;
  const old =
    existsSync(file) && !process.env.SOLANA_REFRESH
      ? (JSON.parse(readFileSync(file, 'utf8')) as { slot: number; time: number; accounts: Record<string, { lamports: number; owner: string; executable: boolean; data: string }> })
      : undefined;
  const missing = Object.entries(TEST_POOLS).filter(([, { address }]) => !old?.accounts[address]);
  if (!missing.length) {
    console.log('Schnappschuss vorhanden (neu mit SOLANA_REFRESH=1).');
    return;
  }
  const snapshot: Record<string, { lamports: number; owner: string; executable: boolean; data: string }> = { ...old?.accounts };
  const keep = (address: string, account: Json | null) => {
    if (account) snapshot[address] = { lamports: account.lamports, owner: account.owner, executable: account.executable, data: account.data[0] };
  };
  for (const [name, { dex, address }] of missing) {
    const [raw] = await accounts([address]);
    if (!raw) throw new Error(`${name}: Pool ${address} fehlt`);
    keep(address, raw);
    const data = decodeBase64(raw.data[0]);
    const pool = dex === 'orca' ? parseOrcaPool(address, data) : parseRaydiumPool(dex, address, data);
    const perArray = dex === 'orca' ? ORCA_TICKS_PER_ARRAY : RAYDIUM_TICKS_PER_ARRAY;
    const step = perArray * pool.tickSpacing;
    const start = tickArrayStart(pool.tickCurrent, pool.tickSpacing, perArray);
    const arrayAt = dex === 'orca' ? orcaTickArrayAddress : raydiumTickArrayAddress.bind(null, dex);
    const arrays = Array.from({ length: 2 * CLMM_ARRAYS_EACH_SIDE + 1 }, (_, i) => arrayAt(address, start + (i - CLMM_ARRAYS_EACH_SIDE) * step));
    const extra =
      dex === 'orca'
        ? [findProgramAddress([new TextEncoder().encode('oracle'), publicKeyBytes(address)], WHIRLPOOL_PROGRAM)[0]]
        : [pool.observation!, raydiumBitmapExtension(dex, address)];
    const list = [pool.config, pool.vaultA, pool.vaultB, pool.mintA, pool.mintB, ...pool.rewards.flatMap((reward) => [reward.mint, reward.vault]), ...extra, ...arrays];
    const found = await accounts(list);
    list.forEach((entry, i) => keep(entry, found[i]));
    console.log(`${name} (${dex}): Tick ${pool.tickCurrent}, ${found.slice(list.length - arrays.length).filter(Boolean).length} Tick-Arrays`);
  }
  const slot = old?.slot ?? (await call<number>('getSlot', [{ commitment: 'confirmed' }]));
  const time = old?.time ?? (await call<number>('getBlockTime', [slot]));
  writeFileSync(file, JSON.stringify({ slot, time, accounts: snapshot }));
  console.log(`${Object.keys(snapshot).length} Konten, Slot ${slot}`);
}

/** Meteora's pairs: pair, reserves, mints, oracle, rewards, bitmap extension and the bin arrays around the price. */
async function meteoraSnapshot(): Promise<void> {
  const file = `${ARTEFACTS}meteora-accounts.json`;
  if (existsSync(file) && !process.env.SOLANA_REFRESH && !process.env.METEORA_REFRESH) return;
  const snapshot: Record<string, { lamports: number; owner: string; executable: boolean; data: string }> = {};
  for (const [name, address] of Object.entries(METEORA_TEST_PAIRS)) {
    const [raw] = await accounts([address]);
    if (!raw) throw new Error(`${name}: Meteora-Paar ${address} fehlt`);
    snapshot[address] = { lamports: raw.lamports, owner: raw.owner, executable: raw.executable, data: raw.data[0] };
    const pair = parseDlmmPair(address, decodeBase64(raw.data[0]));
    const active = binArrayIndex(pair.activeId);
    const arrays = Array.from({ length: 2 * ARRAYS_EACH_SIDE + 1 }, (_, i) => meteoraBinArrayAddress(address, active + i - ARRAYS_EACH_SIDE));
    const list = [pair.reserveX, pair.reserveY, pair.mintX, pair.mintY, pair.oracle, meteoraBitmapExtension(address), ...pair.rewards.flatMap((r) => [r.mint, r.vault]), ...arrays];
    const found = await accounts(list);
    list.forEach((entry, i) => {
      const account = found[i];
      if (account) snapshot[entry] = { lamports: account.lamports, owner: account.owner, executable: account.executable, data: account.data[0] };
    });
    console.log(`${name} (Meteora): Bin ${pair.activeId}, ${found.slice(list.length - arrays.length).filter(Boolean).length} Bin-Arrays`);
  }
  writeFileSync(file, JSON.stringify({ accounts: snapshot }));
}

await main();
