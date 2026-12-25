import assert from 'node:assert/strict';
import { test } from 'node:test';
import { destinationNote, shortDestination } from '../src/app/bridge.ts';
import { SOLANA_CHAIN_ID } from '../src/app/relay.ts';

const EVM = '0x1111111111111111111111111111111111111111';
const SOL = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const OTHER_SOL = 'So11111111111111111111111111111111111111112';

test('names the receiving wallet when money moves between the EVM chains and Solana', () => {
  const toSolana = destinationNote({ fromChain: '8453', toChain: SOLANA_CHAIN_ID, recipient: '', evmAddress: EVM, solanaAddress: SOL });
  assert.deepEqual(toSolana, { text: 'Geht an deine Solana-Wallet 7xKX…gAsU (Solana hat eine eigene Adresse).', warn: false });
  const fromSolana = destinationNote({ fromChain: SOLANA_CHAIN_ID, toChain: '42161', recipient: '', evmAddress: EVM, solanaAddress: SOL });
  assert.equal(fromSolana?.text, 'Geht an deine Wallet 0x1111…1111 (dieselbe Adresse auf allen EVM-Chains).');
  // between EVM chains the address does not change: nothing to say
  assert.equal(destinationNote({ fromChain: '8453', toChain: '42161', recipient: '', evmAddress: EVM, solanaAddress: SOL }), undefined);
});

test('warns without a Solana wallet and for another recipient', () => {
  const missing = destinationNote({ fromChain: '8453', toChain: SOLANA_CHAIN_ID, recipient: '', evmAddress: EVM });
  assert.equal(missing?.warn, true);
  assert.match(missing!.text, /Keine Solana-Wallet/);
  // a typed Solana address works without the app's Solana wallet
  assert.deepEqual(destinationNote({ fromChain: '8453', toChain: SOLANA_CHAIN_ID, recipient: ` ${OTHER_SOL} `, evmAddress: EVM }), {
    text: 'Geht an So11…1112, nicht an deine Wallet.',
    warn: true,
    other: true,
  });
  // the own address typed by hand is still the own wallet
  assert.equal(destinationNote({ fromChain: '8453', toChain: SOLANA_CHAIN_ID, recipient: SOL, evmAddress: EVM, solanaAddress: SOL })?.warn, false);
  assert.equal(destinationNote({ fromChain: '8453', toChain: '10', recipient: EVM.toUpperCase().replace('0X', '0x'), evmAddress: EVM }), undefined);
  // an address of the wrong kind is left to the check of the quote
  assert.equal(destinationNote({ fromChain: '8453', toChain: SOLANA_CHAIN_ID, recipient: EVM, solanaAddress: SOL }), undefined);
  assert.equal(shortDestination(EVM), '0x1111…1111');
});
