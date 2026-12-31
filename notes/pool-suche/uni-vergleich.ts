// Uniswap's own list of its contracts (github.com/Uniswap/contracts, folder deployments, cloned to
// /home/user/uniswap/contracts) against the app's (src/dexes.ts). Before each larger release: a chain may have got
// Uniswap since. A contract of V4 the list leaves out (Avalanche, 31.12.2026) counts if its code is the one Uniswap lists
// on Base and it serves the same pool manager: NODE_USE_ENV_PROXY=1 npx tsx notes/pool-suche/uni-vergleich.ts
import { Contract, JsonRpcProvider } from 'ethers';
import { existsSync, readFileSync } from 'node:fs';
import { CHAINS } from '../../src/chains.ts';
import { dexContracts } from '../../src/dexes.ts';

const node = (id: string) => {
  const info = CHAINS.find((chain) => chain.id === id)! as any;
  return new JsonRpcProvider([info.rpcUrl, ...(info.rpcUrls ?? [])].flat().filter(Boolean)[0], Number(id), { staticNetwork: true });
};
/** The same code but for the addresses set at the deployment (they stand inside pushed words of 20 bytes and more). */
async function sameCode(id: string, key: 'stateView' | 'quoter' | 'swapRouter' | 'positionManager'): Promise<string> {
  const mine = dexContracts('uniswap-v4', id) as any;
  // (behind the code stands a hash of its sources, which differs with every compiler's folder)
  const code = async (chain: string) => (await node(chain).getCode((dexContracts('uniswap-v4', chain) as any)[key])).replace(/a264697066735822[0-9a-f]{68}64736f6c63[0-9a-f]{6}0033$/, '');
  const [own, base] = await Promise.all([code(id), code('8453')]);
  const words: [number, number][] = [];
  for (let at = 2; at < own.length; ) {
    const op = parseInt(own.slice(at, at + 2), 16);
    const pushed = op >= 0x60 && op <= 0x7f ? op - 0x5f : 0;
    if (pushed >= 20) words.push([at + 2, at + 2 + pushed * 2]);
    at += 2 + pushed * 2;
  }
  let outside = own.length === base.length ? 0 : Infinity;
  for (let at = 2; at < own.length && outside < Infinity; at += 2) if (own.slice(at, at + 2) !== base.slice(at, at + 2) && !words.some(([from, to]) => at >= from && at < to)) outside++;
  const manager = await new Contract(mine[key], ['function poolManager() view returns (address)'], node(id)).poolManager!().then(String).catch(() => 'nennt keinen PoolManager');
  return outside === 0 && manager.toLowerCase() === mine.poolManager.toLowerCase() ? 'derselbe Code wie auf Base, derselbe PoolManager' : `ANDERER CODE (${outside} Bytes) oder PoolManager ${manager}`;
}
for (const { id, name } of CHAINS) {
  const file = `/home/user/uniswap/contracts/deployments/${id}.md`;
  const [v3, v4] = [dexContracts('uniswap-v3', id), dexContracts('uniswap-v4', id)] as any[];
  if (!existsSync(file)) { console.log(name, id, 'keine Datei bei Uniswap; App:', v3 ? 'V3' : '', v4 ? 'V4' : ''); continue; }
  const text = readFileSync(file, 'utf8');
  // (the table on top: the latest)
  const of = (label: string) => new RegExp(`\\|?\\s*\\[?${label}\\]?[^\\n]{0,40}?(0x[0-9a-fA-F]{40})`).exec(text)?.[1];
  const said = { v3factory: of('UniswapV3Factory'), v3npm: of('NonfungiblePositionManager'), v3router: of('SwapRouter02'), v3quoter: of('QuoterV2|Quoter V2'), pm: of('PoolManager'), posm: of('PositionManager'), sv: of('StateView'), q4: of('V4 Quoter|V4Quoter'), ur: of('Universal Router|UniversalRouter') };
  const all = (address?: string) => (address && text.toLowerCase().includes(address.toLowerCase()) ? 'ok' : `NICHT DORT (${address})`);
  console.log(`${name} (${id}) V3 dort ${said.v3npm ?? 'nein'} / App ${v3 ? `npm ${all(v3.positionManager)} router ${all(v3.swapRouter)} quoter ${all(v3.quoter)}` : 'FEHLT'} | V4 dort ${said.posm ?? 'nein'} ${said.pm ?? ''} / App ${v4 ? `npm ${all(v4.positionManager)} sv ${all(v4.stateView)} q ${all(v4.quoter)} router ${all(v4.swapRouter)} pm ${all(v4.poolManager)}` : 'FEHLT'}`);
  for (const key of ['stateView', 'quoter', 'swapRouter', 'positionManager'] as const) {
    if (v4 && !text.toLowerCase().includes(v4[key].toLowerCase())) console.log(`  ${key} steht dort nicht: ${await sameCode(id, key)}`);
  }
}
