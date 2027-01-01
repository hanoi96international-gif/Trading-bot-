// do the issuers' own contracts name their tokens? function names tried by selector
import { AbiCoder, id, ZeroHash } from 'ethers';
import { rpcUrls } from './knoten-liste.ts';
import { RWA_TOKENS } from '../../src/rwa.ts';
const call = async (chain: string, to: string, data: string): Promise<string> => {
  for (const url of rpcUrls(chain)) {
    try { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }), signal: AbortSignal.timeout(15_000) }); const j = await r.json() as any; if (j.result !== undefined) return j.result; if (/revert/i.test(j.error?.message ?? '')) return `(${j.error.message.slice(0, 40)})`; } catch {}
  }
  return '(stumm)';
};
const arg = (a: string) => a.slice(2).toLowerCase().padStart(64, '0');
const names = ['gmTokenAccepted(address)', 'isTokenDShare(address)', 'isTokenWrappedDShare(address)', 'getDShares()', 'isDShare(address)', 'acceptedTokens(address)', 'tokens(address)', 'isToken(address)'];
for (const n of names) console.log(n, id(n).slice(0, 10));
const of = (issuer: string, chain: string) => RWA_TOKENS.filter((t) => t.issuer === issuer).flatMap((t) => t.chains.filter((c) => c.chainId === chain).map((c) => c.address));
const tests: [string, string, string, string[]][] = [
  ['1', '0x2c158bc456e027b2affccadf1bdbd9f5fc4c5c8c', 'gmTokenAccepted(address)', ['0x71d24baeb0a033ec5f90ff65c4210545af378d97', '0xb2924278cc92e60db9b673d6a311d7a331dd703d', '0x2dd57b497c777d9825a5902114be81df98ede958', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48']],
  ['56', '0x91f8aff3738825e8eb16fc6f6b1a7a4647bdb299', 'gmTokenAccepted(address)', ['0x343ccbc9f8409f862008b7abebfff20ecf935c75', '0x55d398326f99059ff775485246999027b3197955']],
  ['42161', '0xb4ca72ea4d072c779254269fd56093d3adf603b8', 'isTokenDShare(address)', of('dinari','42161')],
  ['42161', '0xb4ca72ea4d072c779254269fd56093d3adf603b8', 'isTokenWrappedDShare(address)', of('dinari','42161')],
];
for (const [chain, to, name, tokens] of tests) console.log(chain, name, (await Promise.all(tokens.map(async (t) => `${t.slice(0, 8)}=${(await call(chain, to, id(name).slice(0, 10) + arg(t))).slice(-8)}`))).join(' '));
for (const [chain, to] of [['42161', '0xb4ca72ea4d072c779254269fd56093d3adf603b8'], ['1', '0x60b5e7eecb2aee0382db86491b8cffa39347c747']] as const) { const r = await call(chain, to, id('getDShares()').slice(0, 10)); console.log(chain, 'getDShares', r.length, r.slice(0, 200)); }
for (const [chain, to] of [['42161', '0xb4ca72ea4d072c779254269fd56093d3adf603b8'], ['1', '0x60b5e7eecb2aee0382db86491b8cffa39347c747']] as const) { const list = of('dinari', chain); const yes = await Promise.all(list.map(async (t) => [t, (await call(chain, to, id('isTokenDShare(address)').slice(0, 10) + arg(t))).endsWith('1'), (await call(chain, to, id('isTokenWrappedDShare(address)').slice(0, 10) + arg(t))).endsWith('1')])); console.log(chain, list.length, 'dShares', yes.filter((y) => y[1]).length, 'gehüllt', yes.filter((y) => y[2]).length, 'fehlend', yes.filter((y) => !y[1] && !y[2]).map((y) => y[0]).slice(0, 20).join(' ')); }
