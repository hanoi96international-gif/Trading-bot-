# Echte iOS-App (Auftrag vom 25.12.2026)

Der Nutzer: „Webapp reicht nicht mehr / Es ist eine vollständige App / So muss es auch für iOS sein / Für iOS ist es ohne Hintergrund aktualisieren komplett nutzlos“.
Noch nichts gebaut. Erst seine Entscheidungen (unten), dann bauen.

## Was iOS im Hintergrund erlaubt (nachgelesen am 25.12.2026)

- **Regelmäßig von selbst arbeiten geht auf dem iPhone nicht.** Auf Android läuft der Bot als Dienst alle 60 s. iOS hat nichts Vergleichbares: Die App bittet um einen Termin (`BGAppRefreshTask`), das System entscheidet,
  ob und wann. Apples Ingenieur dazu: „Pretty much any behaviour is expected“; Entwickler berichten von sechs und mehr Stunden Pause über Nacht (developer.apple.com/forums/thread/862563).
- **Stille Mitteilungen** können die App wecken: höchstens zwei bis drei je Stunde, 30 Sekunden Zeit, Zustellung nicht garantiert, nach dem Wegwischen der App keine mehr (Apple, „Pushing background updates to your
  app“). Sie brauchen einen eigenen Server, der sie schickt.
- **Apples Rat für genau diesen Fall:** die Arbeit auf einem Server machen und das iPhone mit einer sichtbaren Mitteilung benachrichtigen; auf dem Gerät allein stoße man auf „unsurmountable roadblocks“ (dieselbe Seite).
- Tricks (Musik ohne Ton, Standort) verbietet Apple im App Store, sie kosten Akku und brechen mit jedem iOS-Update. Nicht bauen.

## Was daraus folgt

Eine echte iOS-App ist machbar und nützlich: Face ID, Schlüsselbund, eigener Wallet-Browser, Kamera, Mitteilungen, Widgets. **Rebalance rund um die Uhr** braucht aber etwas, das immer läuft: den Rechner-Bot dieses Repos
auf einem kleinen Server oder Rechner. Dessen Kern ist derselbe (`src/rebalancer.ts`, `src/app/engine.ts`). Das iPhone zeigt dann an, steuert und bekommt die Mitteilungen. Das ist der Punkt „Betrieb ohne Handy“ von
der Vielleicht-Liste.

**Offen und ehrlich zu nennen:** Der Server braucht einen Schlüssel, der handeln darf. Also ein eigenes Bot-Konto mit begrenztem Geld, nie die Hauptwallet, verschlüsselt abgelegt.

## Bauen und installieren

- Swift und Xcode laufen nur auf macOS, nicht in der Cloud-Sandbox. GitHub Actions stellt öffentlichen Repos Standard-Macs kostenlos (docs.github.com, „GitHub-hosted runners“): bauen und im iPhone-Simulator testen geht so.
- Installieren mit kostenlosem Apple-Konto: Die App läuft nach **7 Tagen** ab und muss neu aufgespielt werden, höchstens 3 Apps (developer.apple.com/support/compare-memberships).
- Dauerhaft nur mit dem Apple Developer Program (99 $ im Jahr; Preis aus zweiter Quelle, vor dem Kauf bei Apple nachsehen), auch für Mitteilungen und TestFlight. Wallets im App Store verlangt Apple von Firmenkonten
  (App-Review-Regeln, Abschnitt zu Kryptowährungen: vor einem Antrag nachlesen).

## Entscheidungen des Nutzers

1. Wo soll der Bot rund um die Uhr laufen: gemieteter kleiner Server, eigener Rechner zu Hause, oder das Android-Handy als Zentrale und das iPhone zeigt nur an?
2. Apple Developer Program: ja oder nein?
