import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ed25519 } from '@noble/curves/ed25519';
import { LangEn, Mnemonic } from 'ethers';
import {
  decodeBase58,
  decodeCompactU16,
  encodeBase58,
  encodeCompactU16,
  isOnCurve,
  isSolanaAddress,
  publicKeyBytes,
} from '../src/solana/base.ts';
import {
  deriveEd25519,
  exportPrivateKey,
  newSolanaKeypair,
  solanaFromMnemonic,
  solanaFromPrivateKey,
} from '../src/solana/keys.ts';
import {
  USDC_MINT,
  associatedTokenAddress,
  createAssociatedTokenAccountIdempotent,
  parseTokenAccount,
  transferChecked,
  transferSol,
  TOKEN_PROGRAM,
} from '../src/solana/programs.ts';
import {
  compileLegacyMessage,
  compileV0Message,
  instructionPrograms,
  isStaticWritable,
  parseLookupTable,
  parseMessage,
  parseTransaction,
  signTransaction,
  transactionId,
  unsignedTransaction,
} from '../src/solana/tx.ts';

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');

test('base58 like Bitcoin and Solana', () => {
  assert.equal(encodeBase58(new TextEncoder().encode('Hello World!')), '2NEpo7TZRRrLZSi2U');
  assert.equal(encodeBase58(new Uint8Array(32)), '11111111111111111111111111111111');
  assert.equal(encodeBase58(Uint8Array.of(0, 0, 1)), '112');
  assert.deepEqual(decodeBase58('112'), Uint8Array.of(0, 0, 1));
  for (let i = 0; i < 50; i++) {
    const bytes = Uint8Array.from({ length: i % 40 }, (_, j) => (j < 3 && i % 3 === 0 ? 0 : (i * 31 + j * 7) & 0xff));
    assert.deepEqual(decodeBase58(encodeBase58(bytes)), bytes);
  }
  assert.throws(() => decodeBase58('0OIl'));
  assert.equal(isSolanaAddress(USDC_MINT), true);
  assert.equal(isSolanaAddress('0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'), false);
  assert.throws(() => publicKeyBytes('abc'), /keine Solana-Adresse/);
});

test('compact-u16', () => {
  const cases: [number, number[]][] = [
    [0, [0]],
    [127, [0x7f]],
    [128, [0x80, 1]],
    [16383, [0xff, 0x7f]],
    [16384, [0x80, 0x80, 1]],
    [65535, [0xff, 0xff, 3]],
  ];
  for (const [value, bytes] of cases) {
    assert.deepEqual(Array.from(encodeCompactU16(value)), bytes);
    assert.deepEqual(decodeCompactU16(Uint8Array.from([9, ...bytes]), 1), [value, bytes.length]);
  }
});

test('keys: SLIP-0010 vector, Phantom path, imported keys', () => {
  // SLIP-0010 test vector 1 (ed25519)
  const seed = Uint8Array.from(Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex'));
  assert.equal(hex(deriveEd25519(seed, [])), '2b4be7f19ee27bbf30c667b642d5f4aa69fd169872f8fc3059c08ebae2eb19e7');
  assert.equal(hex(deriveEd25519(seed, [0])), '68e0fe46dfb67e368c75379acec591dad19df3cde26e63b93a8e704f1dade7a3');
  assert.equal(hex(deriveEd25519(seed, [0, 1])), 'b1d0bad404bf35da785a64ca1ac54b2617211d2777696fbffaf208f746ae84f2');
  // Phantom and Solflare show this address for the well-known test phrase (m/44'/501'/0'/0')
  const mnemonic = Mnemonic.fromPhrase(`${'abandon '.repeat(11)}about`, undefined, LangEn.wordlist());
  const first = solanaFromMnemonic(mnemonic, 0);
  assert.equal(first.address, 'HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk');
  // export and import as Phantom does (base58 of 64 bytes) and as solana-keygen (JSON)
  const exported = exportPrivateKey(first);
  assert.equal(solanaFromPrivateKey(exported).address, first.address);
  const json = JSON.stringify([...first.secret, ...decodeBase58(first.address)]);
  assert.equal(solanaFromPrivateKey(json).address, first.address);
  // a typo in the public half is noticed
  const broken = decodeBase58(exported);
  broken[63] ^= 1;
  assert.throws(() => solanaFromPrivateKey(encodeBase58(broken)), /passt nicht/);
  assert.throws(() => solanaFromPrivateKey(`0x${'11'.repeat(32)}`), /EVM/);
  assert.throws(() => solanaFromPrivateKey(`${'abandon '.repeat(11)}about`), /Seed-Phrase/);
  const fresh = newSolanaKeypair();
  assert.equal(isOnCurve(publicKeyBytes(fresh.address)), true);
});

test('associated token account like the token program', () => {
  // Relay named this account as the USDC account of the wallet in a quote
  assert.equal(
    associatedTokenAddress('9Pc2WpxZG2ToAv7gDs1ojR1GUrbiFYaL3hbGYzfNzy5u', USDC_MINT),
    'CZWzuwwPLAS9b1nqbeqhSCjFwEZMiy2AmmkkFa2hRZ78',
  );
  assert.equal(isOnCurve(publicKeyBytes('CZWzuwwPLAS9b1nqbeqhSCjFwEZMiy2AmmkkFa2hRZ78')), false);
});

test('legacy and v0 messages: build, read, sign', () => {
  const payer = newSolanaKeypair();
  const other = newSolanaKeypair().address;
  const blockhash = encodeBase58(Uint8Array.from({ length: 32 }, (_, i) => i + 1));
  const ata = associatedTokenAddress(other, USDC_MINT);
  const own = associatedTokenAddress(payer.address, USDC_MINT);
  const instructions = [
    transferSol(payer.address, other, 1_000_000n),
    createAssociatedTokenAccountIdempotent(payer.address, other, USDC_MINT, TOKEN_PROGRAM),
    transferChecked(own, USDC_MINT, ata, payer.address, 5_000_000n, 6, TOKEN_PROGRAM),
  ];
  const legacy = compileLegacyMessage(payer.address, instructions, blockhash);
  const message = parseMessage(legacy);
  assert.equal(message.version, 'legacy');
  assert.equal(message.staticKeys[0], payer.address);
  assert.equal(message.numRequiredSignatures, 1);
  assert.equal(message.recentBlockhash, blockhash);
  assert.deepEqual(instructionPrograms(message), ['11111111111111111111111111111111', 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL', TOKEN_PROGRAM]);
  // writable: payer, other, ata, own; the mint and programs are readonly
  const writable = message.staticKeys.filter((_, i) => isStaticWritable(message, i));
  assert.deepEqual(new Set(writable), new Set([payer.address, other, ata, own]));
  // the accounts of each instruction point to the same keys
  assert.deepEqual(
    message.instructions[2].accounts.map((i) => message.staticKeys[i]),
    [own, USDC_MINT, ata, payer.address],
  );

  const unsigned = parseTransaction(unsignedTransaction(legacy));
  const signed = signTransaction(unsigned, payer);
  const parsed = parseTransaction(signed);
  assert.equal(ed25519.verify(parsed.signatures[0], parsed.messageBytes, publicKeyBytes(payer.address)), true);
  assert.equal(transactionId(signed), encodeBase58(parsed.signatures[0]));
  assert.throws(() => signTransaction(unsigned, newSolanaKeypair()), /nicht für diese Wallet/);

  // v0 with a lookup table: the mint and the token program come from the table
  const tableAddress = newSolanaKeypair().address;
  const tableData = new Uint8Array(56 + 32 * 3);
  new DataView(tableData.buffer).setUint32(0, 1, true);
  [other, USDC_MINT, ata].forEach((key, i) => tableData.set(decodeBase58(key), 56 + 32 * i));
  const table = parseLookupTable(tableAddress, tableData)!;
  assert.deepEqual(table.addresses, [other, USDC_MINT, ata]);
  const v0 = parseMessage(compileV0Message(payer.address, instructions, blockhash, [table]));
  assert.equal(v0.version, 0);
  assert.equal(v0.staticKeys.includes(USDC_MINT), false);
  assert.deepEqual(v0.lookups, [{ table: tableAddress, writable: [0, 2], readonly: [1] }]);
  // index after the static keys: writable from the table, then readonly
  const n = v0.staticKeys.length;
  assert.deepEqual(v0.instructions[2].accounts.slice(0, 3), [v0.staticKeys.indexOf(own), n + 2, n + 1]);
  assert.ok(signTransaction(parseTransaction(unsignedTransaction(compileV0Message(payer.address, instructions, blockhash, [table]))), payer));
});

test('token account fields', () => {
  const data = new Uint8Array(165);
  const owner = newSolanaKeypair().address;
  const delegate = newSolanaKeypair().address;
  data.set(decodeBase58(USDC_MINT), 0);
  data.set(decodeBase58(owner), 32);
  new DataView(data.buffer).setBigUint64(64, 123_456n, true);
  new DataView(data.buffer).setUint32(72, 1, true);
  data.set(decodeBase58(delegate), 76);
  data[108] = 1;
  const parsed = parseTokenAccount(data)!;
  assert.equal(parsed.mint, USDC_MINT);
  assert.equal(parsed.owner, owner);
  assert.equal(parsed.amount, 123_456n);
  assert.equal(parsed.delegate, delegate);
  assert.equal(parsed.closeAuthority, undefined);
  assert.equal(parseTokenAccount(new Uint8Array(10)), undefined);
});
