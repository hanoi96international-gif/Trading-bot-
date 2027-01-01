// Check against a fork of Base (real contracts and pools, no real money): a rebalance of a WETH/USDC position in the
// 0.3 % pool of Uniswap V3 whose swap goes over a live route of KyberSwap or Velora, because it brings more than the own
// pool. Needs aggregator-api.kyberswap.com and api.paraswap.io. npm run fork:rebalance
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Contract, JsonRpcProvider, NonceManager, Wallet, formatUnits, parseEther } from 'ethers';
import { KyberClient, type SwapAggregator } from '../src/app/aggregator.ts';
import type { ApiRequest } from '../src/app/device.ts';
import { VeloraClient } from '../src/app/velora.ts';
import { Chain } from '../src/chain.ts';
import { readConfig } from '../src/config.ts';
import { dexContracts } from '../src/dexes.ts';
import { fileDocument } from '../src/files.ts';
import { Rebalancer } from '../src/rebalancer.ts';
import { StateStore } from '../src/state.ts';

const PORT = Number(process.env.E2E_PORT ?? 8615);
const RPC = `http://127.0.0.1:${PORT}`;
const WETH = '0x4200000000000000000000000000000000000006';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const uniswap = dexContracts('uniswap-v3', '8453')!;
const anvil = spawn(process.env.ANVIL ?? 'anvil', ['--fork-url', process.env.FORK_URL ?? 'https://mainnet.base.org', '--port', String(PORT), '--silent', '--retries', '20', '--fork-retry-backoff', '2000'], { stdio: 'ignore' });
process.on('exit', () => anvil.kill());
const provider = new JsonRpcProvider(RPC, 8453, { staticNetwork: true, pollingInterval: 200, cacheTimeout: -1 });
for (let i = 0; ; i++) {
  try {
    await provider.getBlockNumber();
    break;
  } catch {
    if (i > 300) throw new Error('anvil startet nicht (Fork)');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

// see fork-aggregator.ts: market makers whose prices are only good for one block refuse on a fork
const POOLS_ONLY = 'includeDEXS=UniswapV3,UniswapV2,PancakeswapV3,SushiSwapV3,CurveV1';
const KYBER_POOLS_ONLY = 'includedSources=uniswap,uniswapv3,pancake-v3,sushiswap-v3,aerodrome,aerodrome-cl,curve-stable-ng,curve-tricrypto-ng';
/** Aggregators whose server answered at all. */
const answered = new Set<string>();
const requester = async (request: ApiRequest) => {
  if (request.url.startsWith('https://api.paraswap.io/prices')) request = { ...request, url: `${request.url}&${POOLS_ONLY}` };
  if (/kyberswap\.com\/[^?]+\/routes\?/.test(request.url)) request = { ...request, url: `${request.url}&${KYBER_POOLS_ONLY}` };
  const response = await fetch(request.url, { method: request.method, headers: { 'content-type': 'application/json', ...(request.headers ?? {}) }, body: request.body, signal: AbortSignal.timeout(20_000) });
  answered.add(request.url.includes('paraswap') ? 'velora' : 'kyberswap');
  return { status: response.status, body: await response.text() };
};
const wanted = (process.env.FORK_AGGREGATORS ?? 'kyberswap,velora').split(',');

for (const id of wanted) {
  const client = ([new KyberClient(requester), new VeloraClient(requester)] as SwapAggregator[]).find((each) => each.id === id)!;
  // a fresh key; the position: 1 WETH in a range just above the price, so it is outside and has to be set up anew
  const key = new Wallet(Wallet.createRandom().privateKey);
  const signer = new NonceManager(key.connect(provider));
  await provider.send('anvil_setBalance', [key.address, `0x${parseEther('3').toString(16)}`]);
  const npm = new Contract(
    uniswap.positionManager,
    ['function mint((address,address,uint24,int24,int24,uint256,uint256,uint256,uint256,address,uint256)) payable returns (uint256,uint128,uint256,uint256)', 'function factory() view returns (address)'],
    signer,
  );
  const factory = new Contract(await npm.factory(), ['function getPool(address,address,uint24) view returns (address)'], provider);
  const pool = new Contract(await factory.getPool(WETH, USDC, 3000), ['function slot0() view returns (uint160,int24 tick,uint16,uint16,uint16,uint8,bool)'], provider);
  const tick = Number((await pool.slot0()).tick);
  const weth = new Contract(WETH, ['function deposit() payable', 'function approve(address,uint256) returns (bool)'], signer);
  await (await weth.deposit({ value: parseEther('1') })).wait();
  await (await weth.approve(uniswap.positionManager, parseEther('1'))).wait();
  const lower = (Math.floor(tick / 60) + 1) * 60;
  const receipt = await (await npm.mint([WETH, USDC, 3000, lower, lower + 600, parseEther('1'), 0, 0, 0, key.address, 2 ** 40], { gasLimit: 1_000_000 })).wait();
  // the token's transfer has the same topic: only the logs of the position manager
  const tokenId = String(BigInt(receipt.logs.find((log: { address: string; topics: string[] }) => log.address.toLowerCase() === uniswap.positionManager.toLowerCase() && log.topics.length === 4)!.topics[3]));

  const work = mkdtempSync(join(tmpdir(), 'fork-rebalance-'));
  const said: string[] = [];
  const say = (text: string) => {
    said.push(text);
    console.log(`  ${text.split('\n')[0]!.slice(0, 260)}`);
  };
  const cfg = readConfig({ RPC_URL: RPC, DEX: 'uniswap-v3', POSITION_MANAGER_ADRESSE: uniswap.positionManager, ROUTER_ADRESSE: uniswap.swapRouter, QUOTER_ADRESSE: uniswap.quoter, TESTMODUS: 'nein', WARTEZEIT_SEKUNDEN: '0', PRUEF_INTERVALL_SEKUNDEN: '5', SLIPPAGE_PROZENT: '1', PRIVATE_KEY: key.privateKey, POSITION_ID: tokenId, ZUSTAND_DATEI: join(work, 'state.json'), ENV_DATEI: join(work, 'keine.env') });
  const store = new StateStore(fileDocument(join(work, 'state.json')));
  const bot = new Rebalancer(cfg, new Chain(provider, key.connect(provider), 8453n, say), store, { log: say, warn: (text) => say(`WARNUNG ${text}`), notify: async (text) => say(`MELDUNG ${text}`) }, key.address, { aggregators: [client] });
  await bot.init();
  for (let i = 0; i < 40 && !said.some((text) => /Rebalance fertig/.test(text)); i++) {
    await bot.tick();
    await provider.send('evm_mine', []);
  }
  assert.ok(said.some((text) => /Rebalance fertig/.test(text)), 'Rebalance fertig');
  if (!answered.has(id)) {
    // its server cannot be reached from here: the bot must have gone on in the pool of the position
    assert.ok(said.some((text) => /^Tausche /.test(text) && !text.includes(`über ${client.name}`)), 'im eigenen Pool getauscht');
    console.log(`✔ ${client.name} antwortet nicht: Das Rebalance geht im eigenen Pool zu Ende`);
    console.log(`⚠ NICHT GEPRÜFT: der Tausch über ${client.name} (von hier nicht erreichbar)`);
    continue;
  }
  const way = said.find((text) => text.startsWith('Tausche') && text.includes(`über ${client.name}`));
  assert.ok(way, `${client.name}: Tausch über den Aggregator`);
  const usdc = new Contract(USDC, ['function balanceOf(address) view returns (uint256)'], provider);
  console.log(`✔ ${client.name}: Rebalance im 0,3-%-Pool auf einem Fork von Base, ${/\(([^)]*mehr als im eigenen Pool)\)/.exec(way)?.[1]}; Rest ${formatUnits(await usdc.balanceOf(key.address), 6)} USDC`);
}
process.exit(0);
