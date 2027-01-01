#!/bin/bash
# The counter-checks of 2.3.4 (see notes/pool-suche/gegenproben/alle.sh): S=<scratch folder> bash notes/tempo/gegenproben/alle.sh
: "${S:?S=<scratch folder> is missing}"
export S
cd "$(dirname "$0")/../../.." || exit 1
run() { echo "== $3 ($1)"; nice -n 19 python3 scripts/gegenprobe.py "$1" "$2" "notes/tempo/gegenproben/$3"; }
run src/light-read.ts light-read.test.ts lesen.json
run src/app/platform.ts light-read.test.ts aufruf.json
run src/address-hash.ts light-read.test.ts pruefsumme.json
run src/lazy-interface.ts lazy-interface.test.ts,light-read.test.ts worte.json
run src/gauge-pools.ts gauge-pools.test.ts baender.json
run src/app/chain-pools.ts gauge-pools.test.ts chains.json
run src/app/pool-finder.ts pool-finder.test.ts finden.json
run src/app/range-reader.ts range-reader.test.ts karten.json
run src/pools.ts pools.test.ts speichern.json
run src/app/pool-listing.ts pool-directory.test.ts verzeichnis.json
run src/app/trader.ts trader-market.test.ts voraus.json
run src/app/trader.ts swap-ways.test.ts zugleich.json
run src/app/platform.ts node-trouble.test.ts block.json
run src/chain.ts node-trouble.test.ts grundpreis.json
run src/breathe.ts breathe.test.ts portionen.json
echo "Ende"
