// Version 1 transactions (SIMD-0385) as Solana mainnet has them since 2026: two real transactions of Meteora's
// SOL/USDC pair (fixture read with getTransaction, maxSupportedTransactionVersion 1, December 2026).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ed25519 } from '@noble/curves/ed25519';
import { messageFee } from '../src/solana/guard.ts';
import { decodeBase58, encodeBase58 } from '../src/solana/base.ts';
import { parseMessage, parseTransaction, serializeTransaction, transactionId, unsignedTransaction, V1_PREFIX } from '../src/solana/tx.ts';

interface Fixture {
  signature: string;
  base64: string;
  accountKeys: string[];
  header: { numRequiredSignatures: number; numReadonlySignedAccounts: number; numReadonlyUnsignedAccounts: number };
  recentBlockhash: string;
  instructions: { programIdIndex: number; accounts: number[]; data: string }[];
  config: { computeUnitLimit: number | null; heapSize: number | null; loadedAccountsDataSizeLimit: number | null; priorityFee: number | null };
  signatures: string[];
  fee: number;
}

const fixtures = JSON.parse(readFileSync(new URL('./fixtures/solana-v1-tx.json', import.meta.url), 'utf8')) as Fixture[];

test('real version 1 transactions are read as the node reads them', () => {
  assert.ok(fixtures.length >= 2);
  for (const fixture of fixtures) {
    const bytes = new Uint8Array(Buffer.from(fixture.base64, 'base64'));
    assert.equal(bytes[0], V1_PREFIX);
    const tx = parseTransaction(bytes);
    const { message } = tx;
    assert.equal(message.version, 1);
    assert.deepEqual(message.staticKeys, fixture.accountKeys);
    assert.equal(message.numRequiredSignatures, fixture.header.numRequiredSignatures);
    assert.equal(message.numReadonlySigned, fixture.header.numReadonlySignedAccounts);
    assert.equal(message.numReadonlyUnsigned, fixture.header.numReadonlyUnsignedAccounts);
    assert.equal(message.recentBlockhash, fixture.recentBlockhash);
    assert.equal(message.instructions.length, fixture.instructions.length);
    message.instructions.forEach((instruction, i) => {
      assert.equal(instruction.programIdIndex, fixture.instructions[i].programIdIndex);
      assert.deepEqual(instruction.accounts, fixture.instructions[i].accounts);
      assert.equal(encodeBase58(instruction.data), fixture.instructions[i].data);
    });
    assert.equal(message.config?.computeUnitLimit, fixture.config.computeUnitLimit ?? undefined);
    assert.equal(message.config?.loadedAccountsDataSize, fixture.config.loadedAccountsDataSizeLimit ?? undefined);
    assert.equal(message.config?.heapSize, fixture.config.heapSize ?? undefined);
    assert.equal(message.config?.priorityFee ?? 0n, BigInt(fixture.config.priorityFee ?? 0));
    assert.deepEqual(message.lookups, []);
    // the fee the chain charged: 5000 per signature and the priority fee as a total
    assert.equal(messageFee(message), BigInt(fixture.fee));
    // the signatures follow the message and sign exactly its bytes
    assert.deepEqual(tx.signatures.map((signature) => encodeBase58(signature)), fixture.signatures);
    assert.equal(transactionId(bytes), fixture.signature);
    const payer = decodeBase58(message.staticKeys[0]);
    assert.ok(ed25519.verify(tx.signatures[0], tx.messageBytes, payer), 'Unterschrift über die Nachricht mit Präfix');
    // written back byte for byte, and unsigned with empty signatures behind the message
    assert.deepEqual(serializeTransaction(tx.signatures, tx.messageBytes), bytes);
    assert.deepEqual(parseMessage(tx.messageBytes), message);
    const unsigned = unsignedTransaction(tx.messageBytes);
    assert.equal(unsigned.length, bytes.length);
    assert.deepEqual(unsigned.slice(0, tx.messageBytes.length), tx.messageBytes);
  }
});

test('version 1 refuses unknown settings, half a fee mask and missing accounts', () => {
  const bytes = new Uint8Array(Buffer.from(fixtures[0].base64, 'base64'));
  const { messageBytes } = parseTransaction(bytes);
  // the mask is the u32 right after the prefix and the 3 header bytes
  const unknown = messageBytes.slice();
  unknown[4] |= 0b100000;
  assert.throws(() => parseMessage(unknown), /Einstellungen, die die App nicht kennt/);
  const half = messageBytes.slice();
  half[4] = (half[4] & ~0b11) | 0b01;
  assert.throws(() => parseMessage(half), /Gebühr der Transaktion/);
  assert.throws(() => parseMessage(messageBytes.slice(0, -1)), /zu kurz/);
  assert.throws(() => parseTransaction(bytes.slice(0, -1)), /zu kurz/);
});
