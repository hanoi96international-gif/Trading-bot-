// Offers of the traders behind Jupiter: read, checked (real transactions of 24.12.2026) and settled against a played node.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodeBase58, decodeBase64, encodeBase58, encodeBase64, u64Bytes } from '../src/solana/base.ts';
import { SolanaGuardError } from '../src/solana/guard.ts';
import { newSolanaKeypair } from '../src/solana/keys.ts';
import { ASSOCIATED_TOKEN_PROGRAM, SYSTEM_PROGRAM, TOKEN_2022_PROGRAM, TOKEN_PROGRAM, USDC_MINT, associatedTokenAddress } from '../src/solana/programs.ts';
import { RFQ_PROGRAM, type RfqExpectation, SolanaRfqError, checkRfqMessage, parseRfqOrder, withAmountOut } from '../src/solana/rfq.ts';
import { type RawAccount, SolanaRpcError } from '../src/solana/rpc.ts';
import { type Instruction, compileV0Message, parseLookupTable, parseTransaction, unsignedTransaction } from '../src/solana/tx.ts';
import { NoConnectionError, isSilentService } from '../src/no-connection.ts';
import { useDelay } from '../src/timers.ts';
import { JUPITER_PROGRAM, OWN_SIGNATURE, SolanaRefusedError, type SolanaSwapError, type SolanaSwapPlan, SolanaTrader, takenQuote } from '../src/app/solana-swap.ts';

const TAKER = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const SPYX = 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W';
const SPYON = 'k18WJUULWheRkSpSquYGdNNmtuE2Vbw1hpuUi92ondo';
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));

test('Angebot der Händler gelesen; ohne Angebot steht da, warum', () => {
  const order = parseRfqOrder(fixture('jupiter-rfq-spyx'));
  assert.equal(order.outAmount, 13446836n);
  assert.ok(order.requestId && order.transaction && order.expireAt);
  assert.ok(Math.abs(order.usd!.in - 99.96) < 0.01 && Math.abs(order.usd!.out - 99.87) < 0.01);
  assert.throws(() => parseRfqOrder({ error: 'Trading is not available outside of market hours' }), (error: SolanaRfqError) => error.closed && /US-Börse/.test(error.message));
  assert.throws(() => parseRfqOrder({ error: 'Failed to get quotes' }), (error: SolanaRfqError) => !error.closed && error.message === 'kein Angebot');
  // a way over pools is no offer of a trader
  assert.throws(() => parseRfqOrder({ ...fixture('jupiter-rfq-spyx'), swapType: 'aggregator' }), /kein Angebot/);
  assert.throws(() => parseRfqOrder(undefined), SolanaRfqError);
});

test('Echte Transaktionen: xStocks aus dem Bestand, Ondo mit der Ausgabe im selben Schritt; alles andere wird abgelehnt', () => {
  const cases = [
    { file: 'jupiter-rfq-spyx', mint: SPYX, amount: 100_000_000n, tables: [] },
    { file: 'jupiter-rfq-spyon', mint: SPYON, amount: 250_000_000n, tables: [parseLookupTable(fixture('jupiter-rfq-spyon')._table.address, decodeBase64(fixture('jupiter-rfq-spyon')._table.data))!] },
  ];
  for (const { file, mint, amount, tables } of cases) {
    const json = fixture(file);
    const { message, messageBytes } = parseTransaction(decodeBase64(json.transaction));
    const out = BigInt(json.outAmount);
    const base: RfqExpectation = {
      owner: TAKER,
      input: { mint: USDC_MINT, program: TOKEN_PROGRAM, native: false, amount },
      output: { mint, program: TOKEN_2022_PROGRAM, native: false, minimum: (out * 995n) / 1000n },
      accounts: [associatedTokenAddress(TAKER, USDC_MINT, TOKEN_PROGRAM), associatedTokenAddress(TAKER, mint, TOKEN_2022_PROGRAM)],
      tables,
      now: Number(json.expireAt) - 40,
    };
    const deal = checkRfqMessage(message, base);
    assert.deepEqual([deal.maker, deal.out], [json.maker, out], file);
    assert.ok(Math.abs(deal.expireAt - Number(json.expireAt)) <= 5);
    const refused = (change: Partial<RfqExpectation>, why: RegExp) => assert.throws(() => checkRfqMessage(message, { ...base, ...change }), (error: Error) => error instanceof SolanaGuardError && why.test(error.message), `${file}: ${why}`);
    refused({ owner: json.maker }, /Unterschriften/);
    refused({ input: { ...base.input, amount: amount - 1n } }, /Betrag/);
    refused({ input: { ...base.input, native: true } }, /Konten|anderes Konto/);
    refused({ output: { ...base.output, minimum: out + 1n } }, /weniger als das angezeigte Minimum/);
    refused({ output: { ...base.output, mint: USDC_MINT } }, /Token-Konto|Konten|Konto/);
    refused({ now: Number(json.expireAt) + 60 }, /abgelaufen/);
    refused({ accounts: [...base.accounts, message.staticKeys.slice(2).find((key) => ![...base.accounts].includes(key))!] }, /anderes Konto dieser Wallet/);
    if (tables.length) refused({ tables: [] }, /Adresstabellen/);
    // the amount out changed for the simulation: only that
    const smaller = withAmountOut(messageBytes, amount, out, 7n)!;
    assert.equal(smaller.filter((byte, i) => byte !== messageBytes[i]).length <= 8, true);
    assert.throws(() => checkRfqMessage(parseTransaction(unsignedTransaction(smaller)).message, base), /weniger/);
    assert.equal(withAmountOut(messageBytes, amount + 1n, out, 7n), undefined);
  }
});

const MAKER = newSolanaKeypair();
const OWNER = newSolanaKeypair();
const FILL = [0xa8, 0x60, 0xb7, 0xa3, 0x5c, 0x0a, 0x28, 0xa0];
const at = (pubkey: string, isSigner = false, isWritable = true) => ({ pubkey, isSigner, isWritable });
const paysFrom = associatedTokenAddress(OWNER.address, USDC_MINT, TOKEN_PROGRAM);
const paysTo = associatedTokenAddress(OWNER.address, SPYX, TOKEN_2022_PROGRAM);
const stock = associatedTokenAddress(MAKER.address, SPYX, TOKEN_2022_PROGRAM);

/** An offer to OWNER like the real ones, with what `extra` slips in. */
function offer(amount: bigint, out: bigint, expireAt: number, extra: Instruction[] = []): string {
  const instructions: Instruction[] = [
    { programId: ASSOCIATED_TOKEN_PROGRAM, keys: [at(OWNER.address, true), at(paysTo), at(OWNER.address, true), at(SPYX, false, false), at(SYSTEM_PROGRAM, false, false), at(TOKEN_2022_PROGRAM, false, false)], data: Uint8Array.from([1]) },
    {
      programId: RFQ_PROGRAM,
      keys: [at(OWNER.address, true), at(MAKER.address, true), at(paysFrom), at(associatedTokenAddress(MAKER.address, USDC_MINT, TOKEN_PROGRAM)), at(paysTo), at(stock), at(USDC_MINT, false, false), at(TOKEN_PROGRAM, false, false), at(SPYX, false, false), at(TOKEN_2022_PROGRAM, false, false), at(SYSTEM_PROGRAM, false, false)],
      data: Uint8Array.from([...FILL, ...u64Bytes(amount), ...u64Bytes(out), ...u64Bytes(BigInt(expireAt)), 10, 0, 0, 0, 0]),
    },
    ...extra,
  ];
  return encodeBase64(unsignedTransaction(compileV0Message(MAKER.address, instructions, encodeBase58(new Uint8Array(32).fill(7)), [])));
}

test('Eine zusätzliche Anweisung mit der Wallet darin wird abgelehnt, eine des Händlers für sich nicht', () => {
  const expireAt = Math.floor(Date.now() / 1000) + 50;
  const expect: RfqExpectation = {
    owner: OWNER.address,
    input: { mint: USDC_MINT, program: TOKEN_PROGRAM, native: false, amount: 100n },
    output: { mint: SPYX, program: TOKEN_2022_PROGRAM, native: false, minimum: 40n },
    accounts: [paysFrom, paysTo],
    tables: [],
    now: expireAt - 50,
  };
  const check = (extra: Instruction[]) => checkRfqMessage(parseTransaction(decodeBase64(offer(100n, 42n, expireAt, extra))).message, expect);
  assert.equal(check([]).out, 42n);
  assert.equal(check([{ programId: TOKEN_PROGRAM, keys: [at(MAKER.address, true), at(stock)], data: Uint8Array.from([3]) }]).out, 42n);
  // a transfer or an approval of the wallet's token, SOL out of the wallet, a second fill
  for (const keys of [[at(paysFrom), at(stock), at(OWNER.address, true)], [at(paysFrom), at(stock), at(MAKER.address, true)], [at(OWNER.address, true), at(MAKER.address, true)]]) {
    assert.throws(() => check([{ programId: TOKEN_PROGRAM, keys, data: Uint8Array.from([3]) }]), /nicht aufgebaut wie erwartet \(Programm\)/);
  }
  assert.throws(() => check([{ programId: RFQ_PROGRAM, keys: [at(MAKER.address, true)], data: Uint8Array.from(FILL) }]), /Programm/);
});

/** What the wallet signs for Jupiter's way over pools. */
const poolSwap = encodeBase64(unsignedTransaction(compileV0Message(OWNER.address, [{ programId: JUPITER_PROGRAM, keys: [at(OWNER.address, true), at(paysFrom), at(paysTo)], data: Uint8Array.from([1]) }], encodeBase58(new Uint8Array(32).fill(7)), [])));

interface Played {
  stock?: bigint;
  answer?: 'ok' | 'none' | 'refused';
  expireIn?: number;
  lands?: boolean;
  steals?: boolean;
  /** Jupiter has a way over pools, too (it brings a little more), and this becomes of its transaction. */
  pool?: 'ok' | 'refused' | 'fails';
  /** These are in trouble (HTTP 503); "build": Jupiter names a price but does not write the transaction. */
  down?: ('jupiter' | 'raydium' | 'relay' | 'traders' | 'build')[];
  /** The traders are closed. */
  closed?: boolean;
}

/** A node and Jupiter as far as a trade with a trader needs them. */
function world(options: Played = {}) {
  const amount = 100_000_000n;
  const out = 13_000_000n;
  const usdcBefore = 250_000_000n;
  const tokenAccount = (mint: string, held: bigint): RawAccount => {
    const data = new Uint8Array(165);
    data.set(decodeBase58Key(mint), 0);
    data.set(decodeBase58Key(OWNER.address), 32);
    new DataView(data.buffer).setBigUint64(64, held, true);
    data[108] = 1;
    return { lamports: 2_039_280n, owner: mint === USDC_MINT ? TOKEN_PROGRAM : TOKEN_2022_PROGRAM, data, executable: false };
  };
  const stockAccount = () => {
    const account = tokenAccount(SPYX, options.stock ?? 10n ** 12n);
    account.data.set(decodeBase58Key(MAKER.address), 32);
    return account;
  };
  const sol = (lamports: bigint): RawAccount => ({ lamports, owner: SYSTEM_PROGRAM, data: new Uint8Array(0), executable: false });
  const seen = { executed: [] as string[], simulated: [] as bigint[], own: '', sent: 0 };
  const rpc = {
    blockHeight: async () => 1_000,
    mintInfo: async (mint: string) => ({ program: mint === USDC_MINT ? TOKEN_PROGRAM : TOKEN_2022_PROGRAM, decimals: mint === USDC_MINT ? 6 : 8 }),
    accounts: async (addresses: string[]) => addresses.map((address) => (address === OWNER.address ? sol(10n ** 9n) : address === paysFrom ? tokenAccount(USDC_MINT, usdcBefore) : address === stock ? stockAccount() : undefined)),
    simulate: async (bytes: Uint8Array, addresses: string[]) => {
      const { message } = parseTransaction(bytes);
      const fill = message.instructions.find((entry) => message.staticKeys[entry.programIdIndex] === RFQ_PROGRAM);
      const brings = fill ? new DataView(fill.data.buffer, fill.data.byteOffset).getBigUint64(16, true) : out + POOL_BRINGS_MORE;
      seen.simulated.push(brings);
      if (fill && brings > (options.stock ?? 10n ** 12n)) return { err: { InstructionError: [3, { Custom: 1 }] }, logs: ['insufficient funds'], accounts: [] };
      return {
        err: null,
        logs: [],
        accounts: addresses.map((address) =>
          address === OWNER.address ? sol(10n ** 9n - 2_039_280n) : address === paysFrom ? tokenAccount(USDC_MINT, usdcBefore - amount - (options.steals ? 1n : 0n)) : address === paysTo ? tokenAccount(SPYX, brings) : undefined,
        ),
      };
    },
    send: async () => {
      seen.sent++;
      if (options.pool === 'refused') throw new SolanaRpcError('Blockhash not found', -32002);
    },
    status: async () => (options.pool === 'fails' ? { confirmed: false, err: { InstructionError: [1, { Custom: 6001 }] } } : { confirmed: true, err: null }),
    landed: async (signature: string) => (signature === 'händler-sig' && options.lands !== false ? { err: null } : undefined),
    signedBy: async (_address: string, own: string) => {
      seen.own = own;
      return options.lands === false || !seen.executed.length ? undefined : { signature: 'händler-sig', err: null };
    },
  };
  const wallet = {
    address: OWNER.address,
    rpc,
    known: { holdings: [{ mint: USDC_MINT, accounts: [{ address: paysFrom, amount: usdcBefore }] }] },
    tokens: { info: async () => new Map([[USDC_MINT, { mint: USDC_MINT, symbol: 'USDC', decimals: 6, program: TOKEN_PROGRAM, usdPrice: 1, verified: true }], [SPYX, { mint: SPYX, symbol: 'SPYx', decimals: 8, program: TOKEN_2022_PROGRAM, usdPrice: 700, verified: true }]]) },
    lookupTables: async () => [],
    watchList: async () => [OWNER.address, paysFrom, paysTo],
    signOwn: (transaction: ReturnType<typeof parseTransaction>) => {
      const signed = Uint8Array.from([2, ...new Uint8Array(64), ...new Uint8Array(64).fill(9), ...transaction.messageBytes]);
      return signed;
    },
    sign: (transaction: ReturnType<typeof parseTransaction>) => {
      if (!options.pool) throw new Error('allein unterschreiben geht hier nicht');
      return Uint8Array.from([1, ...new Uint8Array(64).fill(8), ...transaction.messageBytes]);
    },
  };
  const down = (what: NonNullable<Played['down']>[number]) => options.down?.includes(what);
  const requester = async (request: { method: string; url: string; body?: string }) => {
    const asked = request.url.includes('/ultra/v1/order') ? 'traders' : request.url.includes('/swap/v1/quote') ? 'jupiter' : request.url.endsWith('/swap/v1/swap') ? 'build' : request.url.includes('raydium') ? 'raydium' : undefined;
    if (asked && down(asked)) return { status: 503, body: '{"message":"Service Unavailable"}' };
    if (options.closed && asked === 'traders') return { status: 400, body: JSON.stringify({ error: 'Trading is not available outside of market hours' }) };
    if (options.pool && asked === 'jupiter') return { status: 200, body: JSON.stringify({ outAmount: String(out + POOL_BRINGS_MORE), otherAmountThreshold: String((out * 99n) / 100n), routePlan: [{ swapInfo: { label: 'Orca' } }] }) };
    if (options.pool && asked === 'build') return { status: 200, body: JSON.stringify({ swapTransaction: poolSwap, lastValidBlockHeight: 2_000 }) };
    if (request.url.includes('/ultra/v1/order')) {
      const expireAt = Math.floor(Date.now() / 1000) + (options.expireIn ?? 50);
      const taker = new URL(request.url).searchParams.get('taker');
      return { status: 200, body: JSON.stringify({ outAmount: String(out), swapType: 'rfq', inUsdValue: 99.96, outUsdValue: 99.7, ...(taker ? { requestId: 'r1', transaction: offer(amount, out, expireAt), expireAt: String(expireAt) } : {}) }) };
    }
    if (request.url.endsWith('/ultra/v1/execute')) {
      seen.executed.push(request.body!);
      if (options.answer === 'none') throw new Error('Zeitüberschreitung');
      return { status: 200, body: JSON.stringify(options.answer === 'refused' ? { status: 'Failed', error: 'Swap rejected' } : { status: 'Success', signature: 'händler-sig' }) };
    }
    return { status: 400, body: JSON.stringify({ error: 'No routes found' }) };
  };
  const relay = { rawQuote: async () => Promise.reject(down('relay') ? new Error('Relay ist gerade nicht erreichbar (timeout).', { cause: new NoConnectionError('timeout') }) : new Error('kein Weg')), trouble: async () => undefined };
  const trader = new SolanaTrader(wallet as never, requester as never, relay as never, 1);
  const holding = { mint: USDC_MINT, symbol: 'USDC', decimals: 6, amount: usdcBefore, uiAmount: 250, accounts: [], verified: true };
  return { trader, holding, seen, amount, out };
}

const decodeBase58Key = (address: string): Uint8Array => decodeBase58(address);
const POOL_BRINGS_MORE = 1_000n;

/** What a swap says that did not come about. */
const failureOf = (work: Promise<unknown>): Promise<SolanaRefusedError> =>
  work.then(
    () => assert.fail('getauscht, obwohl nichts ging'),
    (error: SolanaRefusedError) => error,
  );
/** No waiting between the looks at a sent transaction. */
const quick = async (work: () => Promise<void>) => {
  useDelay(() => Promise.resolve());
  try {
    await work();
  } finally {
    useDelay(undefined);
  }
};

test('Tausch beim Händler: fester Preis, eigene Unterschrift, die Kennung kommt erst danach', async () => {
  const { trader, holding, seen, amount, out } = world();
  // the positions' bot never asks the traders
  await assert.rejects(trader.prepare(holding, SPYX, amount, 50), /Kein Angebot/);
  const plan = await trader.prepare(holding, SPYX, amount, 50, { traders: true });
  assert.deepEqual([plan.quotes[0]!.source, plan.quotes[0]!.outAmount, plan.quotes[0]!.minOut], ['traders', out, (out * 9950n) / 10_000n]);
  assert.deepEqual(plan.quotes[0]!.usd, { in: 99.96, out: 99.7 });
  const signed: string[] = [];
  const result = await trader.swap(plan, undefined, (sent) => signed.push(sent.signature));
  assert.deepEqual([result.signature, result.source, result.received, result.costLamports], ['händler-sig', 'traders', out, 2_039_280n]);
  assert.equal(seen.executed.length, 1);
  assert.equal(JSON.parse(seen.executed[0]!).requestId, 'r1');
  // what a bot keeps before it goes out: the wallet's own signature, found again on the chain
  assert.ok(signed[0]!.startsWith(OWN_SIGNATURE));
  assert.deepEqual(await trader.find(signed[0]!), { signature: 'händler-sig', err: null });
  assert.equal(OWN_SIGNATURE + seen.own, signed[0]);
});

test('Händler ohne Bestand: simuliert mit dem, was da ist; mehr als der Betrag darf nie abgehen', async () => {
  for (const stockNow of [0n, 5n]) {
    const { trader, holding, seen, amount, out } = world({ stock: stockNow });
    const plan = await trader.prepare(holding, SPYX, amount, 50, { traders: true });
    const checked = await trader.check(plan.quotes[0]!, plan);
    assert.equal(checked.received, out);
    assert.deepEqual(seen.simulated, [out, stockNow]);
  }
  const thief = world({ steals: true });
  const plan = await thief.trader.prepare(thief.holding, SPYX, thief.amount, 50, { traders: true });
  await assert.rejects(thief.trader.swap(plan), /mehr Token aus der Wallet nehmen als angegeben/);
  assert.equal(thief.seen.executed.length, 0, 'nichts unterschrieben abgegeben');
});

test('Keine Antwort nach dem Absenden: die Chain entscheidet; abgelehnt heißt nichts abgegangen', async () => {
  const quiet = world({ answer: 'none' });
  const plan = await quiet.trader.prepare(quiet.holding, SPYX, quiet.amount, 50, { traders: true });
  assert.equal((await quiet.trader.swap(plan)).signature, 'händler-sig');
  // refused and past its end (the offer runs out 21 s before now is over: played with a short one)
  const now = Date.now;
  const refused = world({ answer: 'refused', lands: false });
  const other = await refused.trader.prepare(refused.holding, SPYX, refused.amount, 50, { traders: true });
  const pending = refused.trader.swap(other);
  const failed = assert.rejects(pending, /kam nicht zustande, es ist nichts abgegangen/);
  await new Promise((resolve) => setTimeout(resolve, 50));
  Date.now = () => now() + 80_000;
  try {
    await failed;
  } finally {
    Date.now = now;
  }
});

test('Selbst gewählter Weg: nur er wird versucht; ohne Wahl springt der nächste ein', () =>
  quick(async () => {
    const all = world({ pool: 'ok' });
    const plan = await all.trader.prepare(all.holding, SPYX, all.amount, 50, { traders: true });
    assert.deepEqual(plan.quotes.map((quote) => quote.source), ['jupiter', 'traders']);
    const taken = (chosen?: SolanaSwapPlan['chosen']) => takenQuote({ ...plan, chosen }).source;
    assert.deepEqual([taken(), taken('traders'), taken('jupiter'), taken('raydium')], ['jupiter', 'traders', 'jupiter', 'jupiter'], 'ein Weg, den es nicht gibt, zählt nicht als Wahl');
    // the best one by itself, the other one only because somebody chose it
    assert.equal((await all.trader.swap(plan)).source, 'jupiter');
    assert.deepEqual([all.seen.sent, all.seen.executed.length], [1, 0]);
    const chosen = await all.trader.swap({ ...plan, chosen: 'traders' });
    assert.deepEqual([chosen.source, chosen.received, all.seen.sent, all.seen.executed.length], ['traders', all.out, 1, 1]);
    // Jupiter does not write its transaction: the traders' offer still reaches the minimum that was shown
    const silent = world({ pool: 'ok', down: ['build'] });
    const other = await silent.trader.prepare(silent.holding, SPYX, silent.amount, 50, { traders: true });
    assert.equal((await silent.trader.swap(other)).source, 'traders');
    // chosen by hand it stays with that one, and nothing is swapped
    const alone = await failureOf(silent.trader.swap({ ...other, chosen: 'jupiter' }));
    assert.ok(alone instanceof SolanaRefusedError);
    assert.deepEqual([...alone.sources], ['jupiter']);
    assert.equal(silent.seen.executed.length, 1, 'nur der Tausch von eben');
  }));

test('Die Chain lehnt den Tausch ab: Es steht da, welcher Weg es war und dass nichts getauscht ist; kein zweiter geht von selbst hinaus', () =>
  quick(async () => {
    for (const [pool, said] of [['refused', /^Der Knoten lehnt die Transaktion ab: Blockhash not found Getauscht ist nichts\.$/], ['fails', /^Die Transaktion ist gescheitert \(.*6001.*\)\. Getauscht ist nichts\.$/]] as const) {
      const { trader, holding, seen, amount } = world({ pool });
      const plan = await trader.prepare(holding, SPYX, amount, 50, { traders: true });
      const error = await failureOf(trader.swap(plan));
      assert.ok(error instanceof SolanaRefusedError, pool);
      assert.match(error.message, said);
      assert.deepEqual([[...error.sources], seen.sent, seen.executed.length, isSilentService(error)], [['jupiter'], 1, 0, false]);
    }
  }));

test('Ein stummer Dienst hat nicht nein gesagt: daran erkennen es die Bots', async () => {
  const asked = async (options: Played) => {
    const { trader, holding, amount } = world(options);
    return (await failureOf(trader.prepare(holding, SPYX, amount, 50, { traders: true }))) as SolanaSwapError;
  };
  // all of them said no (the traders have nothing in this one, either)
  const no = world();
  const none = await failureOf(no.trader.prepare(no.holding, SPYX, no.amount, 50));
  assert.match(none.message, /^Kein Angebot\. Jupiter: kein Weg · Raydium: kein Weg · Relay: kein Weg$/);
  assert.equal(isSilentService(none), false);
  // one of them did not answer: whether it has a way is open
  const relay = await asked({ down: ['relay', 'traders'] });
  assert.match(relay.message, /Raydium: kein Weg · Relay ist gerade nicht erreichbar \(timeout\)\. · Händler: HTTP 503$/);
  assert.equal(isSilentService(relay), true);
  // the traders in trouble are no "kein Angebot"
  const traders = await asked({ down: ['traders'] });
  assert.match(traders.message, /Händler: HTTP 503$/);
  assert.equal(isSilentService(traders), true);
  // closed is an answer, whoever else is silent: the bot waits for the opening hours then
  const closed = await asked({ closed: true, down: ['relay'] });
  assert.deepEqual([closed.closed, isSilentService(closed)], [true, false]);
  // the way that nobody could check, and the one that did not pass
  const build = world({ pool: 'ok', down: ['build', 'traders'] });
  const plan = await build.trader.prepare(build.holding, SPYX, build.amount, 50, { traders: true });
  const open = await failureOf(build.trader.swap(plan));
  assert.match(open.message, /^Der Weg ließ sich nicht prüfen, getauscht ist nichts\. Jupiter: HTTP 503$/);
  assert.equal(isSilentService(open), true);
  const thief = world({ steals: true });
  const bad = await failureOf(thief.trader.swap(await thief.trader.prepare(thief.holding, SPYX, thief.amount, 50, { traders: true })));
  assert.match(bad.message, /^Der Weg hat die Prüfung nicht bestanden, getauscht ist nichts\. Händler: /);
  assert.equal(isSilentService(bad), false);
});
