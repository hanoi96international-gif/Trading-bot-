// The note before a sale (tax-ui.ts): for which tokens the year of holding is a question at all.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LedgerEntry } from '../src/app/ledger.ts';
import { EuroRate, TaxView, type TaxToken } from '../src/app/tax-ui.ts';
import { isDollarAt } from '../src/fund-tokens.ts';
import { tiny, useTinyDom } from './helpers/tiny-dom.ts';

useTinyDom();

const DAY = 86_400_000;
const EURC = '0x1abaea1f7c830bd89acc67ec4af516284b1bc33c';
const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
/** FXS under its new name: no dollar. */
const FRAX = '0x3432b6a60d23ca0dfca7761b7ab56459d9c964d0';
const NOBODY = '0x1234567890123456789012345678901234567890';

/** Bought 355 days ago for half of what it brings now: the year is over in eleven days. */
function viewOf(symbol: string, token: string): TaxView {
  const kept = new Map<string, string>();
  const storage = { get: (key: string) => kept.get(key), set: (key: string, value: string) => void kept.set(key, value), remove: (key: string) => void kept.delete(key) };
  kept.set('euroKurs', JSON.stringify({ at: Date.now(), usd: 1.1 }));
  const bought: LedgerEntry = {
    at: Date.now() - 355 * DAY,
    chainId: '1',
    hash: '0x1',
    kind: 'Tausch',
    title: '',
    moves: [{ token: '0xusdc', symbol: 'USDC', amount: -500, usd: 1 }, { token, symbol, amount: 1_000, usd: 0.5 }],
  };
  return new TaxView({
    storage,
    ledger: { entries: () => [bought], months: () => ['2026-01'] } as never,
    euro: new EuroRate(storage, []),
    isDollar: (chainId, address, name) => isDollarAt(chainId, address, name),
    openDialog: () => {},
    toast: () => {},
    errorText: String,
    changed: () => {},
  });
}
const note = (symbol: string, token: string): string | undefined => {
  const sale: TaxToken = { chainId: '1', token, symbol, amount: 1_000, usd: 1_000 };
  const element = viewOf(symbol, token).saleNote(sale);
  return element ? tiny(element).textContent.replace(/\s/g, ' ') : undefined;
};

test('the year of holding is asked about by the address: no dollar and no euro, but whatever only bears such a name', () => {
  assert.match(note('PONS', NOBODY) ?? '', /^Noch 1[12] Tage warten, dann ist der Verkauf steuerfrei/);
  assert.equal(note('USDC', USDC), undefined);
  assert.equal(note('EURC', EURC), undefined, 'der Coin einer Währung');
  // its price moves like a coin's: a year of waiting makes the gain free there too
  assert.match(note('FRAX', FRAX) ?? '', /^Noch 1[12] Tage/, 'die umbenannten Anteile FXS sind kein Dollar');
  assert.match(note('CASH', NOBODY) ?? '', /^Noch 1[12] Tage/);
  assert.match(note('EURO', NOBODY) ?? '', /^Noch 1[12] Tage/, 'nur der Name');
});
