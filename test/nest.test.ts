import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, ZeroHash, getAddress, id } from 'ethers';
import { PostRpcProvider } from '../src/app/platform.ts';
import {
  CLAIM_MARGIN_S,
  NEST_REWARDER,
  NestRewards,
  claimCall,
  claimDataUrl,
  noticeUrl,
  notifyNest,
  parseClaimData,
} from '../src/nest.ts';

const WALLET = '0x7224ffe6d5e2ca1680819abedfb0ce8abc810df7';
// the server's answer for a wallet (live, 19.12.2026; the signature fits only this amount, deadline and wallet)
const ANSWER = {
  user: WALLET,
  amount: '1804979617790385809121214',
  timestamp: '1797640878',
  day: null,
  identifier: null,
  signature:
    '0xce9c38239b9c59504133638b3901f78370d8054f86910e47cac79bc91bda090e71f63a0639e9bd99bc596977e62de0e03a3194294ee23aeff4515e9767cbfe481b',
};

test('Nest: the server signs the wallet total; without identifier the claim has three arguments', () => {
  assert.equal(claimDataUrl(getAddress(WALLET)), `https://app.usenest.xyz/api/blaze/claim/claim-data?publicAddress=${WALLET}`);
  const claim = parseClaimData(200, JSON.stringify(ANSWER), WALLET)!;
  assert.equal(claim.total, 1804979617790385809121214n);
  assert.equal(claim.deadline, 1797640878);
  assert.equal(claim.identifier, undefined);
  // claim(uint256,uint256,bytes): the form the rewarder accepted for this signature (eth_call from the wallet)
  const data = claimCall(claim);
  assert.equal(data.slice(0, 10), id('claim(uint256,uint256,bytes)').slice(0, 10));
  assert.equal(data.slice(0, 10), '0x5eddd157');
  const args = new Interface(['function claim(uint256,uint256,bytes)']).decodeFunctionData('claim', data);
  assert.deepEqual([args[0], args[1], args[2]], [claim.total, 1797640878n, ANSWER.signature]);
  // with an identifier (a single position's claim) the four-argument form
  const withId = parseClaimData(200, JSON.stringify({ ...ANSWER, identifier: `0x${'ab'.repeat(32)}` }), WALLET)!;
  assert.equal(claimCall(withId).slice(0, 10), '0xbbfe899f');
  // a zero identifier is no identifier
  assert.equal(parseClaimData(200, JSON.stringify({ ...ANSWER, identifier: ZeroHash }), WALLET)!.identifier, undefined);
});

test('Nest: 400 is nothing to claim; answers for another wallet or without signature are refused', () => {
  assert.equal(parseClaimData(400, 'User has no points to claim', WALLET), undefined);
  assert.equal(parseClaimData(404, '', WALLET), undefined);
  assert.throws(() => parseClaimData(500, '{}', WALLET), /HTTP 500/);
  assert.throws(() => parseClaimData(200, 'nope', WALLET), /lesbare Daten/);
  assert.throws(() => parseClaimData(200, JSON.stringify({ ...ANSWER, user: '0x000000000000000000000000000000000000dEaD' }), WALLET), /andere Wallet/);
  assert.throws(() => parseClaimData(200, JSON.stringify({ ...ANSWER, signature: '0x12' }), WALLET), /unvollständig/);
  assert.throws(() => parseClaimData(200, JSON.stringify({ ...ANSWER, amount: '-5' }), WALLET), /unvollständig/);
  assert.throws(() => parseClaimData(200, JSON.stringify({ ...ANSWER, identifier: 'x' }), WALLET), /Kennung/);
});

test('Nest: reports like its app (liquidity, decrease with the pool, claim)', async () => {
  const base = 'https://app.usenest.xyz/api/listener/api/transaction-notification';
  const hash = `0x${'12'.repeat(32)}`;
  assert.equal(noticeUrl('add', hash, '999'), `${base}/v3-liquidity?transactionHash=${hash}&chainId=999`);
  assert.equal(
    noticeUrl('decrease', hash, '999', '0xBE512f5881b85c48D9C17BC5bb2bE047d156D696'),
    `${base}/v3-decrease-liquidity?transactionHash=${hash}&chainId=999&poolAddress=0xbe512f5881b85c48d9c17bc5bb2be047d156d696`,
  );
  assert.equal(noticeUrl('claim', hash, '999'), `${base}/claim?claimTransaction=${hash}&chainId=999`);
  // best effort: a failure or an error status never throws
  assert.equal(await notifyNest(async () => ({ status: 200, body: '' }), 'add', hash, '999'), true);
  assert.equal(await notifyNest(async () => ({ status: 500, body: '' }), 'add', hash, '999'), false);
  assert.equal(await notifyNest(async () => Promise.reject(new Error('offline')), 'add', hash, '999'), false);
});

test('Nest: open NEST = server total − claimed at the rewarder; a claim needs a signature with time left', async () => {
  const coder = AbiCoder.defaultAbiCoder();
  const claimedSelector = id('claimed(address)').slice(0, 10);
  let claimed = 1804806265587356895763096n;
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const { id: requestId, params } = JSON.parse(body) as { id: number; params: { to: string; data: string }[] };
      assert.equal(getAddress(params[0]!.to), NEST_REWARDER);
      assert.equal(params[0]!.data.slice(0, 10), claimedSelector);
      return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, result: coder.encode(['uint256'], [claimed]) }) };
    },
    999n,
    { batchCalls: false },
  );
  try {
    let now = 1797640878_000 - 3600_000;
    let asked = 0;
    let answer: { status: number; body: string } = { status: 200, body: JSON.stringify(ANSWER) };
    const get = async (url: string) => {
      asked++;
      assert.match(url, /claim-data\?publicAddress=0x7224/);
      return answer;
    };
    const nest = new NestRewards(provider, get, () => now);
    const owed = await nest.owed(WALLET);
    assert.equal(owed.amount, 1804979617790385809121214n - claimed);
    assert.ok(owed.claim);
    // the card's answer is kept a while (all bots of the wallet's Nest positions share it), a claim asks again
    await nest.owed(WALLET);
    assert.equal(asked, 1);
    await nest.owed(WALLET, true);
    assert.equal(asked, 2);
    // a signature about to end is no claim (the card still shows the amount)
    now = (1797640878 - CLAIM_MARGIN_S + 1) * 1000;
    const late = await nest.owed(WALLET, true);
    assert.ok(late.amount > 0n && late.claim === undefined);
    // claimed in full: nothing open, no claim
    claimed = 1804979617790385809121214n;
    now = 1797640878_000 - 3600_000;
    nest.forget(WALLET);
    const done = await nest.owed(WALLET, true);
    assert.equal(done.amount, 0n);
    assert.equal(done.claim, undefined);
    // a wallet without NEST
    answer = { status: 400, body: 'User has no points to claim' };
    nest.forget(WALLET);
    assert.deepEqual((await nest.owed(WALLET)).amount, 0n);
    // a failure is not kept: the next look asks again
    answer = { status: 502, body: '' };
    nest.forget(WALLET);
    await assert.rejects(nest.owed(WALLET), /HTTP 502/);
    answer = { status: 200, body: JSON.stringify(ANSWER) };
    assert.ok((await nest.owed(WALLET)).claim === undefined, 'claimed in full meanwhile');
  } finally {
    provider.destroy();
  }
});
