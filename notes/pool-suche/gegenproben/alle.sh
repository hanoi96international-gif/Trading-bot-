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
run src/pool-factories.ts pool-auswahl.test.ts,pool-factories.test.ts alle-token.json
run src/dex-adapter.ts first-slipstream.test.ts alt-aerodrome-adapter.json
run src/dexes.ts first-slipstream.test.ts alt-aerodrome-dexe.json
run src/rebalancer.ts first-slipstream.test.ts alt-aerodrome-gauge.json
run src/pool-sources.ts first-slipstream.test.ts,pool-sources.test.ts alt-aerodrome-quellen.json
run src/app/engine.ts first-slipstream.test.ts alt-aerodrome-suche.json
run src/rwa.ts gelernte-token.test.ts anbieter-warnung.json
run anleitung/dexe.md manual.test.ts anleitung-dexe.json
run src/app/pool-listing.ts pool-directory.test.ts ausgelassen-app.json
run src/pool-directory.ts pool-directory.test.ts ausgelassen-datei.json
run scripts/pool-scan/auswahl.ts pool-auswahl.test.ts ausgelassen-regel.json
run scripts/pool-scan/auswahl.ts pool-auswahl.test.ts auswahl.json
run src/dex-adapter.ts dex-adapter.test.ts dexe-adapter.json
run src/pool-verify.ts pool-verify.test.ts dexe-dazu.json
run src/pools.ts dex-adapter.test.ts dexe-namen.json
run src/pool-sources.ts dex-adapter.test.ts dexe-projekte.json
run src/dexes.ts dex-adapter.test.ts dexe-vertraege.json
run src/pools.ts currencies.test.ts dollar-finder.json
run src/buyable.ts buyable.test.ts,currencies.test.ts dollar-kauf.json
run src/prices.ts currencies.test.ts dollar-listen.json
run src/app/solana-positions.ts solana-bot.test.ts dollar-solana.json
run src/app/tax-ui.ts tax-view.test.ts dollar-steuerseite.json
run src/tax.ts tax.test.ts dollar-streng.json
run src/app/peg-watch.ts pegs.test.ts dollar-waechter.json
run src/pool-verify.ts pool-verify.test.ts eigene-muenze-verzeichnis.json
run src/uniswap-v4.ts pool-verify.test.ts eigene-muenze.json
run src/pool-directory.ts pool-directory.test.ts eigene-zahlen.json
run scripts/gelernte-token.ts gelernte-token.test.ts gelernte.json
run src/gauge-pools.ts pool-books.test.ts leer-apr.json
run src/pool-check.ts pool-check.test.ts leer-pruefung.json
run src/pool-factories.ts pool-factories.test.ts leer-ticks.json
run src/pool-numbers.ts pool-lookup.test.ts leer.json
run src/rebalancer.ts position-record.test.ts letzter-compound-karte.json
run src/state.ts position-record.test.ts letzter-compound.json
run scripts/pool-logs.ts pool-logs.test.ts logknoten.json
run scripts/pool-scan/auswahl.ts pool-auswahl.test.ts markt.json
run scripts/neue-token.ts neue-token.test.ts neue-token.json
run src/app/live-trading.ts pool-check.test.ts ohne-preis-live.json
run src/market-price.ts prices.test.ts ohne-preis-markt.json
run src/screener.ts screener.test.ts ohne-preis-regel.json
run src/pool-sources.ts pool-sources.test.ts ohne-preis-katalog.json
run scripts/solana-verzeichnis.ts solana-verzeichnis.test.ts ohne-preis-solana.json
run src/app/pool-lookup.ts pool-factories.test.ts ohne-preis-suche.json
run src/pool-numbers.ts pool-lookup.test.ts ohne-preis-zahlen.json
run src/app/trader.ts trader-market.test.ts schluessel.json
run src/app/sites.ts sites.test.ts seiten-namen.json
run src/app/solana-positions.ts solana-place.test.ts sol-adresse.json
run src/pools.ts pools.test.ts,pool-lookup.test.ts,bot-runner.test.ts sol-derselbe.json
run src/app/web-platform.ts web-vault.test.ts sol-dienste.json
run src/app/pool-finder.ts pool-lookup.test.ts sol-finder.json
run src/app/pool-finder.ts pool-directory.test.ts sol-gestern.json
run src/solana/programs.ts solana-place.test.ts sol-konten.json
run src/pools.ts pool-lookup.test.ts,pool-directory.test.ts,bot-runner.test.ts sol-liste.json
run src/app/solana-positions.ts solana-place.test.ts,solana-depth.test.ts,pool-lookup.test.ts,solana-bot.test.ts sol-pools.json
run src/app/pool-lookup.ts pool-lookup.test.ts sol-suche.json
run src/app/pool-listing.ts pool-directory.test.ts sol-verschwunden.json
run scripts/solana-verzeichnis.ts solana-verzeichnis.test.ts sol2.json
run scripts/pool-scan/lesen.ts pool-auswahl.test.ts sollwert-lesen.json
run scripts/pool-scan/auswahl.ts pool-auswahl.test.ts sollwert.json
run src/app/solana-wallet.ts solana-tokens.test.ts unchecked.json
run src/app/solana-positions.ts solana-depth.test.ts unrated.json
run scripts/pool-scan/auswahl.ts pool-auswahl.test.ts vergessen.json
run src/app/pool-listing.ts pool-directory.test.ts zaehlung-app.json
run src/pool-directory.ts pool-directory.test.ts zaehlung-datei.json
run scripts/pool-scan/auswahl.ts pool-auswahl.test.ts zaehlung-lauf.json
run src/app/refusal-text.ts pool-directory.test.ts zaehlung-worte.json
run src/pool-birth.ts pool-keys.test.ts gruendung.json
run src/app/v4-keys.ts v4-keys.test.ts v4-suche.json
run src/market-price.ts prices.test.ts gecko-markt.json
run src/app/pool-lookup.ts pool-lookup.test.ts gecko-suche.json
run src/app/trader.ts trader-market.test.ts schluessel-warten.json
run src/uniswap-v4.ts trader-market.test.ts,v4-keys.test.ts schluessel-teile.json
run src/app/trader.ts swap-choice.test.ts falle.json
run src/app/swap-ways-ui.ts swap-list.test.ts falle-liste.json
run src/market-price.ts prices.test.ts stumm-markt.json
run src/app/platform.ts http.test.ts knoten-allein.json
run src/market-price.ts prices.test.ts v4-ungelistet.json
run src/app/pool-lookup.ts pool-lookup.test.ts v4-ungelistet-suche.json
run src/app/pool-finder.ts pool-directory.test.ts hoerensagen.json
run src/pool-sources.ts pool-directory.test.ts,pool-sources.test.ts hoerensagen-quellen.json
run scripts/pool-scan/auswahl.ts pool-auswahl.test.ts behauptet.json
run scripts/pool-scan/auswahl.ts pool-auswahl.test.ts gecko-seiten.json
run src/math.ts pool-auswahl.test.ts leergekauft.json
run scripts/pool-scan/auswahl.ts pool-auswahl.test.ts leergekauft-lauf.json
run src/pool-health.ts pool-health.test.ts preis-worte.json
run src/app/trader.ts trader-market.test.ts preis-plan.json
run src/app/bot-runner.ts bot-runner.test.ts preis-bot.json
run src/app/solana-positions.ts solana-depth.test.ts preis-solana.json
run src/app/solana-positions.ts solana-loss.test.ts,solana-positions.test.ts,solana-price-doubt.test.ts tausch-solana.json
run src/app/bot-runner.ts bot-runner.test.ts,solana-orders.test.ts tausch-bots.json
run src/app/zap.ts zap.test.ts,swap-ways.test.ts tausch-zap.json
run src/app/trader.ts swap-ways.test.ts tausch-probe.json
run src/app/trader.ts swap-choice.test.ts tausch-zweischritt.json
run src/app/stock-market.ts stock-market.test.ts fonds-reihe.json
run src/app/platform.ts node-trouble.test.ts antwort-evm.json
run src/solana/rpc.ts solana-send.test.ts antwort-solana.json
run src/rebalancer.ts reward-offer.test.ts reward-angebot.json
run src/prices.ts prices.test.ts staub-markt.json
run src/app/platform.ts node-trouble.test.ts,multicall.test.ts,lost-nodes.test.ts stoerung-platform.json
run src/app/relay.ts bridge-off.test.ts stoerung-relay.json
run src/app/solana-swap.ts bridge-off.test.ts stoerung-solana.json
run src/app/bridge-ui.ts bridge-off.test.ts stoerung-bridgeui.json
run src/app/bot-runner.ts bot-runner.test.ts stoerung-runner.json
run src/rebalancer.ts lost-nodes.test.ts stoerung-rebalancer.json
run src/app/engine.ts lost-nodes.test.ts stoerung-engine.json
run src/hypercore.ts hypercore.test.ts order-hypercore.json
run src/app/bot-runner.ts bot-runner.test.ts order-bots.json
echo "Ende"
