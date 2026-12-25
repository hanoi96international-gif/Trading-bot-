import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dappEffects, looksLikeTransaction, messageText, onlyGives, programName, usesNonce } from '../src/app/solana-dapp-wallet.ts';
import { publicKeyBytes, u64Bytes } from '../src/solana/base.ts';
import { SYSTEM_PROGRAM, TOKEN_PROGRAM, USDC_MINT, WSOL_MINT } from '../src/solana/programs.ts';
import type { RawAccount } from '../src/solana/rpc.ts';
import { compileLegacyMessage, parseMessage, unsignedTransaction } from '../src/solana/tx.ts';
import { newSolanaKeypair } from '../src/solana/keys.ts';

const owner = newSolanaKeypair().address;
const stranger = newSolanaKeypair().address;

/** A token account (165 bytes): mint, owner, amount, optional delegate and close authority. */
function tokenAccount(mint: string, holder: string, amount: bigint, extra: { delegate?: string; close?: string } = {}): RawAccount {
  const data = new Uint8Array(165);
  data.set(publicKeyBytes(mint), 0);
  data.set(publicKeyBytes(holder), 32);
  data.set(u64Bytes(amount), 64);
  const view = new DataView(data.buffer);
  if (extra.delegate) {
    view.setUint32(72, 1, true);
    data.set(publicKeyBytes(extra.delegate), 76);
  }
  data[108] = 1;
  if (extra.close) {
    view.setUint32(129, 1, true);
    data.set(publicKeyBytes(extra.close), 133);
  }
  return { lamports: 2_039_280n, owner: TOKEN_PROGRAM, data, executable: false };
}
const wallet = (lamports: bigint, program = SYSTEM_PROGRAM): RawAccount => ({ lamports, owner: program, data: new Uint8Array(), executable: false });

test('what a page transaction does to the wallet: SOL with wrapped SOL, tokens by mint, only the wallet\'s accounts', () => {
  const effects = dappEffects(
    owner,
    ['w', 'usdc', 'wsol', 'pool'],
    [wallet(1_000_000_000n), tokenAccount(USDC_MINT, owner, 5_000_000n), undefined, tokenAccount(USDC_MINT, stranger, 9n)],
    [wallet(500_000_000n), tokenAccount(USDC_MINT, owner, 80_000_000n), tokenAccount(WSOL_MINT, owner, 0n), tokenAccount(USDC_MINT, stranger, 1n)],
  );
  // 0.5 SOL left the wallet, 2,039,280 lamports sit in the new wrapped SOL account (still the wallet's)
  assert.equal(effects.solChange, -500_000_000n + 2_039_280n);
  assert.deepEqual([...effects.tokenChanges], [[USDC_MINT, 75_000_000n]]);
  assert.deepEqual(effects.dangers, []);
  assert.deepEqual(effects.warnings, []);
});

test('refused: the wallet handed to a program, a token account given away; warned: a delegate, a close authority', () => {
  const handed = dappEffects(owner, ['w'], [wallet(10n)], [wallet(10n, TOKEN_PROGRAM)]);
  assert.equal(handed.dangers.length, 1);
  const given = dappEffects(owner, ['w', 't'], [wallet(10n), tokenAccount(USDC_MINT, owner, 5n)], [wallet(10n), tokenAccount(USDC_MINT, stranger, 5n)]);
  assert.match(given.dangers.join(), /jemand anderem geben/);
  assert.equal(given.tokenChanges.get(USDC_MINT), -5n, 'das Konto gehört danach nicht mehr der Wallet');
  const allowed = dappEffects(
    owner,
    ['w', 't'],
    [wallet(10n), tokenAccount(USDC_MINT, owner, 5n)],
    [wallet(10n), tokenAccount(USDC_MINT, owner, 5n, { delegate: stranger, close: stranger })],
  );
  assert.deepEqual(allowed.dangers, []);
  assert.equal(allowed.warnings.length, 2);
});

test('messages: a transaction is never signed as a message; text shown as text, bytes as hex', () => {
  const message = compileLegacyMessage(owner, [{ programId: SYSTEM_PROGRAM, keys: [{ pubkey: owner, isSigner: true, isWritable: true }], data: new Uint8Array([2, 0, 0, 0]) }], owner);
  assert.equal(looksLikeTransaction(message), true);
  assert.equal(looksLikeTransaction(unsignedTransaction(message)), true);
  assert.equal(looksLikeTransaction(new TextEncoder().encode('Sign in to jup.ag')), false);
  assert.equal(messageText(new TextEncoder().encode('Sign in to jup.ag')), 'Sign in to jup.ag');
  assert.match(messageText(new Uint8Array([0, 1, 2, 255])), /^0x000102ff \(4 Byte, kein Text\)$/);
  assert.equal(programName('whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc'), 'Orca Whirlpools');
  assert.equal(programName(stranger), `${stranger.slice(0, 4)}…${stranger.slice(-4)}`);
});

test('giving without getting is told apart from fees, swaps and payments', () => {
  const effects = (solChange: bigint, ...changes: bigint[]) => ({ solChange, tokenChanges: new Map(changes.map((change, i) => [`mint${i}`, change])) });
  assert.equal(onlyGives(effects(-5_000n)), false, 'nur die Gebühr');
  assert.equal(onlyGives(effects(-2_044_280n)), false, 'ein neues Token-Konto');
  assert.equal(onlyGives(effects(-500_000_000n)), true, 'SOL weg');
  assert.equal(onlyGives(effects(-5_000n, -1n)), true, 'Token weg');
  assert.equal(onlyGives(effects(-500_000_000n, 75_000_000n)), false, 'ein Tausch');
  assert.equal(onlyGives(effects(9n, -1n)), false, 'Token gegen SOL');
});

test('a transaction that never runs out is recognised', () => {
  const nonce = { programId: SYSTEM_PROGRAM, keys: [{ pubkey: owner, isSigner: true, isWritable: true }], data: new Uint8Array([4, 0, 0, 0]) };
  const transfer = { ...nonce, data: new Uint8Array([2, 0, 0, 0]) };
  assert.equal(usesNonce(parseMessage(compileLegacyMessage(owner, [nonce, transfer], owner))), true);
  assert.equal(usesNonce(parseMessage(compileLegacyMessage(owner, [transfer], owner))), false);
});
