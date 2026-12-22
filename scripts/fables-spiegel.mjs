// Copies Fables' proofs file (the FABLES each wallet earned, with Merkle proofs) for the web app. S3 lets only
// www.fables.fi read it from a browser; raw.githubusercontent.com lets every site. The copy is split by the first byte of
// the wallet's address (256 files of a few KB): a phone fetches its part only, and GitHub sees only that byte. The app
// checks every proof against a root the stream holds on-chain, so the copy cannot change what a wallet may claim.
//
// node scripts/fables-spiegel.mjs <out-dir> [previous-index.json]
// Next to them the APR of staked liquidity of the last settled week (stream/apr.json, also closed to other sites).
//
// Writes <out-dir>/stream/00.json … ff.json, apr.json and stream/index.json; "changed=true|false" goes to $GITHUB_OUTPUT (the
// workflow) and stdout: false when the previous index names the same root (nothing to publish).
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// FABLES_QUELLE: another URL or a local file (tests)
const SOURCE = process.env.FABLES_QUELLE ?? 'https://fables-proofs.s3.amazonaws.com/stream/latest.json';
const HASH = /^0x[0-9a-fA-F]{64}$/;
const UINT = /^\d{1,78}$/;

const [out, previous] = process.argv.slice(2);
async function report(changed) {
  console.log(`changed=${changed}`);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
}

if (!out) {
  console.error('Aufruf: node scripts/fables-spiegel.mjs <ziel-ordner> [alter-index.json]');
  process.exit(2);
}

async function fetchFile() {
  if (!/^https?:/.test(SOURCE)) return JSON.parse(await readFile(SOURCE, 'utf8'));
  let last;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(SOURCE, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`S3 antwortet mit HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 5_000 * (attempt + 1)));
    }
  }
  throw last;
}

const file = await fetchFile();
if (typeof file?.root !== 'string' || !HASH.test(file.root) || !Array.isArray(file.leaves) || !UINT.test(String(file.asOf))) {
  throw new Error('Die Beweis-Datei von Fables hat ein unbekanntes Format.');
}
const root = file.root.toLowerCase();
const asOf = Number(file.asOf);

let old;
try {
  if (previous) old = JSON.parse(await readFile(previous, 'utf8'));
} catch {
  // no copy yet
}

/** What staked liquidity in range earned in the last settled week, per pool; undefined if fables.fi does not answer. */
async function stakedApr() {
  // like fablesEpoch() in src/fables.ts: weeks from Tuesday 0:00 UTC on, the last one that is over
  const epoch = Math.floor((Math.floor(Date.now() / 1000) - 432_000) / 604_800) - 1;
  if (old?.aprEpoch === epoch) return { epoch, kept: true };
  try {
    const response = await fetch(`https://www.fables.fi/api/staked-apr?week=${epoch}&v=3`, { signal: AbortSignal.timeout(30_000) });
    const body = await response.json();
    const markets = Object.fromEntries(Object.entries(body?.markets ?? {}).filter(([id, apr]) => HASH.test(id) && Number.isFinite(Number(apr))));
    return Object.keys(markets).length ? { epoch, markets } : undefined;
  } catch {
    return undefined;
  }
}
const apr = process.env.FABLES_QUELLE ? undefined : await stakedApr();

if (old?.root === root && !apr?.markets) {
  console.log(`Root ${root} ist schon gespiegelt.`);
  await report(false);
  process.exit(0);
}

// wallets only (kind 0, an address as uint); the app reads nothing else
const shards = new Map();
for (let byte = 0; byte < 256; byte++) shards.set(byte.toString(16).padStart(2, '0'), []);
let count = 0;
for (const leaf of file.leaves) {
  if (leaf?.kind !== 0 || typeof leaf.id !== 'string' || !UINT.test(leaf.id) || typeof leaf.cumulative !== 'string' || !UINT.test(leaf.cumulative)) continue;
  if (!Array.isArray(leaf.proof) || !leaf.proof.every((step) => typeof step === 'string' && HASH.test(step))) continue;
  const id = BigInt(leaf.id);
  if (id >= 1n << 160n) continue;
  const address = id.toString(16).padStart(40, '0');
  shards.get(address.slice(0, 2)).push({ kind: 0, id: leaf.id, cumulative: leaf.cumulative, proof: leaf.proof });
  count++;
}
if (count === 0) throw new Error('Die Beweis-Datei von Fables enthält keine Wallets.');

const dir = join(out, 'stream');
await mkdir(dir, { recursive: true });
for (const [prefix, leaves] of shards) {
  await writeFile(join(dir, `${prefix}.json`), JSON.stringify({ root, asOf: String(asOf), leaves }));
}
// the branch is written anew each time: a kept week comes from its published copy
const week = apr?.kept
  ? await fetch('https://raw.githubusercontent.com/hanoi96international-gif/Trading-bot-/fables-daten/stream/apr.json', { signal: AbortSignal.timeout(30_000) })
      .then((response) => (response.ok ? response.json() : undefined))
      .catch(() => undefined)
  : apr;
if (week?.markets) await writeFile(join(dir, 'apr.json'), JSON.stringify({ epoch: week.epoch, markets: week.markets }));
await writeFile(
  join(dir, 'index.json'),
  JSON.stringify({ root, asOf: String(asOf), ...(week?.markets ? { aprEpoch: week.epoch } : {}), wallets: count, source: SOURCE, copiedAt: new Date().toISOString() }, null, 1),
);
console.log(`${count} Wallets, Root ${root}, Abrechnung ${new Date(asOf * 1000).toISOString()}`);
await report(true);
