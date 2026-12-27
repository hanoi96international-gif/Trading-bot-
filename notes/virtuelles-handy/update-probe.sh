S=/tmp/claude-0/s/632076924996/scratchpad; cd $S/handy; export PKG=de.aerobot.rebalancer WEILE=5; A="sdk/platform-tools/adb -s emulator-5584"
stand() { timeout 1500 node wallet.mjs $1 2>&1 | cut -c1-1500; }
daten() { $A shell am force-stop $PKG; sleep 3; rm -rf $S/daten-$1; mkdir -p $S/daten-$1; timeout 200 $A pull /data/data/$PKG/no_backup $S/daten-$1 | tail -1; }
date +%T; echo "== vorher (2.2.0)"; stand stand; daten vorher
date +%T; echo "== Update"; timeout 600 $A install -r -t apk/neu230.apk 2>&1 | tail -1; $A shell "dumpsys package $PKG | grep versionName"
$A shell logcat -c
date +%T; echo "== nachher (2.3.0)"; stand stand; stand fehler
date +%T; echo "== Bots pruefen"; stand pruefen
date +%T; echo "== alle Seiten"; timeout 1800 node seiten.mjs 2>&1 | cut -c1-300; stand fehler
daten nachher; date +%T; echo FERTIG
