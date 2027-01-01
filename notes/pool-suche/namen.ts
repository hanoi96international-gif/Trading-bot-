// Symbol, name, supply of tokens, and whether the app knows them. Usage: … namen.ts <chainId> <token …>
import { Contract } from 'ethers';
import { listedToken } from '../../src/token-list.ts';
import { fundAddresses, trustedToken } from '../../src/fund-tokens.ts';
import { providerOf } from '../../scripts/finder-list.ts';
const [chainId, ...tokens] = process.argv.slice(2);
const node = providerOf(chainId!);
const funds = fundAddresses();
await Promise.all(tokens.map(async (t) => {
  const c = new Contract(t, ['function symbol() view returns (string)', 'function name() view returns (string)', 'function totalSupply() view returns (uint256)', 'function decimals() view returns (uint8)'], node);
  const [s, n, d, sup] = await Promise.all([c.symbol!(), c.name!(), c.decimals!(), c.totalSupply!()].map((p) => (p as Promise<unknown>).catch(() => '?')));
  console.log(t, s, '|', n, '| Dezimalen', String(d), 'Menge', Number(sup) / 10 ** Number(d), trustedToken(chainId!, t) ? 'bekannt' : 'UNBEKANNT', listedToken(chainId!, t)?.symbol ?? '', funds.has(`${chainId}:${t}`) ? 'Fonds' : '');
}));
process.exit(0);
