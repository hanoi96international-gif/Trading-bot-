// What the wallet holds keeps its dollar value while nobody names a price: the last one, with its time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getAddress } from 'ethers';
import { USDC_MINT, WSOL_MINT } from '../src/solana/programs.ts';
import { SolanaTokens } from '../src/app/solana-wallet.ts';
import { WalletHome } from '../src/app/wallet-home.ts';
import { knownStables } from '../src/prices.ts';

const TOKEN = getAddress('0x00000000000000000000000000000000000000aa');

test('EVM: Pools, dann der Markt, dann 1 $ für Dollar-Token, dann der letzte Kurs mit Uhrzeit', async () => {
  const kept = new Map<string, string>();
  const storage = { get: (key: string) => kept.get(key), set: (key: string, value: string) => void kept.set(key, value) };
  let pools: number | undefined | Error = 5;
  let market: number | undefined;
  const make = () => {
    const wallet = new WalletHome({ engine: () => undefined, settings: {} as never, contracts: {} as never, post: (async () => ({ status: 503, body: '' })) as never, market: () => (async () => (market === undefined ? undefined : { usd: market })) as never, storage });
    (wallet as unknown as { oracle: unknown }).oracle = async () => ({
      usd: async () => {
        if (pools instanceof Error) throw pools;
        return pools;
      },
    });
    return wallet;
  };
  const wallet = make();
  assert.deepEqual(await wallet.shownPrice('8453', TOKEN), { usd: 5 });
  pools = new Error('429');
  market = 6;
  assert.deepEqual(await wallet.shownPrice('8453', TOKEN), { usd: 6 });
  market = undefined;
  const last = await wallet.shownPrice('8453', TOKEN);
  assert.ok(last!.usd === 6 && last!.at! > 0, 'der letzte, mit Uhrzeit');
  // a dollar token of the chain, and the asset of a vault named as one
  assert.deepEqual(await wallet.shownPrice('8453', knownStables('8453')[0]!), { usd: 1 });
  const other = getAddress('0x00000000000000000000000000000000000000ab');
  assert.equal(await wallet.shownPrice('8453', other), undefined, 'ein fremder Token bekommt keinen erfundenen Kurs');
  assert.deepEqual(await wallet.shownPrice('8453', other, true), { usd: 1 });
  // over a restart, but not for ever
  kept.set('letzteKurse', JSON.stringify([[`8453:${TOKEN}`, { usd: 7, at: Date.now() - 3_600_000 }], [`1:${TOKEN}`, { usd: 7, at: Date.now() - 30 * 3_600_000 }]]));
  const again = make();
  assert.equal((await again.shownPrice('8453', TOKEN))?.usd, 7);
  assert.equal(await again.shownPrice('1', TOKEN), undefined, 'älter als ein Tag');
  kept.set('letzteKurse', '{kaputt');
  assert.equal(await make().shownPrice('8453', TOKEN), undefined);
});

test('Solana: lange Listen verdrängen die eigenen Token nicht aus dem Gedächtnis', async () => {
  const kept = new Map<string, string>();
  const storage = { get: (key: string) => kept.get(key), set: (key: string, value: string) => void kept.set(key, value) };
  let up = true;
  const requester = async ({ url }: { url: string }) => {
    if (!up || !url.includes('jup.ag')) return { status: 503, body: '' };
    const asked = new URL(url).searchParams.get('query')!.split(',');
    return { status: 200, body: JSON.stringify(asked.map((id) => ({ id, symbol: id.slice(0, 5), decimals: 6, usdPrice: id === WSOL_MINT ? 60 : 2 }))) };
  };
  const tokens = new SolanaTokens(requester as never, { storage });
  tokens.remember(['eigener']);
  await tokens.info([WSOL_MINT, USDC_MINT, 'eigener']);
  for (let i = 0; i < 6; i++) await tokens.info(Array.from({ length: 90 }, (_, n) => `liste${i}-${n}`));
  up = false;
  const after = await new SolanaTokens(requester as never, { storage }).info([WSOL_MINT, 'eigener']);
  assert.deepEqual([after.get(WSOL_MINT)!.lastUsd, after.get('eigener')!.lastUsd], [60, 2]);
  assert.ok(kept.get('solanaTokenInfos')!.length < 60_000);
});
