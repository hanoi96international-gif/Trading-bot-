#!/bin/bash
# The counter-checks of 2.4.0, Byreal and PancakeSwap on Solana (see notes/pool-suche/gegenproben/alle.sh):
# S=<scratch folder> bash notes/solana-dexe/gegenproben/alle.sh
: "${S:?S=<scratch folder> is missing}"
export S
cd "$(dirname "$0")/../../.." || exit 1
run() { echo "== $3 ($1)"; nice -n 19 python3 scripts/gegenprobe.py "$1" "$2" "notes/solana-dexe/gegenproben/$3"; }
run src/solana/clmm-programs.ts solana-clmm-programs.test.ts,solana-positions.test.ts programme.json
run src/solana/raydium-clmm.ts solana-clmm-programs.test.ts,solana-positions.test.ts raydium.json
run src/app/solana-positions.ts solana-place.test.ts,solana-depth.test.ts,solana-verzeichnis.test.ts liste.json
run scripts/solana-verzeichnis.ts solana-verzeichnis.test.ts verzeichnis.json
run src/solana/rpc.ts solana-program-accounts.test.ts knoten.json
run src/pool-sources.ts pool-directory.test.ts quelle.json
run src/pools.ts solana-clmm-programs.test.ts namen.json
run src/app/dom.ts currency.test.ts tag.json
run src/tax.ts tax.test.ts kaufkurs.json
run src/app/solana-positions-ui.ts solana-clmm-programs.test.ts karte.json
echo "Ende"
