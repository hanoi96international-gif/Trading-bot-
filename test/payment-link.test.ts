import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readLink } from '../src/app/payment-link.ts';

const TO = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const SOL = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

test('links: plain addresses of both families and names', () => {
  assert.deepEqual(readLink(` ${TO}\n`), { kind: 'pay', family: 'evm', to: TO, plain: true });
  assert.deepEqual(readLink(TO.toLowerCase()), { kind: 'pay', family: 'evm', to: TO, plain: true });
  assert.deepEqual(readLink(SOL), { kind: 'pay', family: 'solana', to: SOL, plain: true });
  assert.deepEqual(readLink('Vitalik.eth'), { kind: 'pay', family: 'evm', to: 'vitalik.eth', name: true, plain: true });
  const broken = readLink(TO.replace('d8dA', 'D8dA'));
  assert.equal(broken.kind, 'unknown');
  assert.match((broken as { reason: string }).reason, /Prüfsumme/);
});

test('links: payment requests by EIP-681', () => {
  assert.deepEqual(readLink(`ethereum:${TO}`), { kind: 'pay', family: 'evm', to: TO, plain: true });
  assert.deepEqual(readLink(`ethereum:pay-${TO}@8453?value=2.014e18`), { kind: 'pay', family: 'evm', to: TO, chainId: '8453', raw: 2_014_000_000_000_000_000n });
  assert.deepEqual(readLink(`ethereum:${USDC}@0x2105/transfer?address=${TO}&uint256=1.5e6`), { kind: 'pay', family: 'evm', to: TO, token: USDC, chainId: '8453', raw: 1_500_000n });
  assert.deepEqual(readLink('ethereum:alice.eth?value=1'), { kind: 'pay', family: 'evm', to: 'alice.eth', name: true, raw: 1n });
  // no whole number of the smallest unit
  assert.equal(readLink(`ethereum:${TO}?value=1.23e1`).kind, 'unknown');
  assert.equal(readLink(`ethereum:${TO}?value=-5`).kind, 'unknown');
});

test('links: any other call than a transfer is refused', () => {
  const approve = readLink(`ethereum:${USDC}@8453/approve?address=${TO}&uint256=1e30`);
  assert.equal(approve.kind, 'unknown');
  assert.match((approve as { reason: string }).reason, /„approve“.*nur Überweisungen/);
  assert.equal(readLink(`ethereum:${USDC}/transfer?address=${USDC}&uint256=1`).kind, 'unknown', 'an den Token-Vertrag selbst');
  assert.equal(readLink('solana:https%3A%2F%2Fexample.com%2Fpay').kind, 'unknown', 'fremde Seite schreibt die Transaktion');
});

test('links: Solana Pay', () => {
  assert.deepEqual(readLink(`solana:${SOL}?amount=1.5&spl-token=${MINT}&label=Kiosk&message=Kaffee`), { kind: 'pay', family: 'solana', to: SOL, amount: '1.5', token: MINT, label: 'Kiosk: Kaffee' });
  assert.deepEqual(readLink(`solana:${SOL}`), { kind: 'pay', family: 'solana', to: SOL, plain: true });
  assert.equal(readLink(`solana:${SOL}?amount=1e3`).kind, 'unknown');
  assert.equal(readLink('solana:abc').kind, 'unknown');
});

test('links: WalletConnect, also wrapped in the link of another wallet, and web pages', () => {
  const uri = 'wc:7f6e504bfad60b485450578e05678ed3e8e8c4751d3c6160be17160d63ec90f9@2?relay-protocol=irn&symKey=587d5484ce2a2a6ee3ba1962fdd7e8588e06200c46823bd18fbd67def96ad303';
  assert.deepEqual(readLink(uri), { kind: 'walletconnect', uri });
  assert.deepEqual(readLink(`https://metamask.app.link/wc?uri=${encodeURIComponent(uri)}`), { kind: 'walletconnect', uri });
  assert.deepEqual(readLink(`conanmoney://wc?uri=${encodeURIComponent(uri)}`), { kind: 'walletconnect', uri });
  assert.deepEqual(readLink('https://aero.xyz/swap?x=1'), { kind: 'page', url: 'https://aero.xyz/swap?x=1' });
  assert.deepEqual(readLink('conanmoney://aktion/senden'), { kind: 'action', action: 'senden' });
  assert.equal(readLink('conanmoney://aktion/loeschen').kind, 'unknown');
  assert.equal(readLink('http://aero.xyz').kind, 'unknown');
  assert.equal(readLink('javascript:alert(1)').kind, 'unknown');
});

test('links: a secret is never taken for anything else', () => {
  assert.deepEqual(readLink(`0x${'ab'.repeat(32)}`), { kind: 'secret' });
  assert.deepEqual(readLink('ab'.repeat(32)), { kind: 'secret' });
  assert.deepEqual(readLink('test test test test test test test test test test test junk'), { kind: 'secret' });
});
