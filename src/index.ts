import { existsSync } from 'node:fs';
import { JsonRpcProvider, Wallet, getAddress } from 'ethers';
import { Chain, describeError } from './chain.ts';
import { chainInfo } from './chains.ts';
import { ConfigError, readConfig } from './config.ts';
import { dexContracts, dexInfo, v4Dex } from './dexes.ts';
import { fileDocument } from './files.ts';
import { HyperBigBlocks } from './hypercore-blocks.ts';
import { acquireLock } from './lock.ts';
import { createNotifier } from './notify.ts';
import { Rebalancer, watchDelay } from './rebalancer.ts';
import { StateStore } from './state.ts';
import { KyberClient, type Requester } from './app/aggregator.ts';
import { VeloraClient } from './app/velora.ts';
import { PairVolatility } from './app/pair-volatility.ts';

/** Two stop signals within this time come from one Ctrl+C. */
const SAME_SIGNAL_MS = 500;

function loadEnvFile(path = process.env.ENV_DATEI ?? '.env'): void {
  if (existsSync(path)) process.loadEnvFile(path);
}

async function main(): Promise<void> {
  const oneShot = process.argv.includes('--einmal');
  loadEnvFile();
  const cfg = readConfig();
  if (oneShot) cfg.testMode = true; // a status check never sends transactions
  const out = createNotifier(oneShot ? undefined : cfg.telegramToken, cfg.telegramChatId);

  const provider = new JsonRpcProvider(cfg.rpcUrl, undefined, {
    staticNetwork: true,
    // ethers would otherwise answer identical calls (nonce, pool price) from a 250 ms cache
    cacheTimeout: -1,
    pollingInterval: 2000,
  });
  const network = await withTimeout(provider.getNetwork(), 20_000, `RPC ${rpcHost(cfg.rpcUrl)} antwortet nicht.`);
  const wallet = cfg.privateKey ? new Wallet(cfg.privateKey, provider) : undefined;
  const account = wallet?.address ?? getAddress(cfg.walletAddress!);
  if (wallet && cfg.walletAddress && cfg.walletAddress !== wallet.address) {
    out.warn(`WALLET_ADRESSE passt nicht zum PRIVATE_KEY. Ich nutze die Adresse des Schlüssels: ${wallet.address}`);
  }

  // without MAX_GASPREIS_GWEI the limit the app uses for the chain (Polygon 500 gwei, Ethereum 5, Avalanche 25 …;
  // the same 1 gwei as before on Base and the other Aero chains)
  if (!process.env.MAX_GASPREIS_GWEI?.trim()) cfg.maxGasGwei = chainInfo(network.chainId.toString())?.maxGasGwei ?? cfg.maxGasGwei;

  if (cfg.dex && cfg.dex !== 'aero') {
    const own = dexContracts(cfg.dex, network.chainId.toString());
    if (own) {
      cfg.positionManager ||= own.positionManager;
      cfg.swapRouter ||= own.swapRouter;
      cfg.quoter ||= own.quoter;
      cfg.stateView ||= own.stateView;
    } else if (!cfg.positionManager || !cfg.swapRouter || !cfg.quoter || (v4Dex(cfg.dex) && !cfg.stateView)) {
      throw new ConfigError(
        `${dexInfo(cfg.dex).name} kennt der Bot auf Chain ${network.chainId} nicht. Setze POSITION_MANAGER_ADRESSE, ROUTER_ADRESSE und QUOTER_ADRESSE` +
          (v4Dex(cfg.dex) ? ' sowie STATEVIEW_ADRESSE.' : '.'),
      );
    }
  }
  // HTTP for the APIs (HyperCore, KyberSwap, Velora)
  const apiRequest: Requester = async (request, timeoutMs) => {
    const response = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body, signal: AbortSignal.timeout(timeoutMs) });
    return { status: response.status, body: await response.text() };
  };
  const chain = new Chain(provider, wallet, network.chainId, out.log);
  // HyperEVM: a transaction larger than a small block (3 million gas) goes into a big block, the wallet moves there for it
  if (wallet && !oneShot && chainInfo(network.chainId.toString())?.bigBlockGasLimit !== undefined) {
    chain.bigBlocks = new HyperBigBlocks({
      chainId: network.chainId.toString(),
      address: wallet.address,
      signer: wallet,
      lock: chain.sendLock,
      request: apiRequest,
      log: (level, message) => (level === 'info' ? out.log(message) : level === 'warn' ? out.warn(message) : void out.notify(message)),
    });
  }
  if (!oneShot) acquireLock(`${cfg.stateFile}.lock`, 'Der Bot');
  const volatilities = new PairVolatility(async (request, timeoutMs) => {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { status: response.status, body: await response.text() };
  });
  const bot = new Rebalancer(cfg, chain, new StateStore(fileDocument(cfg.stateFile), oneShot), out, account, {
    oneShot,
    // Fables: the proofs of the FABLES rewards (one file for all wallets)
    fetchJson: async (url) => {
      const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`${new URL(url).host} antwortet mit HTTP ${response.status}`);
      return response.json();
    },
    // range optimizer (RANGE_BREITE_PROZENT=auto): the pair's volatility from Hyperliquid's hourly candles
    ...(cfg.autoRange ? { volatility: (symbol0: string, symbol1: string) => volatilities.of(symbol0, symbol1) } : {}),
    // Nest: the signed claim of the wallet's NEST and the reports of the bot's liquidity transactions
    apiGet: async (url) => {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      return { status: response.status, body: await response.text() };
    },
    // reward swaps over KyberSwap or Velora when they bring clearly more than the DEX's own pool
    aggregators: [new KyberClient(apiRequest), new VeloraClient(apiRequest)],
  });

  if (oneShot) {
    await bot.init();
    await bot.tick();
    return;
  }

  let stopping = false;
  let wake: (() => void) | undefined;
  let stoppedAt = 0;
  const stop = () => {
    // tsx hands the signal of one Ctrl+C on a second time where the bot is busy: not yet the second Ctrl+C
    if (stopping && Date.now() - stoppedAt < SAME_SIGNAL_MS) return;
    if (stopping) process.exit(130);
    stopping = true;
    stoppedAt = Date.now();
    out.log('Beende nach dem laufenden Durchlauf (nochmal Strg+C erzwingt das Beenden).');
    wake?.();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  let started = false;
  let lastError = '';
  while (!stopping) {
    try {
      // the start is tried again like any round: right after a server reboot the RPC is often not reachable yet
      if (!started) {
        await bot.init();
        // a start of the bot ends a pause of its last run, as the message about the pause says
        bot.resume(false);
        started = true;
      }
      await bot.tick();
      // back to the small blocks once the transaction that needed a big one is mined
      await chain.bigBlocks?.release(provider);
      lastError = '';
    } catch (error) {
      const message = describeError(error);
      if (error instanceof ConfigError) {
        await out.notify(`Bot gestoppt: ${message}`);
        process.exitCode = 1;
        break;
      }
      // network hiccups are normal; only report each new error once
      if (message !== lastError) out.warn(`Fehler beim ${started ? 'Durchlauf' : 'Start'}: ${message}`);
      lastError = message;
    }
    if (stopping) break;
    // out of range or close to its edge an automatic bot looks more often (see watchDelay)
    const seconds = started && !cfg.testMode ? Math.min(cfg.intervalSeconds, watchDelay(bot.status(), cfg.waitSeconds, Date.now())) : cfg.intervalSeconds;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, seconds * 1000);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }
  provider.destroy();
}

/** Host of the RPC URL only: many RPC URLs contain an API key. */
function rpcHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '(RPC_URL ungültig)';
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ConfigError(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

main().then(
  () => process.exit(), // exit code 1 if the bot stopped on a setting (process.exitCode)
  (error) => {
    console.error(`Fehler: ${describeError(error)}`);
    process.exit(1);
  },
);
