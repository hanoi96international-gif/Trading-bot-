// who holds the roles of a token. args: chain:address …
import { AbiCoder, id } from 'ethers';
import { rpcUrls } from './knoten-liste.ts';
import { rpc } from './werk.ts';
const c = AbiCoder.defaultAbiCoder();
const ROLES: Record<string, string> = { ADMIN: `0x${'0'.repeat(64)}`, MINTER: id('MINTER_ROLE'), BURNER: id('BURNER_ROLE'), PAUSER: id('PAUSER_ROLE'), MANAGER: id('MANAGER_ROLE'), DEPLOYER: id('DEPLOYER_ROLE'), ISSUER: id('ISSUER_ROLE'), OPERATOR: id('OPERATOR_ROLE'), X82: '0x82aefa24', };
await Promise.all(process.argv.slice(2).map(async (arg) => {
  const [chain, address] = arg.split(':') as [string, string];
  const url = rpcUrls(chain)[0]!;
  const lines: string[] = [];
  for (const [name, raw] of Object.entries(ROLES)) {
    const role = raw.length === 10 ? await rpc(url, 'eth_call', [{ to: address, data: raw }, 'latest']).catch(() => undefined) : raw;
    if (!role || role.length !== 66) continue;
    const count = await rpc(url, 'eth_call', [{ to: address, data: `0xca15c873${role.slice(2)}` }, 'latest']).then((v) => Number(BigInt(v))).catch(() => undefined);
    if (!count) { if (count === undefined) { lines.push(`${name}: keine Aufzählung`); break; } continue; }
    const members = await Promise.all(Array.from({ length: Math.min(count, 5) }, (_, i) => rpc(url, 'eth_call', [{ to: address, data: `0x9010d07c${role.slice(2)}${i.toString(16).padStart(64, '0')}` }, 'latest']).then((v) => `0x${v.slice(26)}`).catch(() => '?')));
    const kinds = await Promise.all(members.map(async (m) => (m === '?' ? m : `${m} (${((await rpc(url, 'eth_getCode', [m, 'latest'])).length - 2) / 2} B, Nr. ${Number(await rpc(url, 'eth_getTransactionCount', [m, 'latest']))})`)));
    lines.push(`${name}: ${count}: ${kinds.join(', ')}`);
  }
  console.log(`${arg}\n   ${lines.join('\n   ')}`);
}));
void c;
