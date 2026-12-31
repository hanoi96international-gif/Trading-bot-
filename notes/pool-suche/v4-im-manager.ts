// Does the position manager know these V4 pools (then money lies there that no scan counted), or did another contract
// put it in? Usage: … v4-im-manager.ts <chainId> <output of v4-ausserhalb.ts>. S: a folder with the counts of
// scripts/pool-scan ($S/ketten2/<chain>.json), runs of the directory program ($S/verzeichnis/<run>/) and CoinGecko's
// coin list with platforms ($S/arten/cg-liste.json).
import { readFileSync } from 'node:fs';
import { Contract } from 'ethers';
import { PoolVerifier } from '../../src/pool-verify.ts';
import { providerOf } from '../../scripts/finder-list.ts';
const S = process.env.S!;
const [chainId, file] = [process.argv[2]!, process.argv[3]!];
const node = providerOf(chainId);
const verifier = new PoolVerifier(() => node);
const npm = verifier.v4On(chainId)!.npm;
const keys = new Contract(await npm.getAddress(), ['function poolKeys(bytes25) view returns (address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)'], node);
const inIt = new Set((JSON.parse(readFileSync(`${S}/verzeichnis/neu1/pools.json`, 'utf8')).chains[chainId].p as any[]).map((row) => row[1]));
const why = new Map((JSON.parse(readFileSync(`${S}/verzeichnis/neu1/herkunft.json`, 'utf8')) as any[]).filter((row) => row.key.startsWith(`${chainId}:`)).map((row) => [row.key.split(':')[1], row]));
for (const [, id, name] of readFileSync(file, 'utf8').matchAll(/^(0x[0-9a-f]{64}) (.{1,18})/gm)) {
  const key = await keys.poolKeys!(id!.slice(0, 52)).catch((e: Error) => ({ error: e.message.slice(0, 50) }));
  console.log(id!.slice(0, 12), name, key.error ?? (Number(key.tickSpacing) ? `Position-Manager kennt ihn: ${key.fee}/${key.tickSpacing}` : 'NICHT im Position-Manager'), inIt.has(id!) ? 'im Verzeichnis' : '', JSON.stringify(why.get(id!)?.by ?? null));
}
process.exit(0);
