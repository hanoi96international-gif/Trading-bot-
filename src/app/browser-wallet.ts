// Wallet of the app's browser: answers the wallet requests (EIP-1193) of aero.xyz, app.uniswap.org, PancakeSwap and www.sushi.com with the
// app's key, so the user can connect, open positions and stake there. Every transaction and signature needs the user's OK in a dialog of
// the app itself (the page cannot draw over it). Positions minted this way are added to the app.
import { Questions } from './questions.ts';
import { SolanaDappError, type SolanaDappWallet } from './solana-dapp-wallet.ts';
import {
  Contract,
  Interface,
  type InterfaceAbi,
  type JsonRpcApiProvider,
  Transaction,
  TypedDataEncoder,
  type TypedDataField,
  formatUnits,
  getAddress,
  getBytes,
  id,
  isAddress,
  isHexString,
  toUtf8String,
} from 'ethers';
import { plainLine, tokenName } from '../readable.ts';
import { lazyInterface } from '../lazy-interface.ts';
import { ERC20_ABI, GAUGE_ABI, PERMIT2_ABI, POSITION_MANAGER_ABI, ROUTER_ABI, UNISWAP_POSITION_MANAGER_ABI } from '../abis.ts';
import { BlockGasError, TRANSFER_TOPIC, broadcast, fitGasLimit, nextNonce, usesBigBlocks } from '../chain.ts';
import { chainInfo, chainLabel } from '../chains.ts';
import { AERO_METAQUOTER, AERO_SWAP_ROUTER } from '../config.ts';
import { dexAdapter, factoryOf } from '../dex-adapter.ts';
import { BOT_DEX_IDS, type DexId, PERMIT2, dexInfo } from '../dexes.ts';
import { knownWeth } from '../prices.ts';
import { L1_DOMAIN, blockSwitchOf } from '../hypercore.ts';
import { sqrtPriceAtTick } from '../math.ts';
import { sleep } from '../timers.ts';
import { type ApprovalNote, approvalIn } from './approvals.ts';
import type { WalletSigner } from './accounts.ts';
import { money } from './dom.ts';
import type { Engine } from './engine.ts';
import { type TxPreview, newRights, onlyGives, previewTx, previewWords } from './tx-preview.ts';
import { PostRpcProvider, type PostFn, hostOf } from './platform.ts';
import { type AppSettings, type ContractSettings, dexContractsOn, knownChainIds, privateRouteFor, publicRpcsOnly, rpcFallbacksOf, rpcUrlOf } from './settings.ts';

/** What the dialog of the app shows before a transaction or signature. */
export interface ConfirmRequest {
  title: string;
  /** Plain text lines, shown as they are. */
  lines: string[];
  /** Highlighted: something to look at twice (unknown contract, unlimited approval, other address). */
  warning?: string;
  action: string;
}

/** Who signs for the page: the bot's engine, or a further account (without HyperEVM's big blocks). */
export type PageSigner = WalletSigner & Partial<Pick<Engine, 'bigBlockSwitch'>>;

export interface WalletHooks {
  engine(): PageSigner | undefined;
  /** Pages the user let in besides the known ones (src/app/sites.ts). */
  allowed?(origin: string): boolean;
  /** Price of a token (undefined: the gas coin) in dollars, for the preview. */
  usd?(chainId: string, token: string | undefined): Promise<number | undefined>;
  settings: AppSettings;
  contracts: ContractSettings;
  post: PostFn;
  /** Shows the dialog over the browser; true if the user agreed. */
  confirm(request: ConfirmRequest): Promise<boolean>;
  /** A transaction of the browser minted a position to the wallet. */
  minted(chainId: string, tokenId: string, dex: DexId): void;
  /** The outcome of a transaction of the browser was looked at (it need not be looked at again). */
  checked?(hash: string): void;
  log(text: string, warning?: boolean): void;
  /** The user allowed a contract to take tokens or positions (for the list of approvals, src/app/approvals.ts). */
  approved?(note: ApprovalNote): void;
  /** The questions of all pages of the browser, one after the other; a wallet without it only orders its own. */
  questions?: Questions;
  /** The Solana side for Solana pages (Wallet Standard requests "solana_…"). */
  solana?: SolanaDappWallet;
  /**
   * Any page may ask (WalletConnect: the user pasted the page's link; its address is what the page says, so the
   * dialogs name it as that). Without it only the sites of the app's browser (isWalletOrigin).
   */
  anyPage?: boolean;
}

export interface WalletAnswer {
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
  /** Events for the page's provider (chainChanged after a switch). */
  events?: { event: string; data: unknown }[];
}

const RIGHTS_ABI = ['function allowance(address,address) view returns (uint256)', 'function isApprovedForAll(address,address) view returns (bool)'];

/** The dialog does not wait longer than this for the preview and the prices in it. */
const PREVIEW_MS = 8_000;
const PRICE_MS = 4_000;

/** `fallback` when the promise takes too long or fails. */
async function within<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([promise.catch(() => fallback), sleep(ms).then(() => fallback)]);
}

/** Error codes of EIP-1193 and JSON-RPC. */
const USER_REJECTED = 4001;
const UNAUTHORIZED = 4100;
const UNSUPPORTED = 4200;
const UNKNOWN_CHAIN = 4902;
const INVALID_PARAMS = -32602;
const INTERNAL = -32603;

class WalletError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
  }
}

/** Requests the page may send to the chain as they are: reading only, nothing that signs or sends. */
const READ_METHODS = new Set([
  'eth_blockNumber',
  'eth_call',
  'eth_createAccessList',
  'eth_estimateGas',
  'eth_feeHistory',
  'eth_gasPrice',
  'eth_getBalance',
  'eth_getBlockByHash',
  'eth_getBlockByNumber',
  'eth_getBlockReceipts',
  'eth_getCode',
  'eth_getLogs',
  'eth_getProof',
  'eth_getStorageAt',
  'eth_getTransactionByHash',
  'eth_getTransactionCount',
  'eth_getTransactionReceipt',
  'eth_maxPriorityFeePerGas',
  'eth_syncing',
  'net_listening',
  'web3_clientVersion',
]);

function httpsHost(origin: string): string | undefined {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return undefined;
  }
  return url.protocol === 'https:' ? url.hostname.toLowerCase() : undefined;
}

/** aero.xyz and its subdomains, over https. */
export function isAeroOrigin(origin: string): boolean {
  const host = httpsHost(origin);
  return host !== undefined && (host === 'aero.xyz' || host.endsWith('.aero.xyz'));
}

/**
 * The sites that get the wallet: aero.xyz (with subdomains), app.uniswap.org, PancakeSwap (pancake.xyz, before
 * pancakeswap.finance), www.sushi.com, quickswap.exchange, app.camelot.exchange, www.phar.gg, www.ramses.xyz,
 * blackhole.xyz, thena.fi, up33.io, www.fables.fi, app.fluxion.network, www.prjx.com, app.hyperswap.exchange, app.usenest.xyz,
 * app.kittenswap.finance, www.hybra.finance, supernova.xyz, app.alandale.xyz, the Solana DEXes orca.so,
 * raydium.io and jup.ag, and DefiLlama,
 * over https (BrowserPane.isWalletSite).
 */
export function isWalletOrigin(origin: string): boolean {
  const host = httpsHost(origin);
  return (
    isAeroOrigin(origin) ||
    host === 'app.uniswap.org' ||
    // PancakeSwap moved to pancake.xyz: pancakeswap.finance answers every page with a redirect there
    host === 'pancakeswap.finance' ||
    host === 'pancake.xyz' ||
    host === 'www.pancake.xyz' ||
    host === 'www.sushi.com' ||
    // Algebra DEXes: QuickSwap (Polygon) and Camelot (Arbitrum)
    host === 'quickswap.exchange' ||
    host === 'app.camelot.exchange' ||
    // Pharaoh (Avalanche)
    host === 'www.phar.gg' ||
    host === 'phar.gg' ||
    // Ramses V3 (Robinhood Chain)
    host === 'www.ramses.xyz' ||
    host === 'ramses.xyz' ||
    // Algebra Integral DEXes: Blackhole (Avalanche) and Thena (BNB Chain)
    host === 'blackhole.xyz' ||
    host === 'www.blackhole.xyz' ||
    host === 'thena.fi' ||
    host === 'www.thena.fi' ||
    // Fables (Robinhood Chain)
    host === 'www.fables.fi' ||
    // Fluxion (Mantle)
    host === 'app.fluxion.network' ||
    // Project X and HyperSwap (HyperEVM; Ramses there: ramses.xyz above)
    host === 'www.prjx.com' ||
    host === 'prjx.com' ||
    host === 'app.hyperswap.exchange' ||
    // Nest and KittenSwap (HyperEVM)
    host === 'app.usenest.xyz' ||
    host === 'app.kittenswap.finance' ||
    host === 'kittenswap.finance' ||
    // Hybra (HyperEVM)
    host === 'www.hybra.finance' ||
    host === 'hybra.finance' ||
    // Supernova (Ethereum)
    host === 'supernova.xyz' ||
    host === 'www.supernova.xyz' ||
    // Alandale (Robinhood Chain; www. redirects to alandale.xyz)
    host === 'app.alandale.xyz' ||
    host === 'alandale.xyz' ||
    // Solana DEXes (their Solana wallet: solana-dapp-wallet.ts)
    host === 'www.orca.so' ||
    host === 'orca.so' ||
    host === 'raydium.io' ||
    host === 'jup.ag' ||
    host === 'www.jup.ag' ||
    host === 'up33.io' ||
    host === 'www.up33.io' ||
    host === 'app.up33.io' ||
    host === 'up33.xyz' ||
    host === 'www.up33.xyz' ||
    // DefiLlama: its yields pages and LlamaSwap (the swap of all aggregators)
    host === 'defillama.com' ||
    host === 'swap.defillama.com'
  );
}

/** Permit2 of Uniswap: same address on every chain. */

const NPM_EXTRA = [
  'function burn(uint256 tokenId) payable',
  'function transferFrom(address from, address to, uint256 tokenId)',
  'function safeTransferFrom(address from, address to, uint256 tokenId)',
  'function safeTransferFrom(address from, address to, uint256 tokenId, bytes data)',
  'function setApprovalForAll(address operator, bool approved)',
  'function refundETH() payable',
  'function unwrapWETH9(uint256 amountMinimum, address recipient) payable',
  'function sweepToken(address token, uint256 amountMinimum, address recipient) payable',
];
const UNI_NPM = lazyInterface([...UNISWAP_POSITION_MANAGER_ABI, ...NPM_EXTRA] as InterfaceAbi);
const NPM = lazyInterface([
  ...POSITION_MANAGER_ABI,
  'function burn(uint256 tokenId) payable',
  'function transferFrom(address from, address to, uint256 tokenId)',
  'function safeTransferFrom(address from, address to, uint256 tokenId)',
  'function safeTransferFrom(address from, address to, uint256 tokenId, bytes data)',
  'function setApprovalForAll(address operator, bool approved)',
] as InterfaceAbi);
const ERC20 = lazyInterface([...ERC20_ABI, 'function transfer(address to, uint256 amount) returns (bool)'] as InterfaceAbi);
const GAUGE = lazyInterface(GAUGE_ABI as unknown as InterfaceAbi);
const ROUTER = lazyInterface(ROUTER_ABI as unknown as InterfaceAbi);
const PERMIT2_IFACE = lazyInterface(PERMIT2_ABI as unknown as InterfaceAbi);
const UNLIMITED = 2n ** 128n;
/** deposit() and withdraw(uint256) of the wrapped gas coin. */
const WRAP = '0xd0e30db0';
const UNWRAP = '0x2e1a7d4d';

/** The named type and those it is made of: pages send more along, and only these are signed. */
function neededTypes(primary: string, types: Record<string, TypedDataField[]>): Record<string, TypedDataField[]> {
  const out: Record<string, TypedDataField[]> = {};
  const add = (name: string) => {
    if (out[name] || !Array.isArray(types[name])) return;
    out[name] = types[name];
    for (const field of types[name]) add(String(field?.type).replace(/\[.*$/, ''));
  };
  add(primary);
  return out;
}

/** Something of value goes out, and nobody names a price for anything that comes back: a token can call itself "USDC". */
function worthlessGain(preview: TxPreview, priced: ReadonlySet<string | undefined>): string[] {
  if (preview.state !== 'ok' || preview.nfts.some((nft) => nft.incoming)) return [];
  const [gone, got] = [preview.changes.filter((change) => change.delta < 0n), preview.changes.filter((change) => change.delta > 0n)];
  const worth = (change: { token?: string }) => priced.has(change.token);
  return gone.some(worth) && got.length && !got.some(worth) ? ['Für das, was du bekommst, kennt die App keinen Kurs: Es kann wertlos sein, auch wenn der Name bekannt klingt.'] : [];
}

interface TokenInfo {
  symbol: string;
  decimals: number;
  /** The token did not tell: its amounts cannot be written. */
  unread?: boolean;
}

/** An amount of a token for a dialog. With the wrong decimals 5 USDC would stand there as "< 0,000001": then it says that it does not know. */
function amountOf(raw: bigint, token: TokenInfo): string {
  return token.unread ? 'eine unbekannte Menge' : formatAmount(raw, token.decimals);
}

interface Described {
  lines: string[];
  warnings: string[];
  /** A call to a contract the app does not know: only the preview says what it does. */
  unknown?: boolean;
  /** A call to a router whose words the app does not read: something must come back from it. */
  router?: boolean;
}

export class BrowserWallet {
  /** Chain the page works on (it switches with wallet_switchEthereumChain). */
  private chainId = '8453';
  private readonly providers = new Map<string, { url: string; provider: PostRpcProvider }>();
  private readonly tokens = new Map<string, TokenInfo | null>();
  private readonly questions: Questions;

  constructor(private readonly hooks: WalletHooks) {
    this.questions = hooks.questions ?? new Questions();
  }

  get currentChainId(): string {
    return this.chainId;
  }

  /** Answers one request of the page; never throws. */
  async handle(origin: string, method: string, params: unknown): Promise<WalletAnswer> {
    try {
      if (!this.hooks.anyPage && !isWalletOrigin(origin) && !this.hooks.allowed?.(origin)) {
        throw new WalletError(UNAUTHORIZED, 'Die Wallet der App gibt es nur für aero.xyz, app.uniswap.org, PancakeSwap, sushi.com, quickswap.exchange, app.camelot.exchange, phar.gg, ramses.xyz, blackhole.xyz, thena.fi, up33.io, fables.fi, app.fluxion.network, prjx.com, app.hyperswap.exchange, app.usenest.xyz, app.kittenswap.finance, hybra.finance, supernova.xyz, app.alandale.xyz, orca.so, raydium.io, jup.ag und DefiLlama.');
      }
      if (method.startsWith('solana_')) {
        if (!this.hooks.solana) throw new WalletError(UNSUPPORTED, 'Diese App-Version hat keine Solana-Wallet im Browser.');
        return { result: await this.hooks.solana.handle(method.slice('solana_'.length), Array.isArray(params) ? params[0] : params, origin) };
      }
      return await this.dispatch(method, Array.isArray(params) ? params : params === undefined ? [] : [params], origin);
    } catch (error) {
      if (error instanceof WalletError) return { error: { code: error.code, message: error.message, data: error.data } };
      if (error instanceof SolanaDappError) return { error: { code: error.code, message: error.message } };
      return { error: { code: INTERNAL, message: error instanceof Error ? error.message : String(error) } };
    }
  }

  private async dispatch(method: string, params: unknown[], origin: string): Promise<WalletAnswer> {
    const hex = `0x${BigInt(this.chainId).toString(16)}`;
    switch (method) {
      case 'eth_chainId':
        return { result: hex };
      case 'net_version':
        return { result: this.chainId };
      case 'eth_accounts': {
        const engine = this.hooks.engine();
        return { result: engine ? [engine.address] : [] };
      }
      case 'eth_requestAccounts':
        return { result: [this.requireEngine().address] };
      case 'wallet_requestPermissions':
      case 'wallet_getPermissions':
        return { result: this.hooks.engine() ? [{ parentCapability: 'eth_accounts', invoker: new URL(origin).origin }] : [] };
      case 'wallet_revokePermissions':
        return { result: null };
      case 'wallet_switchEthereumChain':
      case 'wallet_addEthereumChain':
        return this.switchChain(params[0]);
      case 'wallet_watchAsset':
        return { result: true };
      case 'eth_sendTransaction':
        return { result: await this.sendTransaction(params[0], origin) };
      case 'personal_sign':
        return { result: await this.personalSign(params, origin) };
      case 'eth_signTypedData_v4':
      case 'eth_signTypedData_v3':
        return { result: await this.signTypedData(params, origin) };
      case 'eth_sign':
      case 'eth_signTypedData':
      case 'eth_signTransaction':
      case 'eth_sendRawTransaction':
      case 'wallet_sendCalls':
      case 'wallet_getCapabilities':
        throw new WalletError(UNSUPPORTED, `${method} unterstützt die App nicht.`);
      default:
        if (READ_METHODS.has(method)) return this.read(method, params);
        throw new WalletError(UNSUPPORTED, `${method} unterstützt die App nicht.`);
    }
  }

  // ---------------------------------------------------------------- chain and reading

  private switchChain(param: unknown): WalletAnswer {
    const raw = (param as { chainId?: unknown } | null)?.chainId;
    if (typeof raw !== 'string' || !/^0x[0-9a-fA-F]{1,12}$/.test(raw)) throw new WalletError(INVALID_PARAMS, 'chainId fehlt.');
    const id = BigInt(raw).toString();
    if (!knownChainIds(this.hooks.settings).includes(id)) {
      throw new WalletError(UNKNOWN_CHAIN, `Chain ${id} unterstützt die App nicht.`);
    }
    if (id === this.chainId) return { result: null };
    this.chainId = id;
    return { result: null, events: [{ event: 'chainChanged', data: `0x${BigInt(id).toString(16)}` }] };
  }

  /** The request goes to the chain as it is; its answer (also an error with revert data) comes back as it is. */
  private async read(method: string, params: unknown[]): Promise<WalletAnswer> {
    let response;
    try {
      response = await this.provider(this.chainId).postRaw(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }));
    } catch (error) {
      throw new WalletError(INTERNAL, (error as { shortMessage?: string }).shortMessage ?? (error as Error).message);
    }
    let body: { result?: unknown; error?: { code?: unknown; message?: unknown; data?: unknown } };
    try {
      body = JSON.parse(response.body);
    } catch {
      throw new WalletError(INTERNAL, `RPC ${hostOf(response.url)} antwortet mit HTTP ${response.status}.`);
    }
    if (body.error) {
      const code = typeof body.error.code === 'number' ? body.error.code : INTERNAL;
      throw new WalletError(code, String(body.error.message ?? 'Fehler der RPC'), body.error.data);
    }
    return { result: body.result ?? null };
  }

  private provider(chainId: string): PostRpcProvider {
    const url = rpcUrlOf(this.hooks.settings, chainId);
    const known = this.providers.get(chainId);
    if (known && known.url === url) return known.provider;
    known?.provider.destroy();
    const provider = new PostRpcProvider(url, this.hooks.post, BigInt(chainId), {
      fallbacks: rpcFallbacksOf(this.hooks.settings, chainId),
      relayTransactions: publicRpcsOnly(this.hooks.settings, chainId),
      privateRoute: () => privateRouteFor(this.hooks.settings, chainId),
      onPrivate: (nonce) => this.hooks.engine()?.sendLock(chainId).sentPrivately(nonce),
      ownTxBlock: () => this.hooks.engine()?.sendLock(chainId).readTag ?? 'latest',
    });
    this.providers.set(chainId, { url, provider });
    return provider;
  }

  private requireEngine(): PageSigner {
    const engine = this.hooks.engine();
    if (!engine) throw new WalletError(UNAUTHORIZED, 'Richte zuerst die Wallet in der App ein.');
    return engine;
  }

  private requireOwnAddress(engine: PageSigner, address: unknown): void {
    if (address === undefined || address === null) return;
    if (typeof address !== 'string' || !isAddress(address) || getAddress(address) !== engine.address) {
      throw new WalletError(UNAUTHORIZED, 'Die Anfrage gilt einer anderen Adresse als der Wallet der App.');
    }
  }

  /**
   * Dialogs one after the other; the request is refused (4001) if the user says no. Each names the page that asks and
   * the account: the page on the screen may be another one by now.
   */
  private ask(request: ConfirmRequest, origin: string, account: string): Promise<void> {
    const lines = [...request.lines, `Seite: ${httpsHost(origin) ?? origin}`, `Konto: ${account}`];
    return this.questions.ask(async () => {
      if (!(await this.hooks.confirm({ ...request, lines: lines.map(plainLine), ...(request.warning ? { warning: plainLine(request.warning) } : {}) }))) throw new WalletError(USER_REJECTED, 'Abgelehnt.');
    });
  }

  // ---------------------------------------------------------------- transactions

  private async sendTransaction(param: unknown, origin: string): Promise<string> {
    const engine = this.requireEngine();
    const tx = (param ?? {}) as Record<string, unknown>;
    this.requireOwnAddress(engine, tx.from);
    const chainId = this.chainId;
    if (tx.chainId !== undefined && BigInt(String(tx.chainId)).toString() !== chainId) {
      throw new WalletError(INVALID_PARAMS, 'Die Transaktion ist für eine andere Chain.');
    }
    if (typeof tx.to !== 'string' || !isAddress(tx.to)) {
      throw new WalletError(INVALID_PARAMS, 'Transaktionen ohne Empfänger (neue Verträge) unterstützt die App nicht.');
    }
    const to = getAddress(tx.to);
    const value = tx.value === undefined || tx.value === null ? 0n : BigInt(String(tx.value));
    const data = typeof tx.data === 'string' ? tx.data : typeof tx.input === 'string' ? tx.input : '0x';
    if (!isHexString(data)) throw new WalletError(INVALID_PARAMS, 'Die Daten der Transaktion sind kein Hex.');

    const provider = this.provider(chainId);
    // a transaction that would fail is not offered at all
    let estimate: bigint;
    try {
      estimate = BigInt(
        await provider.send('eth_estimateGas', [{ from: engine.address, to, value: toHex(value), data }]),
      );
    } catch (error) {
      throw new WalletError(INTERNAL, `Die Transaktion würde fehlschlagen: ${shortError(error)}`);
    }
    const given = tx.gas ?? tx.gasLimit;
    let gasLimit = (estimate * 12n) / 10n + 10_000n;
    if (given !== undefined && given !== null && BigInt(String(given)) > gasLimit) gasLimit = BigInt(String(given));
    // never above what a block holds (HyperEVM: 3 million, 30 million with big blocks), the node would refuse it
    const bigBlocks = await usesBigBlocks(provider, chainId, engine.address);
    // larger than a small block of HyperEVM: the wallet moves to the big blocks for it (and back once it is mined)
    let blockSwitch: ReturnType<Engine['bigBlockSwitch']> | undefined;
    try {
      gasLimit = fitGasLimit(chainId, estimate, gasLimit, bigBlocks);
    } catch (error) {
      blockSwitch = error instanceof BlockGasError && error.fitsBigBlock ? engine.bigBlockSwitch?.(chainId) : undefined;
      if (!blockSwitch) throw new WalletError(INTERNAL, error instanceof Error ? error.message : String(error));
      gasLimit = fitGasLimit(chainId, estimate, gasLimit, true);
    }
    // what it would really move: played by the node while the rest is read
    const preview = within(previewTx(provider, { from: engine.address, to, value, data }), PREVIEW_MS, { state: 'unknown' } as TxPreview);
    const block = await provider.getBlock('latest');
    const baseFee = block?.baseFeePerGas ?? 0n;
    let tip: bigint;
    try {
      tip = BigInt(await provider.send('eth_maxPriorityFeePerGas', []));
    } catch {
      tip = 1_000_000n; // 0.001 gwei
    }
    const maxFee = baseFee * 2n + tip;

    const info = chainInfo(chainId);
    const gasSymbol = info?.gasSymbol ?? 'ETH';
    const described = await this.describe(provider, engine.address, to, value, data);
    const played = await preview;
    const priced = new Set<string | undefined>();
    const moved = await previewWords(
      played,
      async (token) => {
        const meta: TokenInfo = token ? await this.token(provider, token) : { symbol: gasSymbol, decimals: 18 };
        if (meta.unread) return undefined;
        const usd = await within(this.hooks.usd?.(chainId, token) ?? Promise.resolve(undefined), PRICE_MS, undefined);
        if (usd !== undefined) priced.add(token);
        return { ...meta, usd };
      },
      formatAmount,
      money,
    );
    const lines = [...described.lines, ...moved];
    const warnings = [...described.warnings, ...(await this.previewWarnings(provider, engine.address, played, to, data, described)), ...worthlessGain(played, priced)];
    if (value > 0n) lines.push(`Betrag: ${formatAmount(value, 18)} ${gasSymbol}`);
    lines.push(`Netzwerk: ${chainLabel(chainId)}`, `An: ${to}`, `Gas: höchstens ${formatAmount(gasLimit * maxFee, 18)} ${gasSymbol}`);
    if (blockSwitch) {
      lines.push(
        `Große Blöcke: Die Transaktion braucht ${Number(estimate).toLocaleString('de-DE')} Gas, mehr als ein kleiner Block von ` +
          `${chainLabel(chainId)} fasst. Die App schaltet die Wallet dafür auf große Blöcke (bis zu einer Minute warten) und danach ` +
          'wieder zurück. Kennt HyperCore die Wallet noch nicht, sendet sie vorher 0,1 HYPE dorthin.',
      );
    }
    await this.ask({
      title: described.lines.length ? 'Transaktion senden?' : 'Unbekannte Transaktion senden?',
      lines,
      warning: warnings.join(' ') || undefined,
      action: 'Senden',
    }, origin, engine.address);

    if (blockSwitch && !(await blockSwitch.enable(estimate, provider))) {
      throw new WalletError(INTERNAL, 'Große Blöcke ließen sich nicht einschalten, die Transaktion ist nicht gesendet (Grund im Protokoll).');
    }
    const signer = engine.signerOn(provider);
    const lock = engine.sendLock(chainId);
    const hash = await lock.run(async () => {
      const nonce = await nextNonce(provider, engine.address, lock);
      const raw = await signer.signTransaction({
        type: 2,
        chainId: BigInt(chainId),
        nonce,
        to,
        value,
        data,
        gasLimit,
        maxFeePerGas: maxFee,
        maxPriorityFeePerGas: tip,
      });
      const signedHash = Transaction.from(raw).hash!;
      try {
        await broadcast(provider, raw, () => this.hooks.log(`Browser: ${chainLabel(chainId)} antwortet beim Senden nicht, die Transaktion ist vielleicht trotzdem unterwegs: ${signedHash}`));
      } catch (error) {
        throw new WalletError(INTERNAL, `Senden fehlgeschlagen: ${shortError(error)}`);
      }
      lock.report?.(signedHash, { kind: 'Im Browser', title: described.lines[0] });
      const given = approvalIn(to, data);
      if (given) this.hooks.approved?.({ chainId, ...given, at: Date.now() });
      return signedHash;
    });
    this.hooks.log(`Browser: Transaktion auf ${chainLabel(chainId)} gesendet (${described.lines[0] ?? 'Vertragsaufruf'}): ${hash}`);
    void this.watch(chainId, hash, engine.address).then(() => blockSwitch?.release(provider));
    return hash;
  }

  /** What the preview shows that the call itself does not say: rights given away on the side, everything gone for nothing. */
  private async previewWarnings(provider: JsonRpcApiProvider, account: string, preview: TxPreview, to: string, data: string, described: Described): Promise<string[]> {
    if (preview.state !== 'ok') return [];
    const out: string[] = [];
    const asked = approvalIn(to, data);
    const added = await newRights(preview.rights, (right) => {
      const token = new Contract(right.token, RIGHTS_ABI, provider);
      return right.amount === undefined ? token.isApprovedForAll(account, right.spender) : token.allowance(account, right.spender);
    });
    for (const right of added) {
      if (asked && getAddress(asked.token) === right.token) continue;
      const meta = await this.token(provider, right.token).catch(() => undefined);
      out.push(`Nebenbei darf ${right.spender} danach ${right.amount === undefined ? 'alle deine NFTs' : (right.amount > UNLIMITED ? 'unbegrenzt viel' : meta ? amountOf(right.amount, meta) : 'eine unbekannte Menge')} ${meta?.symbol ?? `von ${right.token}`} aus deiner Wallet nehmen.`);
    }
    if (onlyGives(preview)) {
      if (described.router) out.push('ACHTUNG: Du gibst etwas her und bekommst nichts zurück. Bei einem Tausch heißt das: Der Erlös geht an jemand anderen.');
      else if (described.unknown) out.push('Du gibst etwas her und bekommst nichts zurück. Lehn ab, wenn du das nicht willst.');
    }
    return out;
  }

  /** Waits for the receipt; positions minted to the wallet go to the app. */
  private async watch(chainId: string, hash: string, account: string): Promise<void> {
    const provider = this.provider(chainId);
    const end = Date.now() + 20 * 60_000;
    while (Date.now() < end) {
      let receipt;
      try {
        receipt = await provider.getTransactionReceipt(hash);
      } catch {
        receipt = null; // network hiccup: ask again
      }
      if (receipt) {
        this.outcome(chainId, hash, receipt, account);
        return;
      }
      await sleep(3000);
    }
  }

  /**
   * Looks at a transaction of the browser again whose outcome the app did not see (closed in the meantime, or an
   * older version of the app): positions it created for the wallet go to the app. False if it is not mined.
   */
  async recheck(chainId: string, hash: string): Promise<boolean> {
    const engine = this.hooks.engine();
    if (!engine) return false;
    const receipt = await this.provider(chainId).getTransactionReceipt(hash);
    if (!receipt) return false;
    this.outcome(chainId, hash, receipt, engine.address);
    return true;
  }

  private outcome(
    chainId: string,
    hash: string,
    receipt: { status: number | null; logs: readonly { address: string; topics: readonly string[] }[] },
    account: string,
  ): void {
    this.hooks.checked?.(hash);
    if (receipt.status !== 1) {
      this.hooks.log(`Browser: Transaktion ${hash} auf ${chainLabel(chainId)} ist fehlgeschlagen.`, true);
      return;
    }
    for (const dex of BOT_DEX_IDS) {
      const npm = dexContractsOn(dex, chainId, this.hooks.contracts).positionManager;
      if (!npm) continue;
      const ids = mintedPositions(receipt.logs, npm, account);
      if (ids.length) {
        const name = dex === 'aero' ? 'Position' : `${dexInfo(dex).name}-Position`;
        this.hooks.log(`Browser: neue ${name} ${ids.map((tokenId) => `#${tokenId}`).join(', ')} auf ${chainLabel(chainId)} erkannt.`);
      }
      for (const tokenId of ids) this.hooks.minted(chainId, tokenId, dex);
    }
  }

  /** Plain words for a call to the contracts aero.xyz and Uniswap use; warnings for everything unusual. */
  private async describe(
    provider: JsonRpcApiProvider,
    account: string,
    to: string,
    value: bigint,
    data: string,
  ): Promise<Described> {
    const out: Described = { lines: [], warnings: [] };
    const npm = getAddress(this.hooks.contracts.positionManager);
    const uniswap = dexContractsOn('uniswap-v3', this.chainId, this.hooks.contracts);
    const uniNpm = uniswap.positionManager ? getAddress(uniswap.positionManager) : undefined;
    const pancake = dexContractsOn('pancake-v3', this.chainId, this.hooks.contracts);
    const pancakeNpm = pancake.positionManager ? getAddress(pancake.positionManager) : undefined;
    if (data === '0x') {
      out.lines.push(`Überweisung an ${to}`);
      out.warnings.push('Das Geld verlässt die Wallet.');
      return out;
    }
    if (to === npm) {
      await this.describeNpm(provider, account, data, out);
      return out;
    }
    if (uniNpm && to === uniNpm) {
      await this.describeNpm(provider, account, data, out, 0, UNI_NPM, 'Uniswap');
      return out;
    }
    if (pancakeNpm && to === pancakeNpm) {
      // PancakeSwap's position manager is Uniswap's (a fork): the same calls
      await this.describeNpm(provider, account, data, out, 0, UNI_NPM, 'PancakeSwap');
      return out;
    }
    const names: Record<string, string> = {
      [getAddress(this.hooks.contracts.swapRouter)]: 'Aero-Router',
      [getAddress(AERO_SWAP_ROUTER)]: 'Aero-Router',
      [getAddress(AERO_METAQUOTER)]: 'Aero-Quoter',
      [getAddress(PERMIT2)]: 'Permit2 von Uniswap',
    };
    if (uniswap.swapRouter) names[getAddress(uniswap.swapRouter)] = 'Uniswap-Router';
    if (pancake.swapRouter) names[getAddress(pancake.swapRouter)] = 'PancakeSwap-Router';
    const v4 = dexContractsOn('uniswap-v4', this.chainId, this.hooks.contracts);
    if (v4.positionManager) names[getAddress(v4.positionManager)] = 'Positionsmanager von Uniswap V4';
    if (v4.swapRouter) names[getAddress(v4.swapRouter)] = 'Universal Router von Uniswap';
    let parsed;
    try {
      parsed = ROUTER.parseTransaction({ data, value });
    } catch {
      parsed = null;
    }
    if (parsed?.name === 'exactInputSingle' && names[to] === 'Aero-Router') {
      const p = parsed.args[0];
      const tokenIn = await this.token(provider, p.tokenIn);
      const tokenOut = await this.token(provider, p.tokenOut);
      out.lines.push(
        `Tausch: ${amountOf(p.amountIn, tokenIn)} ${tokenIn.symbol} gegen mindestens ${amountOf(p.amountOutMinimum, tokenOut)} ${tokenOut.symbol}`,
      );
      if (getAddress(p.recipient) !== account) out.warnings.push(`Der Erlös geht an eine andere Adresse (${p.recipient}).`);
      return out;
    }
    if (to === getAddress(PERMIT2)) {
      try {
        parsed = PERMIT2_IFACE.parseTransaction({ data, value });
      } catch {
        parsed = null;
      }
      if (parsed?.name === 'approve') {
        // Permit2 allowance: the token allowed Permit2 before, now Permit2 lets a contract take it
        const token = await this.token(provider, parsed.args[0]);
        const spender = getAddress(parsed.args[1]);
        const amount: bigint = parsed.args[2];
        const until = new Date(Number(parsed.args[3]) * 1000).toLocaleDateString('de-DE');
        out.lines.push(
          `Freigabe über Permit2: ${amount >= UNLIMITED ? 'unbegrenzt' : amountOf(amount, token)} ${token.symbol} für ${names[spender] ? `den ${names[spender]}` : spender} bis ${until}`,
        );
        if (!names[spender]) {
          out.warnings.push(`Freigabe für einen Vertrag, den die App nicht kennt (${spender}). Nur bestätigen, wenn du das gerade auf der Seite ausgelöst hast.`);
        }
        return out;
      }
    }
    const weth = this.wrappedGas();
    if (weth && to === weth && (data.startsWith(WRAP) || (data.startsWith(UNWRAP) && data.length === 74))) {
      const gas = chainInfo(this.chainId)?.gasSymbol ?? 'ETH';
      const wraps = data.startsWith(WRAP);
      const amount = formatAmount(wraps ? value : BigInt(`0x${data.slice(10)}`), 18);
      out.lines.push(wraps ? `${amount} ${gas} in W${gas} umwandeln (1:1)` : `${amount} W${gas} in ${gas} umwandeln (1:1)`);
      return out;
    }
    try {
      parsed = ERC20.parseTransaction({ data, value });
    } catch {
      parsed = null;
    }
    if (parsed?.name === 'approve') {
      const token = await this.token(provider, to);
      const spender = getAddress(parsed.args[0]);
      const amount: bigint = parsed.args[1];
      const spenderName =
        spender === npm
          ? 'den Positionsmanager von Aero'
          : spender === uniNpm
            ? 'den Positionsmanager von Uniswap'
            : spender === pancakeNpm
              ? 'den Positionsmanager von PancakeSwap'
              : names[spender]
              ? `den ${names[spender]}`
              : spender;
      out.lines.push(
        `Freigabe: ${amount >= UNLIMITED ? 'unbegrenzt' : `${amountOf(amount, token)}`} ${token.symbol} für ${spenderName}`,
      );
      if (spender !== npm && spender !== uniNpm && spender !== pancakeNpm && !names[spender]) {
        out.warnings.push(`Freigabe für einen Vertrag, den die App nicht kennt (${spender}). Nur bestätigen, wenn du das gerade auf der Seite ausgelöst hast.`);
      }
      return out;
    }
    if (parsed?.name === 'transfer') {
      const token = await this.token(provider, to);
      out.lines.push(`Überweisung: ${amountOf(parsed.args[1], token)} ${token.symbol} an ${parsed.args[0]}`);
      out.warnings.push('Die Token verlassen die Wallet.');
      return out;
    }
    try {
      parsed = GAUGE.parseTransaction({ data, value });
    } catch {
      parsed = null;
    }
    // (a contract names its functions as it likes: only the one that really stakes this position is called that)
    if ((parsed?.name === 'deposit' || parsed?.name === 'withdraw') && (await this.stakesPosition(provider, to, parsed.args[0] as bigint))) {
      out.lines.push(parsed.name === 'deposit' ? `Position #${parsed.args[0]} staken` : `Position #${parsed.args[0]} entstaken`);
      return out;
    }
    const known = names[to];
    out.lines.push(`Aufruf an ${known ?? 'einen Vertrag'} (Funktion ${data.slice(0, 10)})`);
    out.unknown = !known;
    out.router = known?.includes('Router') ?? false;
    if (!known) out.warnings.push('Die App kennt diesen Vertrag nicht. Nur bestätigen, wenn du diese Aktion gerade auf der Seite ausgelöst hast.');
    return out;
  }

  private async describeNpm(
    provider: JsonRpcApiProvider,
    account: string,
    data: string,
    out: Described,
    depth = 0,
    iface: Interface = NPM,
    dexName = 'Aero',
  ): Promise<void> {
    let call;
    try {
      call = iface.parseTransaction({ data });
    } catch {
      call = null;
    }
    if (!call) {
      out.lines.push(`Aufruf an den Positionsmanager von ${dexName} (Funktion ${data.slice(0, 10)})`);
      return;
    }
    const p = call.args[0];
    switch (call.name) {
      case 'multicall':
        if (depth > 0) break;
        for (const inner of call.args[0] as string[]) await this.describeNpm(provider, account, inner, out, depth + 1, iface, dexName);
        return;
      case 'refundETH':
        out.lines.push('Übriges ETH zurück an die Wallet');
        return;
      case 'unwrapWETH9':
      case 'sweepToken':
        out.lines.push('Restbetrag auszahlen');
        if (getAddress(call.args[call.args.length - 1]) !== account) {
          out.warnings.push(`Der Restbetrag geht an eine andere Adresse (${call.args[call.args.length - 1]}).`);
        }
        return;
      case 'mint': {
        const [t0, t1] = [await this.token(provider, p.token0), await this.token(provider, p.token1)];
        const lower = priceAt(Number(p.tickLower), t0.decimals, t1.decimals);
        const upper = priceAt(Number(p.tickUpper), t0.decimals, t1.decimals);
        out.lines.push(
          `Neue ${dexName === 'Aero' ? '' : `${dexName}-`}Position ${t0.symbol}/${t1.symbol}`,
          `Einsatz bis zu ${amountOf(p.amount0Desired, t0)} ${t0.symbol} + ${amountOf(p.amount1Desired, t1)} ${t1.symbol}`,
          `Range: ${formatPrice(lower)} – ${formatPrice(upper)} ${t1.symbol} je ${t0.symbol}`,
        );
        if (getAddress(p.recipient) !== account) out.warnings.push(`Die Position geht an eine andere Adresse (${p.recipient}).`);
        return;
      }
      case 'increaseLiquidity':
        out.lines.push(`Liquidität zu Position #${p.tokenId} hinzufügen`);
        return;
      case 'decreaseLiquidity':
        out.lines.push(`Liquidität aus Position #${p.tokenId} abziehen`);
        return;
      case 'collect':
        out.lines.push(`Token und Gebühren der Position #${p.tokenId} auszahlen`);
        if (getAddress(p.recipient) !== account && BigInt(p.recipient) !== 0n) {
          out.warnings.push(`Die Auszahlung geht an eine andere Adresse (${p.recipient}).`);
        }
        return;
      case 'burn':
        out.lines.push(`Leere Position #${call.args[0]} löschen`);
        return;
      case 'approve':
        {
          const spender = getAddress(call.args[0]);
          if (BigInt(spender) === 0n) {
            out.lines.push(`Freigabe der Position #${call.args[1]} entziehen`);
            return;
          }
          const stakes = await this.stakesPosition(provider, spender, call.args[1] as bigint);
          out.lines.push(`Position #${call.args[1]} freigeben für ${spender}${stakes ? ' (zum Staken)' : ''}`);
          if (!stakes) out.warnings.push('ACHTUNG: Dieser Vertrag darf die Position danach an sich nehmen, mit allem, was darin liegt. Er ist nicht der Staking-Vertrag ihres Pools.');
        }
        return;
      case 'transferFrom':
      case 'safeTransferFrom':
        out.lines.push(`Position #${call.args[2]} übertragen an ${call.args[1]}`);
        out.warnings.push('Die Position verlässt die Wallet.');
        return;
      case 'setApprovalForAll':
        out.lines.push(`${call.args[1] ? 'Alle Positionen freigeben' : 'Freigabe aller Positionen entziehen'} für ${call.args[0]}`);
        if (call.args[1]) out.warnings.push('Der Vertrag darf dann über alle Positionen der Wallet verfügen.');
        return;
      default:
        break;
    }
    out.lines.push(`Positionsmanager: ${call.name}`);
  }

  private wrappedGas(): string | undefined {
    const own = chainInfo(this.chainId)?.gasSymbol === 'ETH' ? this.hooks.contracts.wrappedGas : undefined;
    return own ? getAddress(own) : knownWeth(this.chainId);
  }

  /** Does this contract stake the position? The position's own pool names its gauge; no answer counts as no. */
  private async stakesPosition(provider: JsonRpcApiProvider, contract: string, tokenId: bigint): Promise<boolean> {
    const asked = BOT_DEX_IDS.map(async (dex) => {
      const npm = dexContractsOn(dex, this.chainId, this.hooks.contracts).positionManager;
      if (!npm) return false;
      try {
        const adapter = dexAdapter(dex);
        const position = await new Contract(npm, adapter.positionManagerAbi, provider).positions!(tokenId);
        const factory = new Contract(await factoryOf(adapter, npm, provider), adapter.factoryAbi, provider);
        const pool = await adapter.poolOf(factory, position.token0, position.token1, adapter.positionKey(position));
        return BigInt(pool) !== 0n && getAddress(await adapter.gaugeOf(pool, provider)) === getAddress(contract);
      } catch {
        return false;
      }
    });
    return (await Promise.all(asked)).some(Boolean);
  }

  private async token(provider: JsonRpcApiProvider, address: string): Promise<TokenInfo> {
    const key = `${provider._network.chainId}:${getAddress(address)}`;
    const known = this.tokens.get(key);
    if (known) return known;
    const contract = new Contract(address, ERC20_ABI, provider);
    try {
      const info = { symbol: tokenName(String(await contract.symbol())), decimals: Number(await contract.decimals()) };
      this.tokens.set(key, info);
      return info;
    } catch {
      return { symbol: `${address.slice(0, 6)}…${address.slice(-4)}`, decimals: 18, unread: true };
    }
  }

  // ---------------------------------------------------------------- signatures

  private async personalSign(params: unknown[], origin: string): Promise<string> {
    const engine = this.requireEngine();
    // [message, address]; some pages send them the other way round
    const [first, second] = params;
    const firstIsOwn = typeof first === 'string' && isAddress(first) && getAddress(first) === engine.address;
    const message = firstIsOwn ? second : first;
    this.requireOwnAddress(engine, firstIsOwn ? first : second);
    if (typeof message !== 'string') throw new WalletError(INVALID_PARAMS, 'Nachricht fehlt.');
    const bytes = isHexString(message) ? getBytes(message) : new TextEncoder().encode(message);
    const text = readableText(bytes);
    const lines = text !== undefined ? clip(text, 900).split('\n') : [`Daten: ${clip(message, 200)}`];
    let warning: string | undefined;
    const signIn = text?.match(/^(\S+) wants you to sign in/);
    // a sign-in (SIWE) must name the page that asks for it, not another site
    const signInSite = `https://${signIn?.[1] ?? ''}`;
    const sameSite = httpsHost(signInSite) === httpsHost(origin) || (isAeroOrigin(signInSite) && isAeroOrigin(origin));
    if (signIn && !sameSite) {
      warning = `Die Anmeldung gilt einer anderen Seite (${signIn[1]}).`;
    }
    // 32 bytes nobody can read may be the hash of an order or a transaction: a signature under it is a blank cheque
    if (text === undefined) warning = bytes.length === 32 ? 'Unlesbare Prüfsumme: Dahinter kann sich ein Verkauf deiner Token verstecken. Keine seriöse Seite braucht das zum Anmelden, lehn im Zweifel ab.' : 'Unlesbare Daten. Nur bestätigen, wenn du das gerade auf der Seite ausgelöst hast.';
    await this.ask({ title: 'Nachricht signieren?', lines, warning, action: 'Signieren' }, origin, engine.address);
    return engine.signerOn(this.provider(this.chainId)).signMessage(bytes);
  }

  private async signTypedData(params: unknown[], origin: string): Promise<string> {
    const engine = this.requireEngine();
    const [address, raw] = params;
    this.requireOwnAddress(engine, address);
    let typed: { domain?: Record<string, unknown>; types?: Record<string, TypedDataField[]>; primaryType?: string; message?: Record<string, unknown> };
    try {
      typed = typeof raw === 'string' ? JSON.parse(raw) : (raw as typeof typed);
    } catch {
      throw new WalletError(INVALID_PARAMS, 'Die Daten zum Signieren sind kein JSON.');
    }
    if (!typed?.types || !typed.primaryType || !typed.message) throw new WalletError(INVALID_PARAMS, 'Unvollständige Daten zum Signieren.');
    const domain = typed.domain ?? {};
    // what is signed is worked out from the types, not from the name the page gives it: both must be the same, or a
    // permission could come along as a "login"
    const types = neededTypes(typed.primaryType, typed.types);
    let signed: string | undefined;
    try {
      signed = TypedDataEncoder.from(types).primaryType;
    } catch {
      // told below
    }
    if (signed !== typed.primaryType) throw new WalletError(INVALID_PARAMS, 'Die Daten zum Signieren passen nicht zu dem, was die Seite angibt. Zur Sicherheit wird nichts unterschrieben.');
    const lines: string[] = [];
    const warnings: string[] = [];
    // Hyperliquid's own actions carry the id 1337 of HyperCore, wherever the wallet is
    const core = typed.primaryType === 'Agent' && domain.name === L1_DOMAIN.name && Number(domain.chainId) === L1_DOMAIN.chainId;
    if (!core && domain.chainId !== undefined && BigInt(String(domain.chainId)).toString() !== this.chainId) {
      warnings.push(`Die Signatur gilt für ${chainLabel(BigInt(String(domain.chainId)))}, nicht für ${chainLabel(this.chainId)}.`);
    }
    const provider = this.provider(this.chainId);
    const message = typed.message;
    if (/^Permit(Single|Batch|TransferFrom|BatchTransferFrom)?$/.test(typed.primaryType)) {
      lines.push(...(await this.describePermit(provider, typed.primaryType, domain, message)));
      warnings.push('Eine Freigabe-Signatur erlaubt dem genannten Vertrag, Token aus der Wallet zu nehmen.');
    } else if (core) {
      // Ramses, Nest and the others on HyperEVM ask for it before they open a position (it needs a large block)
      const on = blockSwitchOf(String(message.connectionId ?? ''));
      if (on === undefined) {
        lines.push('Aktion auf Hyperliquid (HyperCore)', `Kennung: ${String(message.connectionId ?? '')}`);
        warnings.push('Die Seite zeigt nur eine Prüfsumme, nicht was sie auslöst: Es kann jede Aktion auf deinem Hyperliquid-Konto sein, auch eine Order. Nur bestätigen, wenn du sie dort gerade selbst angestoßen hast.');
      } else {
        lines.push(on ? 'Große Blöcke auf HyperEVM einschalten' : 'Große Blöcke auf HyperEVM ausschalten', on ? 'Nötig für große Transaktionen wie das Anlegen einer Position. Kostet nichts und bewegt kein Geld.' : 'Zurück auf die schnellen kleinen Blöcke. Kostet nichts und bewegt kein Geld.');
      }
    } else {
      lines.push(`${typed.primaryType} für ${String(domain.name ?? 'unbekannt')}`);
      const order = await this.describeOrder(provider, engine.address, message);
      lines.push(...order.lines, ...clip(JSON.stringify(message, null, 1), order.lines.length ? 300 : 900).split('\n'));
      warnings.push(...order.warnings);
      // what is signed here needs no transaction any more: whoever has it can use it
      if (!order.warnings.length && domain.verifyingContract !== undefined) {
        warnings.push('Diese Unterschrift kann ein Auftrag sein (zum Beispiel ein Verkauf). Wer sie hat, kann sie ohne dich einlösen. Nur unterschreiben, wenn du genau das gerade auf der Seite ausgelöst hast.');
      }
    }
    lines.push(`Netzwerk: ${core ? 'Hyperliquid' : chainLabel(this.chainId)}`);
    if (domain.verifyingContract && !core) lines.push(`Vertrag: ${String(domain.verifyingContract)}`);
    await this.ask({ title: 'Daten signieren?', lines, warning: warnings.join(' ') || undefined, action: 'Signieren' }, origin, engine.address);
    this.notePermit(domain, message);
    return engine.signerOn(provider).signTypedData(domain as never, types, message);
  }

  /**
   * What an order to sign gives away and brings, for the usual kinds (Seaport's offer and consideration, and orders that
   * name a selling and a buying token): a wallet is emptied with an order that sells everything for nothing.
   */
  private async describeOrder(provider: JsonRpcApiProvider, account: string, message: Record<string, unknown>): Promise<Described> {
    const out: Described = { lines: [], warnings: [] };
    const text = (value: unknown) => (typeof value === 'string' && isAddress(value) ? getAddress(value) : undefined);
    const big = (value: unknown): bigint | undefined => {
      try {
        return value === undefined || value === null ? undefined : BigInt(String(value));
      } catch {
        return undefined;
      }
    };
    const words = async (token: string | undefined, amount: bigint | undefined, nft?: bigint): Promise<string> => {
      if (nft !== undefined) return `NFT #${nft} von ${token ?? '?'}`;
      if (!token || BigInt(token) === 0n) return `${formatAmount(amount ?? 0n, 18)} ${chainInfo(this.chainId)?.gasSymbol ?? 'ETH'}`;
      const meta = await this.token(provider, token);
      return `${amount !== undefined && amount >= UNLIMITED ? 'alle' : amountOf(amount ?? 0n, meta)} ${meta.symbol}`;
    };
    if (Array.isArray(message.offer) && Array.isArray(message.consideration)) {
      // Seaport: itemType 0 coin, 1 token, 2 and more NFTs
      const item = (entry: Record<string, unknown>) => words(text(entry.token), big(entry.startAmount), Number(entry.itemType) >= 2 ? big(entry.identifierOrCriteria) : undefined);
      const offered = (message.offer as Record<string, unknown>[]).slice(0, 8);
      const mine = (message.consideration as Record<string, unknown>[]).filter((entry) => text(entry.recipient) === account).slice(0, 8);
      if (offered.length) out.lines.push(`Du gibst: ${(await Promise.all(offered.map(item))).join(' + ')}`);
      out.lines.push(mine.length ? `Du bekommst: ${(await Promise.all(mine.map(item))).join(' + ')}` : 'Du bekommst: nichts');
      out.warnings.push('Das ist ein Verkaufsauftrag. Mit deiner Unterschrift kann ihn jeder ohne dich ausführen.');
      if (offered.length && !mine.some((entry) => (big(entry.startAmount) ?? 0n) > 0n)) out.warnings.unshift('ACHTUNG: Du würdest alles Genannte verschenken. So leeren Betrüger Wallets.');
      return out;
    }
    const sell = text(message.sellToken) ?? text(message.makerAsset) ?? text(message.makerToken) ?? text(message.inputToken);
    if (sell) {
      const buy = text(message.buyToken) ?? text(message.takerAsset) ?? text(message.takerToken) ?? text(message.outputToken);
      out.lines.push(`Du gibst: ${await words(sell, big(message.sellAmount) ?? big(message.makingAmount) ?? big(message.makerAmount) ?? big(message.inputAmount))}`);
      const least = big(message.buyAmount) ?? big(message.takingAmount) ?? big(message.takerAmount) ?? big(message.outputAmount);
      out.lines.push(buy ? `Du bekommst mindestens: ${await words(buy, least)}` : 'Du bekommst: steht nicht im Auftrag');
      const receiver = text(message.receiver) ?? text(message.recipient);
      if (receiver && BigInt(receiver) !== 0n && receiver !== account) out.warnings.push(`ACHTUNG: Der Erlös geht an eine andere Adresse (${receiver}).`);
      if (!least) out.warnings.push('ACHTUNG: Der Auftrag verlangt keinen Mindestbetrag.');
      out.warnings.push('Das ist ein Tauschauftrag. Mit deiner Unterschrift kann ihn jemand ohne dich ausführen.');
    }
    return out;
  }

  /** A signed permit lets its spender take tokens like an approval: noted for the list of approvals. */
  private notePermit(domain: Record<string, unknown>, message: Record<string, unknown>): void {
    const spender = message.spender;
    if (typeof spender !== 'string') return;
    const chainId = domain.chainId === undefined ? this.chainId : BigInt(String(domain.chainId)).toString();
    const details = [message.details as Record<string, unknown> | Record<string, unknown>[] | undefined].flat();
    for (const item of details) if (typeof item?.token === 'string') this.hooks.approved?.({ chainId, kind: 'permit2', token: item.token, spender, at: Date.now() });
    if (!details[0] && message.value !== undefined && typeof domain.verifyingContract === 'string') {
      this.hooks.approved?.({ chainId, kind: 'token', token: domain.verifyingContract, spender, at: Date.now() });
    }
  }

  private async describePermit(
    provider: JsonRpcApiProvider,
    primaryType: string,
    domain: Record<string, unknown>,
    message: Record<string, unknown>,
  ): Promise<string[]> {
    const lines: string[] = [];
    const spender = String(message.spender ?? '');
    const entries: { token: string; amount: unknown }[] = [];
    const details = message.details as Record<string, unknown> | Record<string, unknown>[] | undefined;
    const permitted = message.permitted as Record<string, unknown> | Record<string, unknown>[] | undefined;
    for (const item of [details, permitted].flat()) {
      if (item && typeof item.token === 'string') entries.push({ token: item.token, amount: item.amount });
    }
    // ERC-2612: the token is the signing contract itself
    if (!entries.length && typeof domain.verifyingContract === 'string' && message.value !== undefined) {
      entries.push({ token: domain.verifyingContract, amount: message.value });
    }
    for (const entry of entries) {
      if (!isAddress(entry.token)) continue;
      const token = await this.token(provider, entry.token);
      const amount = BigInt(String(entry.amount ?? 0));
      lines.push(`Freigabe: ${amount >= UNLIMITED ? 'unbegrenzt' : amountOf(amount, token)} ${token.symbol}`);
    }
    if (!entries.length) lines.push(`Freigabe (${primaryType})`);
    if (spender) lines.push(`für ${spender}`);
    return lines;
  }
}

/** Event of the CL gauge when a position is staked: caller, owner of the stake, position. */
export const GAUGE_DEPOSIT_TOPIC = id('Deposit(address,address,uint256,uint128)');

/**
 * Ids of the positions a transaction created for `account`: minted on the position manager (Transfer from the
 * zero address) and then either in the wallet (minted to it or passed on to it) or staked for it in a gauge.
 * aero.xyz can mint and stake in one step through a helper contract; the position then never reaches the
 * wallet, only the gauge's Deposit event names the wallet as owner.
 */
export function mintedPositions(
  logs: readonly { address: string; topics: readonly string[] }[],
  positionManager: string,
  account: string,
): string[] {
  const npm = positionManager.toLowerCase();
  const me = BigInt(account);
  const minted = new Set<string>();
  const mine = new Set<string>();
  for (const log of logs) {
    if (log.address.toLowerCase() !== npm || log.topics[0] !== TRANSFER_TOPIC || log.topics.length !== 4) continue;
    const tokenId = BigInt(log.topics[3]!).toString();
    if (BigInt(log.topics[1]!) === 0n) minted.add(tokenId);
    if (BigInt(log.topics[2]!) === me) mine.add(tokenId);
  }
  for (const log of logs) {
    if (log.topics[0] !== GAUGE_DEPOSIT_TOPIC || log.topics.length !== 4) continue;
    if (BigInt(log.topics[2]!) === me) mine.add(BigInt(log.topics[3]!).toString());
  }
  return [...minted].filter((tokenId) => mine.has(tokenId));
}

function toHex(value: bigint): string {
  return `0x${value.toString(16)}`;
}

function formatAmount(value: bigint, decimals: number): string {
  const number = Number(formatUnits(value, decimals));
  if (number !== 0 && Math.abs(number) < 0.000001) return '< 0,000001';
  // (six digits would round 1.234.567 to 1.234.570)
  return number.toLocaleString('de-DE', Math.abs(number) >= 1000 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 6 });
}

function formatPrice(value: number): string {
  if (!Number.isFinite(value)) return '∞';
  if (value === 0) return '0';
  return value.toLocaleString('de-DE', { maximumSignificantDigits: 6 });
}

/** Price of token0 in token1 at a tick. */
function priceAt(tick: number, decimals0: number, decimals1: number): number {
  const sqrt = sqrtPriceAtTick(tick);
  return sqrt * sqrt * 10 ** (decimals0 - decimals1);
}

/** The bytes as text if they are readable UTF-8 (a sign-in message), else undefined. */
function readableText(bytes: Uint8Array): string | undefined {
  let text: string;
  try {
    text = toUtf8String(bytes);
  } catch {
    return undefined;
  }
  // eslint-disable-next-line no-control-regex
  return /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text) ? undefined : text;
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)} …` : text;
}

function shortError(error: unknown): string {
  const e = error as { shortMessage?: string; message?: string; info?: { error?: { message?: string } }; error?: { message?: string } };
  return e?.info?.error?.message ?? e?.error?.message ?? e?.shortMessage ?? e?.message ?? String(error);
}
