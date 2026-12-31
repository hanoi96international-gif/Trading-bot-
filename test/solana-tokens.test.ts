// Names and prices on Solana when Jupiter does not answer: DexScreener's price, else the last one with its time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM, USDC_MINT, WSOL_MINT } from '../src/solana/programs.ts';
import { uncheckedText } from '../src/app/hook-fee-ui.ts';
import { tokenPicture } from '../src/app/logos.ts';
import { SolanaBotWallet } from '../src/app/solana-bot.ts';
import { SolanaPositions } from '../src/app/solana-positions.ts';
import { SolanaTokens, SolanaWallet, parseScreenerPrices } from '../src/app/solana-wallet.ts';
import { newSolanaKeypair } from '../src/solana/keys.ts';

const SPYX = 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W';
const jupiterRow = (id: string, symbol: string, usdPrice: number, tokenProgram = TOKEN_PROGRAM, decimals = 6) => ({ id, symbol, name: symbol, decimals, tokenProgram, usdPrice, isVerified: true });
const pair = (address: string, priceUsd: string, usd: number) => ({ baseToken: { address }, priceUsd, liquidity: { usd } });

function world() {
  const kept = new Map<string, string>();
  const state = { jupiter: true, screener: true, asked: [] as string[] };
  const requester = async ({ url }: { url: string }) => {
    state.asked.push(new URL(url).hostname);
    if (url.startsWith('https://lite-api.jup.ag')) {
      return state.jupiter ? { status: 200, body: JSON.stringify([jupiterRow(WSOL_MINT, 'SOL', 60, TOKEN_PROGRAM, 9), jupiterRow(USDC_MINT, 'USDC', 1), jupiterRow(SPYX, 'SPYx', 735, TOKEN_2022_PROGRAM, 8)]) } : { status: 429, body: '' };
    }
    return state.screener ? { status: 200, body: JSON.stringify([pair(WSOL_MINT, '61', 1e6), pair(SPYX, '808.5', 2e5), pair(SPYX, '1', 10)]) } : { status: 503, body: '' };
  };
  const storage = { get: (key: string) => kept.get(key), set: (key: string, value: string) => void kept.set(key, value) };
  const make = () => new SolanaTokens(requester as never, { storage, multiplier: async (mint) => (mint === SPYX ? 1.1 : 1) });
  return { state, make };
}

test('Jupiter fällt aus: Namen bleiben (auch nach einem Neustart), der Kurs kommt von DexScreener, je angezeigtem Token', async () => {
  const { state, make } = world();
  await make().info([WSOL_MINT, SPYX, USDC_MINT]);
  state.jupiter = false;
  const infos = await make().info([WSOL_MINT, SPYX, USDC_MINT]);
  assert.deepEqual([infos.get(WSOL_MINT)!.symbol, infos.get(WSOL_MINT)!.usdPrice, infos.get(WSOL_MINT)!.rescued], ['SOL', 61, true]);
  // DexScreener names the price of a stored token, an xStock shows 1.1 of them; the little pool does not count
  assert.ok(Math.abs(infos.get(SPYX)!.usdPrice! - 735) < 1e-9);
  assert.deepEqual([infos.get(USDC_MINT)!.symbol, infos.get(USDC_MINT)!.usdPrice, infos.get(USDC_MINT)!.lastUsd], ['USDC', undefined, 1]);
  // who trades by the price gets the error, never an old or a foreign price
  await assert.rejects(make().info([WSOL_MINT], 5_000), /HTTP 429/);
  // both out: the last price with its time
  state.screener = false;
  const last = (await make().info([SPYX])).get(SPYX)!;
  assert.deepEqual([last.usdPrice, last.lastUsd], [undefined, 735]);
  assert.ok(Date.now() - last.lastAt! < 60_000);
  // a token nobody ever named: the error stays an error
  await assert.rejects(make().info(['58QyXQ1UDgHh64EiTsCeevVM9cLPqBDNf3qZE6EdfUhZ']), /HTTP 429/);
  assert.deepEqual([...parseScreenerPrices('Unsinn')], []);
});

test('ein Kurs von DexScreener kommt nicht aus einem Pool, der fast nur den Token selbst hält', () => {
  const MINT = '58QyXQ1UDgHh64EiTsCeevVM9cLPqBDNf3qZE6EdfUhZ';
  const pool = (priceUsd: string, liquidity: object) => ({ baseToken: { address: MINT }, quoteToken: { address: USDC_MINT }, priceUsd, priceNative: priceUsd, liquidity });
  const alone = pool('7.41', { base: 26_287, quote: 0.6, usd: 194_787 });
  const both = pool('46.88', { base: 100, quote: 4_700, usd: 9_388 });
  assert.deepEqual([...parseScreenerPrices([alone, both])], [[MINT, 46.88]]);
  assert.deepEqual([...parseScreenerPrices([alone, null])], []);
  // of two that count the one with more behind it, whichever comes first
  const less = pool('46.1', { base: 80, quote: 3_600, usd: 7_288 });
  for (const answer of [[both, less], [less, both]]) assert.deepEqual([...parseScreenerPrices(answer)], [[MINT, 46.88]]);
});

test('Jupiter fällt aus: Wer einen frischen Kurs will, bekommt den Fehler, und reißt niemanden mit, der auf dieselbe Antwort wartet', async () => {
  const { state, make } = world();
  await make().info([WSOL_MINT, USDC_MINT]);
  [state.jupiter, state.screener] = [false, false];
  // a bot asks for a fresh price of SOL, the balances for the names and prices of the wallet, in this order at once
  const tokens = make();
  const bot = tokens.info([WSOL_MINT], 10_000);
  const wallet = tokens.info([WSOL_MINT, USDC_MINT]);
  await assert.rejects(bot, /HTTP 429/);
  const infos = await wallet;
  assert.deepEqual([infos.get(WSOL_MINT)!.lastUsd, infos.get(USDC_MINT)!.lastUsd], [60, 1], 'die letzten Kurse sind da');
  // the other way round: what is good enough for the wallet is none for a trade
  const again = make();
  const shown = again.info([WSOL_MINT, USDC_MINT]);
  await assert.rejects(again.info([WSOL_MINT], 10_000), /HTTP 429/);
  assert.equal((await shown).get(WSOL_MINT)!.lastUsd, 60);
});

test('Jupiter fällt aus: Ein Token, den niemand kennt (ein NFT), nimmt den anderen weder Namen noch Kurs', async () => {
  const { state, make } = world();
  await make().info([WSOL_MINT, USDC_MINT]);
  [state.jupiter, state.screener] = [false, false];
  const nft = '58QyXQ1UDgHh64EiTsCeevVM9cLPqBDNf3qZE6EdfUhZ';
  const tokens = make();
  // the positions ask first: only the NFT is left for the balances to ask for
  const [, infos] = await Promise.all([tokens.info([WSOL_MINT, USDC_MINT]), tokens.info([WSOL_MINT, USDC_MINT, nft])]);
  assert.deepEqual([infos.get(WSOL_MINT)?.lastUsd, infos.get(USDC_MINT)?.symbol, infos.has(nft)], [60, 'USDC', false]);
  // who wants fresh prices gets the error as soon as one of them is missing
  await assert.rejects(tokens.info([WSOL_MINT, nft], 5_000), /HTTP 429/);
});

test('Solana-Guthaben ohne Kurse: alte Kurse mit Uhrzeit, und nie „0 $“ für ein volles Wallet; ein Bot wartet', async () => {
  const { state, make } = world();
  const rpc = { balance: async () => 2_000_000_000n, tokenHoldings: async () => [{ account: 'a', mint: SPYX, program: TOKEN_2022_PROGRAM, amount: 100_000_000n, decimals: 8, uiAmount: '1.1' }] };
  const wallet = (tokens: SolanaTokens) => new SolanaWallet(rpc as never, tokens, newSolanaKeypair());
  const live = await wallet(make()).balances();
  assert.ok(Math.abs(live.totalUsd - (120 + 1.1 * 735)) < 1e-6 && live.pricedAt === undefined && !live.unpriced);
  state.jupiter = false;
  state.screener = false;
  const old = await wallet(make()).balances();
  assert.ok(Math.abs(old.totalUsd - live.totalUsd) < 1e-6 && old.pricedAt! > 0, 'mit den letzten Kursen');
  const nothing = await wallet(new SolanaTokens((async () => ({ status: 503, body: '' })) as never)).balances();
  assert.deepEqual([nothing.unpriced, nothing.holdings[0]!.usd], [true, undefined]);
  const tokens = make();
  const bot = new SolanaBotWallet(() => ({ wallet: { tokens } as never, trader: {} as never }), { reserved: () => 0n, working: () => false });
  await assert.rejects(bot.usd(SPYX), /Jupiter antwortet gerade nicht/);
});

test('Ungeprüfte Token in Pools: erst wenn Jupiter geantwortet hat, nie ein Fonds aus dem eigenen Katalog', async () => {
  const [fake, unknown, checked] = [newSolanaKeypair().address, newSolanaKeypair().address, newSolanaKeypair().address];
  // CETES: in the app's catalog of funds, not checked by Jupiter (as on 2026-12-29)
  const cetes = 'CETES7CKqqKQizuSN6iWQwmTeFRjbJR6Vw2XRKfEDR8f';
  const state = { status: 503 };
  const rows = [
    { ...jupiterRow(fake, 'BTC', 0.002), isVerified: false, icon: 'https://example.org/btc.png' },
    { ...jupiterRow(cetes, 'CETES', 0.06), isVerified: false },
    { ...jupiterRow(checked, 'JUP', 0.5), icon: 'https://example.org/jup.png' },
  ];
  const requester = async ({ url }: { url: string }) => (url.startsWith('https://lite-api.jup.ag') ? { status: state.status, body: state.status === 200 ? JSON.stringify(rows) : '' } : { status: 503, body: '' });
  const tokens = new SolanaTokens(requester as never, {});
  const positions = new SolanaPositions({ storage: { get: () => undefined, set: () => undefined }, tokens, now: () => Date.now(), changed: () => undefined } as never);
  const mints = [fake, cetes, checked, unknown, USDC_MINT];
  // no answer is no verdict: nothing is called unchecked because Jupiter is silent
  assert.deepEqual(await positions.askUnchecked(mints), { unchecked: [], silent: [0, 2, 3] });
  assert.deepEqual(positions.uncheckedOf(mints), []);
  assert.equal(positions.logoOf(fake), undefined);
  assert.equal(positions.isDollar({ mint: checked, symbol: 'USDC' }), false, 'ohne Antwort kein Dollar');
  const rpc = {
    balance: async () => 0n,
    tokenHoldings: async () => [fake, cetes, checked].map((mint, index) => ({ mint, account: `a${index}`, amount: 1_000_000n, uiAmount: '1', decimals: 6, program: TOKEN_PROGRAM })),
  };
  // the wallet: in doubt while Jupiter is silent, not "nicht geprüft"
  const verified = async () => new Map((await new SolanaWallet(rpc as never, tokens, newSolanaKeypair()).balances()).holdings.map((holding) => [holding.mint, holding.verified]));
  const doubt = await verified();
  assert.deepEqual([doubt.get(fake), doubt.get(cetes), doubt.get(checked)], [undefined, true, undefined]);
  state.status = 200;
  // the fake and the one Jupiter does not know
  assert.deepEqual(await positions.askUnchecked(mints), { unchecked: [0, 3], silent: [] });
  assert.deepEqual(positions.uncheckedOf([USDC_MINT, fake]), [1]);
  // the pound of Tokenised stands in the app's own list of currencies, whatever Jupiter says or does not say of it
  assert.deepEqual(await positions.askUnchecked(['2zMqyX4AYCk6mgy5UZ2S7zUaLxwERhK5WjqDzkPPbSpW']), { unchecked: [], silent: [] });
  // what the protection may sell into: a known dollar, or one Jupiter has checked; never by the name alone
  const dollars = [USDC_MINT, fake, unknown, checked].map((mint) => positions.isDollar({ mint, symbol: 'USDC' }));
  assert.deepEqual(dollars, [true, false, false, true]);
  assert.equal(positions.isDollar({ mint: checked, symbol: 'JUP' }), false);
  const known = await verified();
  assert.deepEqual([known.get(fake), known.get(cetes), known.get(checked)], [false, true, true]);
  // the "BTC" gets neither the coin's picture nor its own, which looks the same
  assert.deepEqual([fake, unknown, checked].map((mint) => positions.logoOf(mint)), ['none', 'none', 'https://example.org/jup.png']);
  assert.deepEqual(tokenPicture('BTC', undefined, undefined, positions.logoOf(fake)), { url: undefined, stranger: true });
  assert.ok(tokenPicture('BTC').url?.startsWith('data:image/'));
  assert.equal(uncheckedText(['BTC'], true), 'BTC ist bei Jupiter nicht geprüft: Fälschungen tragen oft den Namen eines bekannten Coins oder einer Aktie.');
  assert.match(uncheckedText(['BTC', 'XMR'], true), /^BTC und XMR sind bei Jupiter nicht geprüft/);
  // on the EVM chains nobody is asked: the lists of the app do not have it
  assert.equal(uncheckedText(['USDC'], false), 'USDC steht in keiner Token-Liste der App: Fälschungen tragen oft den Namen eines bekannten Coins oder einer Aktie.');
  assert.match(uncheckedText(['TRX', 'XRP'], false), /^TRX und XRP stehen in keiner Token-Liste der App/);
});
