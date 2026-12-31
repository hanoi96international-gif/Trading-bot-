// Uniswap's own list of its contracts (github.com/Uniswap/contracts, folder deployments, cloned to
// /home/user/uniswap/contracts) against the app's (src/dexes.ts). Before each larger release: a chain may have got
// Uniswap since.
import { existsSync, readFileSync } from 'node:fs';
import { CHAINS } from '../../src/chains.ts';
import { dexContracts } from '../../src/dexes.ts';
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
}
