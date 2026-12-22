import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { NATIVE, SOLANA_CHAIN_ID, parseChains, parseQuote, parseToken, relaySolanaStep, sameAddress } from '../src/app/relay.ts';
import { SOURCE_PROGRAMS, parseJupiterQuote, parseRaydiumQuote, parseRelaySolanaQuote } from '../src/app/solana-swap.ts';
import { parseJupiterHoldings, rawAmount } from '../src/app/solana-wallet.ts';
import { packKeys, unpackKeys } from '../src/app/vault-secret.ts';
import { WalletHistory } from '../src/app/wallet-history.ts';
import { decodeBase64, decodeBase58, encodeBase58 } from '../src/solana/base.ts';
import { SolanaGuardError, checkMessage, checkSimulation } from '../src/solana/guard.ts';
import { newSolanaKeypair } from '../src/solana/keys.ts';
import { SYSTEM_PROGRAM, TOKEN_PROGRAM, USDC_MINT, WSOL_MINT, transferSol } from '../src/solana/programs.ts';
import type { RawAccount } from '../src/solana/rpc.ts';
import { asQuoteV3 } from './helpers/relay-v3.ts';
import { type LookupTable, compileV0Message, parseMessage, parseTransaction, writableAccounts } from '../src/solana/tx.ts';

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
/** A public exchange wallet the live fixtures were asked for (nothing was signed or sent). */
const WHALE = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';

test('vault: the Solana key next to the EVM key, old vaults read the same', () => {
  const evm = `0x${'11'.repeat(32)}`;
  const solana = encodeBase58(new Uint8Array(64).fill(7));
  assert.deepEqual(unpackKeys(evm), { evm });
  assert.equal(packKeys({ evm }), evm);
  const packed = packKeys({ evm, solana });
  assert.deepEqual(unpackKeys(packed), { evm, solana });
  // removing the Solana key leaves the EVM key alone
  assert.equal(packKeys({ ...unpackKeys(packed), solana: undefined }), evm);
  assert.throws(() => packKeys({ evm: '' }));
  assert.throws(() => packKeys({ evm, solana: 'a b' }));
});

test('Relay: Solana among the chains, other non-EVM chains left out', () => {
  const chains = parseChains(fixture('relay-chains-solana.json'));
  const ids = chains.map((chain) => chain.id).sort();
  assert.deepEqual(ids, ['792703809', '8453']);
  const solana = chains.find((chain) => chain.id === SOLANA_CHAIN_ID)!;
  assert.equal(solana.vm, 'svm');
  assert.equal(solana.gas.address, SYSTEM_PROGRAM);
  assert.equal(solana.gas.decimals, 9);
  assert.ok(solana.featured.some((token) => token.address === USDC_MINT && token.symbol === 'USDC'));
  // base58 keeps its case, 0x addresses compare in any case
  assert.equal(parseToken({ chainId: 792703809, address: USDC_MINT, symbol: 'USDC', decimals: 6 })?.address, USDC_MINT);
  assert.equal(parseToken({ chainId: 792703809, address: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', symbol: 'X', decimals: 6 }), undefined);
  assert.ok(sameAddress('0xABCDEF0000000000000000000000000000000000', '0xabcdef0000000000000000000000000000000000'));
  assert.ok(!sameAddress(USDC_MINT, USDC_MINT.toLowerCase()));
});

test('Relay: a quote from Solana gives the instructions of one transaction, checked against the request', () => {
  const raw = fixture('relay-quote-solana.json');
  const request = {
    user: WHALE,
    recipient: '0x000000000000000000000000000000000000dEaD',
    fromChainId: SOLANA_CHAIN_ID,
    toChainId: '8453',
    fromToken: USDC_MINT,
    toToken: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    amount: 20_000_000n,
  };
  const quote = parseQuote(raw, request);
  assert.equal(quote.txs.length, 0);
  assert.ok(quote.solana);
  assert.equal(quote.solana.instructions.length, 1);
  assert.ok(quote.solana.tables.length >= 1);
  assert.equal(quote.amountIn, 20_000_000n);
  assert.ok(quote.minOut > 0n && quote.minOut <= quote.amountOut);
  assert.match(quote.statusPath ?? '', /^\/intents\/status\/v3\?requestId=0x[0-9a-f]+$/);
  // only the wallet signs
  for (const key of quote.solana.instructions.flatMap((instruction) => instruction.keys)) if (key.isSigner) assert.equal(key.pubkey, WHALE);
  // the money must go where the user chose, and come from the chosen token
  assert.throws(() => parseQuote(raw, { ...request, recipient: '0x00000000000000000000000000000000000000AA' }), /andere Adresse/);
  assert.throws(() => parseQuote(raw, { ...request, fromToken: WSOL_MINT }), /anderen Token/);
  assert.throws(() => parseQuote(raw, { ...request, amount: 1n }), /anderen Betrag/);
  // another signer is refused
  const other = newSolanaKeypair().address;
  const steps = structuredClone((raw as { steps: { items: { data: { instructions: { keys: { pubkey: string; isSigner: boolean }[] }[] } }[] }[] }).steps);
  steps[0].items[0].data.instructions[0].keys.push({ pubkey: other, isSigner: true });
  assert.throws(() => relaySolanaStep(steps, WHALE), /fremde Unterschrift/);
  // the same step through the parser of the swap
  const parsed = parseRelaySolanaQuote(raw, WHALE);
  assert.equal(parsed.outAmount, quote.amountOut);

  // with an API key Relay answers in the form of /quote/v3: the same instructions, the same way to the status
  const v3 = asQuoteV3(raw);
  assert.equal(v3.steps[0].items, undefined);
  assert.deepEqual(parseQuote(v3, request), quote);
  assert.deepEqual(parseRelaySolanaQuote(v3, WHALE), parsed);
  assert.ok(parsed.requestId);
  v3.steps[0].data.instructions[0].keys.push({ pubkey: other, isSigner: true });
  assert.throws(() => relaySolanaStep(v3.steps, WHALE), /fremde Unterschrift/);
  assert.throws(() => relaySolanaStep([...asQuoteV3(raw).steps, ...asQuoteV3(raw).steps], WHALE), /nicht kennt/);
});

test('Jupiter and Raydium quotes, Jupiter holdings', () => {
  const jupiter = parseJupiterQuote(fixture('solana-jup-quote.json'));
  assert.equal(jupiter.source, 'jupiter');
  assert.equal(jupiter.outAmount, 5_626_149n);
  assert.equal(jupiter.minOut, 5_598_019n);
  const raydium = parseRaydiumQuote(fixture('solana-ray-quote.json'));
  assert.equal(raydium.source, 'raydium');
  assert.equal(raydium.outAmount, 5_625_397n);
  assert.equal(raydium.minOut, 5_597_270n);
  assert.throws(() => parseRaydiumQuote({ success: false, msg: 'ROUTE_NOT_FOUND' }), /ROUTE_NOT_FOUND/);

  const holdings = parseJupiterHoldings(fixture('jupiter-holdings.json'));
  assert.ok(holdings.length >= 2);
  for (const holding of holdings) {
    assert.equal(holding.program, TOKEN_PROGRAM);
    assert.ok(holding.decimals === 6);
    assert.equal(decodeBase58(holding.account).length, 32);
  }
  assert.ok(holdings.some((holding) => holding.mint === USDC_MINT));
  assert.throws(() => parseJupiterHoldings({ error: 'x' }));
});

test('Jupiter swap transaction: the wallet pays and signs alone, only known programs', () => {
  const answer = fixture('solana-jup-swap.json') as { swapTransaction: string };
  const transaction = parseTransaction(decodeBase64(answer.swapTransaction));
  const payer = transaction.message.staticKeys[0];
  checkMessage(transaction.message, payer, SOURCE_PROGRAMS.jupiter);
  assert.throws(() => checkMessage(transaction.message, newSolanaKeypair().address, SOURCE_PROGRAMS.jupiter), SolanaGuardError);
  assert.throws(() => checkMessage(transaction.message, payer, new Set([SYSTEM_PROGRAM])), /unbekanntes Programm/);
});

test('writable accounts of a v0 transaction with a lookup table', () => {
  const payer = newSolanaKeypair().address;
  const a = newSolanaKeypair().address;
  const b = newSolanaKeypair().address;
  const table: LookupTable = { address: newSolanaKeypair().address, addresses: [a, b] };
  const blockhash = encodeBase58(new Uint8Array(32).fill(3));
  const message = parseMessage(compileV0Message(payer, [transferSol(payer, a, 1n), { programId: SYSTEM_PROGRAM, keys: [{ pubkey: b, isSigner: false, isWritable: false }], data: new Uint8Array(4) }], blockhash, [table]));
  assert.equal(message.lookups.length, 1);
  const writable = writableAccounts(message, [table]);
  assert.ok(writable.has(payer));
  assert.ok(writable.has(a));
  assert.ok(!writable.has(b));
  assert.throws(() => writableAccounts(message, []), /fehlt/);
});

/** A token account (165 bytes) as the RPC returns it. */
function tokenAccount(mint: string, owner: string, amount: bigint, extra: { delegate?: string; close?: string } = {}): RawAccount {
  const data = new Uint8Array(165);
  data.set(decodeBase58(mint), 0);
  data.set(decodeBase58(owner), 32);
  new DataView(data.buffer).setBigUint64(64, amount, true);
  if (extra.delegate) {
    new DataView(data.buffer).setUint32(72, 1, true);
    data.set(decodeBase58(extra.delegate), 76);
  }
  data[108] = 1;
  if (extra.close) {
    new DataView(data.buffer).setUint32(129, 1, true);
    data.set(decodeBase58(extra.close), 133);
  }
  return { lamports: 2_039_280n, owner: TOKEN_PROGRAM, data, executable: false };
}

test('check of a simulation: what leaves, what arrives, nobody else gets rights', () => {
  const owner = newSolanaKeypair().address;
  const stranger = newSolanaKeypair().address;
  const usdcAccount = newSolanaKeypair().address;
  const outAccount = newSolanaKeypair().address;
  const outMint = newSolanaKeypair().address;
  const wallet = (lamports: bigint): RawAccount => ({ lamports, owner: SYSTEM_PROGRAM, data: new Uint8Array(0), executable: false });
  const addresses = [owner, usdcAccount, outAccount];
  const before = [wallet(1_000_000_000n), tokenAccount(USDC_MINT, owner, 50_000_000n), undefined];
  const expect = {
    owner,
    programs: new Set<string>(),
    spend: { mint: USDC_MINT, amount: 20_000_000n },
    receive: { mint: outMint, minimum: 1_000n },
    maxSolCost: 3_000_000n,
    networkFee: 5_000n,
  };
  // a swap: 20 USDC out, 1.200 of the other token in, a new account (rent) and the fee paid
  const good = [wallet(1_000_000_000n - 5_000n - 2_039_280n), tokenAccount(USDC_MINT, owner, 30_000_000n), tokenAccount(outMint, owner, 1_200n)];
  const result = checkSimulation(addresses, before, good, expect);
  assert.equal(result.tokenChanges.get(USDC_MINT), -20_000_000n);
  assert.equal(result.tokenChanges.get(outMint), 1_200n);

  const swap = (patch: Partial<Record<number, RawAccount | undefined>>) => good.map((account, i) => (i in patch ? patch[i] : account));
  assert.throws(() => checkSimulation(addresses, before, swap({ 1: tokenAccount(USDC_MINT, owner, 29_999_999n) }), expect), /mehr Token/);
  assert.throws(() => checkSimulation(addresses, before, swap({ 2: tokenAccount(outMint, owner, 999n) }), expect), /Minimum/);
  assert.throws(() => checkSimulation(addresses, before, swap({ 1: tokenAccount(USDC_MINT, owner, 30_000_000n, { delegate: stranger }) }), expect), /erlauben, Token/);
  assert.throws(() => checkSimulation(addresses, before, swap({ 1: tokenAccount(USDC_MINT, owner, 30_000_000n, { close: stranger }) }), expect), /schließen/);
  assert.throws(() => checkSimulation(addresses, before, swap({ 1: tokenAccount(USDC_MINT, stranger, 30_000_000n) }), expect), /jemand anderem/);
  assert.throws(() => checkSimulation(addresses, before, swap({ 0: wallet(900_000_000n) }), expect), /mehr SOL/);
  assert.throws(() => checkSimulation(addresses, before, swap({ 0: { ...wallet(999_000_000n), owner: TOKEN_PROGRAM } }), expect), /Programm/);
  // a bridge: no receive on Solana, only the amount leaves
  const bridge = { ...expect, receive: undefined };
  checkSimulation(addresses, before, [wallet(1_000_000_000n - 5_000n), tokenAccount(USDC_MINT, owner, 30_000_000n), undefined], bridge);
});

test('typed amounts of scaled tokens (xStocks) in raw units', () => {
  assert.equal(rawAmount('1,5', { decimals: 6, amount: 3_000_000n, uiAmount: 3 }), 1_500_000n);
  // shown 1,0027 per raw unit: typing what is shown gives the raw amount
  assert.equal(rawAmount('1,0027', { decimals: 8, amount: 100_000_000n, uiAmount: 1.0027 }), 100_000_000n);
  assert.throws(() => rawAmount('0', { decimals: 6, amount: 1n, uiAmount: 0.000001 }));
  assert.throws(() => rawAmount('abc', { decimals: 6, amount: 1n, uiAmount: 0.000001 }));
});

test('wallet history keeps Solana signatures (only for Solana)', () => {
  const store = new Map<string, string>();
  const history = new WalletHistory({ get: (key) => store.get(key), set: (key, value) => void store.set(key, value), remove: (key) => void store.delete(key) });
  const signature = encodeBase58(new Uint8Array(64).fill(9));
  history.add({ at: 1, chainId: SOLANA_CHAIN_ID, kind: 'swap', title: 'SOL → USDC', hash: signature, status: 'ok' });
  history.add({ at: 2, chainId: '8453', kind: 'swap', title: 'x', hash: signature, status: 'ok' });
  history.add({ at: 3, chainId: '8453', kind: 'send', title: 'y', hash: `0x${'ab'.repeat(32)}`, status: 'ok' });
  assert.deepEqual(
    history.list().map((tx) => tx.chainId),
    ['8453', SOLANA_CHAIN_ID],
  );
  assert.equal(NATIVE, '0x0000000000000000000000000000000000000000');
});
