#!/bin/bash
# Runs all counter-check lists of this folder one after another, at the lowest priority: every change of the rules for
# prices, money and abandoned pools is taken back by itself, and one of the named tests has to notice it.
#   S=<scratch folder> bash notes/pool-suche/gegenproben/alle.sh [list.json ...]
# "✘ KEIN TEST MERKT ES" means a test is missing.
: "${S:?S=<scratch folder> is missing}"
export S
cd "$(dirname "$0")/../../.." || exit 1
L=notes/pool-suche/gegenproben
only=" $* "
run() {
  if [ "$only" != "  " ] && [ "${only#* $3 }" = "$only" ]; then return; fi
  echo "== $3 ($1)"
  nice -n 19 python3 scripts/gegenprobe.py "$1" "$2" "$L/$3"
}
run src/screener.ts screener.test.ts,solana-tokens.test.ts,stock-market.test.ts,pool-auswahl.test.ts kurs-geld.json
run src/market-price.ts screener.test.ts kurs-geld-markt.json
run src/pool-numbers.ts pool-factories.test.ts,pool-lookup.test.ts,screener.test.ts,pool-auswahl.test.ts,pool-directory.test.ts geld-markt.json
run src/pool-sources.ts pool-sources.test.ts zwillinge.json
run src/pool-factories.ts pool-factories.test.ts,pool-lookup.test.ts geld-fabriken.json
run src/app/pool-lookup.ts pool-factories.test.ts,pool-lookup.test.ts geld-suche.json
run scripts/pool-scan/auswahl.ts pool-auswahl.test.ts markt-regel.json
run scripts/pool-scan/lesen.ts pool-auswahl.test.ts,screener.test.ts verlassen-lesen.json
run scripts/solana-verzeichnis.ts solana-verzeichnis.test.ts verlassen-solana.json
run scripts/solana-verzeichnis.ts solana-verzeichnis.test.ts solana-stumm.json
run src/app/solana-positions.ts solana-positions.test.ts kurs-solana.json
run src/app/solana-wallet.ts solana-tokens.test.ts,solana-wallet.test.ts kurs-solana-wallet.json
run src/app/bridge.ts currency.test.ts geld-bruecke.json
run src/app/trader.ts currency.test.ts geld-anlegen.json
run src/app/swap-ways-ui.ts swap-list.test.ts tausch-fenster.json
run src/app/stock-market.ts stock-market.test.ts,rwa.test.ts fonds-kurse.json
run src/app/pool-listing.ts pool-directory.test.ts fonds-summen.json
run src/app/catalog-pools.ts catalog-pools.test.ts,pool-directory.test.ts fonds-katalog.json
run src/app/pool-finder.ts pool-directory.test.ts fonds-quelle.json
run src/rwa.ts rwa.test.ts,stock-market.test.ts fonds-liste.json
run scripts/dollar-nachweis.ts dollar-nachweis.test.ts dollar-nachweis.json
run scripts/waehrungen-stand.ts currencies.test.ts,dollar-nachweis.test.ts waehrungen-stand.json
run src/fund-tokens.ts currencies.test.ts dollar-namen.json
run src/vaults.ts currencies.test.ts dollar-vault.json
run src/prices.ts prices.test.ts kurs-v4-geld.json
run src/fund-tokens.ts pool-auswahl.test.ts,pool-lookup.test.ts geld-namen.json
run src/app/hook-fee-ui.ts currencies.test.ts falsche-dollar.json
run scripts/pool-scan/lesen.ts pool-auswahl.test.ts liste-der-pools.json
echo "Ende"
