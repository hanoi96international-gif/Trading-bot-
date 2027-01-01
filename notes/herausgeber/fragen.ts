// asks a contract every function of its code that takes nothing (and those that take an address, with a given one). args: chain:address [argument address]
import { getAddress } from 'ethers';
import { MULTICALL3, aggregate3Data, decodeAggregate3 } from '../../src/multicall.ts';
import { rpcUrls } from './knoten-liste.ts';
import { SLOTS } from './wesen.ts';
import { rpc } from './werk.ts';
const [where, argument] = process.argv.slice(2) as [string, string?];
const [chain, address] = where.toLowerCase().split(':') as [string, string];
const url = rpcUrls(chain)[0]!;
const slot = async (key: string) => { const v = await rpc(url, 'eth_getStorageAt', [address, key, 'latest']); return /^0x0*$/.test(v) ? undefined : `0x${v.slice(26)}`; };
const [impl, beacon] = [await slot(SLOTS.impl), await slot(SLOTS.beacon)];
let logic = impl ?? address;
if (beacon) logic = `0x${(await rpc(url, 'eth_call', [{ to: beacon, data: '0x5c60da1b' }, 'latest'])).slice(26)}`;
const code: string = await rpc(url, 'eth_getCode', [logic, 'latest']);
console.log(`${where}: beacon ${beacon ?? '-'}, Logik ${logic} (${code.length / 2 - 1} B)`);
const selectors = new Set<string>();
const bytes = Buffer.from(code.slice(2), 'hex');
for (let i = 0; i < bytes.length; i++) { const op = bytes[i]!; if (op === 0x63) selectors.add(`0x${bytes.subarray(i + 1, i + 5).toString('hex')}`); if (op >= 0x60 && op <= 0x7f) i += op - 0x5f; }
const list = [...selectors];
const show = (hex: string): string => {
  const words = hex.slice(2).match(/.{64}/g) ?? [];
  if (words.length === 1) { const w = words[0]!; return /^0{24}[0-9a-f]{40}$/.test(w) && !/^0{40}/.test(w) ? getAddress(`0x${w.slice(24)}`) : BigInt(`0x${w}`) < 10n ** 30n ? BigInt(`0x${w}`).toString() : `0x${w}`; }
  if (words.length >= 3 && BigInt(`0x${words[0]}`) === 32n && Number(BigInt(`0x${words[1]}`)) <= 200) { const n = Number(BigInt(`0x${words[1]}`)); const body = hex.slice(2 + 128, 2 + 128 + n * 2); const text = Buffer.from(body, 'hex').toString('utf8'); if (/^[\x20-\x7e]*$/.test(text) && n) return `"${text}"`; return `Liste/Text ${n}: ${words.slice(2, 5).map((w) => w.replace(/^0+/, '')).join(' ')}`; }
  return `${words.length} Wörter ${hex.slice(0, 200)}`;
};
for (const [what, data] of [['ohne', ''], ...(argument ? [['mit Adresse', argument.slice(2).toLowerCase().padStart(64, '0')]] : [])] as [string, string][]) {
  const raw = await rpc(url, 'eth_call', [{ to: MULTICALL3, data: aggregate3Data(list.map((s) => ({ to: address, data: s + data }))) }, 'latest']);
  const answers = decodeAggregate3(raw, list.length)!;
  console.log(`-- ${what}: ${answers.filter((a) => a.success && a.returnData !== '0x').length} von ${list.length} antworten`);
  answers.forEach((a, i) => { if (a.success && a.returnData.length > 2) console.log(`  ${list[i]} ${show(a.returnData).slice(0, 220)}`); });
}
