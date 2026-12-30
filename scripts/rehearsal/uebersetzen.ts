// Compiles Rehearsal.sol into src/rehearsal-code.ts (runtime code only; it is never deployed, see the contract).
// Usage: SOLC=/opt/conan-tools/tools/solc-0.7.6 npx tsx scripts/rehearsal/uebersetzen.ts
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const text = execFileSync(
  process.env.SOLC ?? '/opt/conan-tools/tools/solc-0.7.6',
  ['--optimize', '--optimize-runs', '200', '--metadata-hash', 'none', '--bin-runtime', 'scripts/rehearsal/Rehearsal.sol'],
  { stdio: ['ignore', 'pipe', 'inherit'] },
).toString();
const code = /Rehearsal\.sol:Rehearsal =+\s+Binary of the runtime part:\s+([0-9a-f]+)/.exec(text)?.[1];
if (!code) throw new Error('kein Code in der Ausgabe von solc');
writeFileSync(
  'src/rehearsal-code.ts',
  `// Runtime code of scripts/rehearsal/Rehearsal.sol, made by scripts/rehearsal/uebersetzen.ts. It is never deployed: the\n// app places it at the wallet's address for one eth_call (src/rehearsal.ts).\nexport const REHEARSAL_CODE =\n  '0x${code}';\n`,
);
console.log(`Rehearsal: ${code.length / 2} Bytes`);
