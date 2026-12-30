// Compiles PoolScan.sol into codes.json (runtime code only; it is never deployed, see the contract's comment).
// Usage: SOLC=/opt/conan-tools/tools/solc-0.7.6 npx tsx scripts/pool-scan/uebersetzen.ts
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const text = execFileSync(process.env.SOLC ?? '/opt/conan-tools/tools/solc-0.7.6', ['--optimize', '--optimize-runs', '200', '--metadata-hash', 'none', '--bin-runtime', 'scripts/pool-scan/PoolScan.sol'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
const codes = Object.fromEntries([...text.matchAll(/PoolScan\.sol:(\w+) =+\s+Binary of the runtime part:\s+([0-9a-f]+)/g)].map((m) => [m[1], '0x' + m[2]]));
writeFileSync('scripts/pool-scan/codes.json', JSON.stringify(codes));
console.log(Object.entries(codes).map(([name, code]) => `${name}: ${(code.length - 2) / 2} Bytes`).join(', '));
