import { test } from 'node:test';
import assert from 'node:assert/strict';
import { genuineXstocks } from '../scripts/xstocks.ts';
import { issuerChain, makers } from './helpers/issuer-chain.ts';

const NOW = Date.UTC(2026, 11, 31) / 1000;
const day = (seconds: number | undefined) => seconds && new Date(seconds * 1000).toISOString().slice(0, 10);

const TESLA = { address: '0x8ad3c73f833d3f9a523ab01476625f269aeb7cf0', name: 'Tesla xStock', symbol: 'TSLAx' };
const ANTHROPIC = { address: '0x909369940f22dc1c143ac78753a33f41597138b1', name: 'Anthropic xStock', symbol: 'ANTx' };
const BANK = { address: '0xf758e87ca18824b767aa4f3ed58c188d3babe428', name: 'Bank Of China xStock', symbol: 'BANKCx' };
const WRAPPED_BANK = { address: '0xdd5126d49b4c1e075c5b4249e289f1a00cc0a285', name: 'Wrapped Bank Of China xStock', symbol: 'wBANKCx' };

test('the address of an xStock follows from its name, its symbol and the day it was made', () => {
  const backed = makers();
  // both ways to move the multiplier: daily until the summer of 2026, weekly since
  assert.equal(day(backed.made(TESLA.address, TESLA.name, TESLA.symbol, NOW)), '2025-04-08');
  assert.equal(day(backed.made(ANTHROPIC.address, ANTHROPIC.name, ANTHROPIC.symbol, NOW)), '2026-11-01');
  // any case of the address
  assert.ok(backed.made(TESLA.address.toUpperCase().replace('0X', '0x'), TESLA.name, TESLA.symbol, NOW));
});

test('the same name at another address, or another name at that one, is not from Backed', () => {
  const backed = makers();
  assert.equal(backed.made(`0x${'ab'.repeat(20)}`, TESLA.name, TESLA.symbol, NOW), undefined);
  assert.equal(backed.made(TESLA.address, 'Tesla xStocks', TESLA.symbol, NOW), undefined);
  assert.equal(backed.made(TESLA.address, TESLA.name, 'TSLA', NOW), undefined);
  // nor one that was made after the day of the look
  assert.equal(backed.made(ANTHROPIC.address, ANTHROPIC.name, ANTHROPIC.symbol, Date.UTC(2026, 9, 1) / 1000), undefined);
});

test('a wrapped xStock counts only with a genuine one inside', async () => {
  const backed = makers();
  assert.equal(backed.wraps(WRAPPED_BANK.address, WRAPPED_BANK.name, WRAPPED_BANK.symbol, BANK.address), true);
  assert.equal(backed.wraps(WRAPPED_BANK.address, WRAPPED_BANK.name, WRAPPED_BANK.symbol, TESLA.address), false);

  const chain = issuerChain({ [WRAPPED_BANK.address]: { ...WRAPPED_BANK, asset: BANK.address }, [BANK.address]: BANK });
  const found = await genuineXstocks(chain, backed, [WRAPPED_BANK, TESLA, { ...TESLA, address: `0x${'cd'.repeat(20)}` }]);
  assert.deepEqual(found, [{ ...WRAPPED_BANK, inside: BANK }, TESLA]);

  // somebody else's token of the same name around the same xStock
  const forged = { ...WRAPPED_BANK, address: `0x${'ef'.repeat(20)}` };
  const other = issuerChain({ [forged.address]: { ...forged, asset: BANK.address }, [BANK.address]: BANK });
  assert.deepEqual(await genuineXstocks(other, backed, [forged]), []);
  // … and the genuine name around a token that only calls itself an xStock
  const hollow = issuerChain({ [WRAPPED_BANK.address]: { ...WRAPPED_BANK, asset: `0x${'12'.repeat(20)}` }, [`0x${'12'.repeat(20)}`]: BANK });
  assert.deepEqual(await genuineXstocks(hollow, backed, [WRAPPED_BANK]), []);
});
