import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judge, tokenSafety } from '../src/app/token-safety.ts';

test('GoPlus: honeypots and high sell taxes are refused, other traps are warned about', async () => {
  assert.match(judge({ is_honeypot: '1' }, 'BAD').block!, /Honeypot/);
  assert.match(judge({ cannot_sell_all: '1' }, 'BAD').block!, /nicht vollständig verkaufen/);
  assert.match(judge({ sell_tax: '0.6' }, 'BAD').block!, /60 %/);
  // the "USDC" on Ethereum with a trillion pieces, as GoPlus answers (30.12.2026): nothing else is wrong with its contract
  const real = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
  const fake = { fake_token: { true_token_address: real, value: 1 }, is_honeypot: '0', buy_tax: '0', sell_tax: '0', is_open_source: '1' };
  assert.equal(judge(fake, 'USDC').block, `USDC ist laut GoPlus eine Fälschung. Der echte Token: ${real}.`);
  assert.equal(judge({ ...fake, fake_token: { value: 1, true_token_address: '<b>' } }, 'USDC').block, 'USDC ist laut GoPlus eine Fälschung.');
  assert.equal(judge({ ...fake, fake_token: { value: 0 } }, 'USDC').block, undefined);
  assert.equal(judge({ ...fake, fake_token: null }, 'USDC').block, undefined);
  const taxed = judge({ is_honeypot: '0', buy_tax: '0.03', sell_tax: '0.05', is_mintable: '1', is_open_source: '1' }, 'TAX');
  assert.equal(taxed.block, undefined);
  assert.deepEqual(taxed.warnings, ['TAX: 5 % Steuer beim Verkauf.', 'TAX: 3 % Steuer beim Kauf.', 'TAX: Es können neue Token geschaffen werden.']);
  assert.deepEqual(judge({ is_honeypot: '0', buy_tax: '0', sell_tax: '0', is_open_source: '1' }, 'OK'), { block: undefined, warnings: [] });
  // through the API: the address is asked in lower case, an unknown token or no answer gives no verdict
  const address = '0xAbCdEf0000000000000000000000000000000001';
  const asked: string[] = [];
  const verdict = await tokenSafety(
    async (request) => {
      asked.push(request.url);
      return { status: 200, body: JSON.stringify({ code: 1, result: { [address.toLowerCase()]: { is_honeypot: '1' } } }) };
    },
    '8453',
    address,
    'BAD',
  );
  assert.match(verdict!.block!, /Honeypot/);
  assert.equal(asked[0], `https://api.gopluslabs.io/api/v1/token_security/8453?contract_addresses=${address.toLowerCase()}`);
  assert.equal(await tokenSafety(async () => ({ status: 200, body: '{"code":1,"result":{}}' }), '8453', address, 'X'), undefined);
  assert.equal(await tokenSafety(async () => { throw new Error('offline'); }, '8453', address, 'X'), undefined);
});
