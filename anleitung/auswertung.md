# Verlauf, Steuer, Tagesbericht, Benachrichtigungen

[Zurück zur Übersicht](../README.md)

## Tabelle aller Transaktionen (ab 1.64.0)

Seite „Verlauf“ → „Alle Transaktionen als Tabelle“: Die App schreibt zu jeder Transaktion, die sie sendet, Datum,
Chain, Vorgang, Token, Menge, Dollar-Kurs, Wert und Netzwerkgebühr auf, gelesen von der Chain, auch auf Solana und für
Webseiten im Browser der App. „Als Tabelle speichern“ macht daraus eine CSV-Datei für Excel, LibreOffice oder ein
Steuerprogramm, je Jahr oder alles. Trades auf Hyperliquid stehen nicht darin, und Transaktionen von vor 1.64.0 auch
nicht. Die Tabelle ist keine Steuerberatung. Ab 1.69.0 steht in der letzten Spalte der Euro-Kurs des Tages.

## Steuer-Übersicht (ab 1.69.0)

Seite „Verlauf“ → „Steuer-Übersicht“: rechnet aus denselben Transaktionen das Jahr in Euro zusammen.

- **Gewinne**, getrennt nach „bis 1 Jahr gehalten“ und „über 1 Jahr gehalten“ (in Deutschland steuerfrei), dazu der Teil aus Positionen;
  **Erträge** (Gebühren, Rewards, Zinsen) mit dem Wert am Tag, an dem sie kamen; **Netzwerkgebühren**. Darunter, ob die Freigrenzen
  (1.000 € für Verkäufe, 256 € für Erträge) erreicht sind.
- **So wird gerechnet:** Zuerst gekauft gilt als zuerst verkauft (FIFO), über alle Chains; ETH und WETH sind derselbe Token. Jeder Tausch ist ein
  Verkauf, auch der beim Rebalance. Positionen vorsichtig: Einzahlen verkauft beide Token, Entnehmen kauft sie neu; Gewinn ist, was über das
  Eingezahlte hinaus zurückkommt, ein Verlust zählt erst beim Auflösen.
- **Was die App nicht wissen kann, rät sie nicht:** Token, deren Kauf sie nicht kennt (vorher gekauft oder von außen eingezahlt), stehen getrennt
  mit „Kaufkurs eintragen“, unklare Vorgänge unter „bitte selbst prüfen“. Für Vorgänge von vor 1.69.0 gilt ein Euro-Kurs, den du je Jahr
  einstellen kannst; neuere haben den des Tages (aus den Pools des EURC auf Base).
- **Hinweis vor einem Verkauf (ab 2.3.0):** Beim Tauschen und bei „Sparplan verkaufen“ steht da, wenn sich Warten lohnt: „Noch 12 Tage warten, dann ist der Verkauf steuerfrei“
  (bis 60 Tage vorher), „Der Verlust zählt nur noch 12 Tage für die Steuer“ oder „Steuerfrei: länger als ein Jahr gehalten“. Er rechnet mit den Käufen, die die App kennt, und nur für das Bot-Konto.
- **Jahresende (ab 2.3.0):** Im Dezember steht in der Steuer-Übersicht, was im Minus ist und bei einem Verkauf bis zum 31.12. noch zählt, und ob dir das dieses Jahr etwas bringt. Die App verkauft dafür nie etwas von selbst.
- **Fonds und Aktien:** Token darauf rechnet die Übersicht wie Coins. Wahrscheinlich gelten sie als Wertpapiere, dann macht auch ein Jahr einen Gewinn nicht steuerfrei; bei ihnen erscheint der Hinweis deshalb nicht.
- **Ab 2027:** Ein Entwurf des Finanzministeriums (September 2026) will die Jahresfrist für Käufe ab dem 01.01.2027 abschaffen; was du vorher gekauft hast, bliebe wie bisher. Beschlossen war das Mitte Dezember 2026 nicht.
- **Dollar-Coins (ab 2.3.3):** Hast du einen Dollar-Coin von außen eingezahlt, braucht die App keinen Kaufkurs dafür: Er hat einen Dollar gekostet. Das gilt jetzt nur noch, wenn er beim Verkauf auch wirklich einen Dollar wert war (höchstens 5 % daneben).
  Vorher genügte der Name: „FRAX“ auf Ethereum, seit einer Umbenennung 0,24 $ wert, fehlte deshalb in der Übersicht. Solche Verkäufe stehen nach dem Update unter „Kaufkurs eintragen“.
- „Steuer-Tabelle speichern“ schreibt jeden Verkauf mit Kaufdatum, Kosten und Gewinn in eine CSV-Datei.

Das ist eine Rechenhilfe, keine Steuerberatung. Wie Positionen in Pools besteuert werden, ist nicht abschließend geklärt.

## Tagesbericht und Wächter (ab 1.64.0)

Optionen → „Tagesbericht und Wächter“:

- **Tagesbericht:** einmal am Tag eine Meldung (auch über Telegram), ohne Wahl um 20 Uhr: Ergebnis der letzten 24 Stunden,
  verdiente Gebühren und Rewards, wie viele Positionen in der Range sind, was der Bot getan hat und was auf dich
  wartet. Nur bei eingeschaltetem Bot. Abschaltbar.
- **Wächter (nur Android):** Ist das Handy aus, ohne Netz oder die App von Android beendet, kann sie dich nicht selbst
  warnen. Ein Dienst wie healthchecks.io kann es: Dort kostenlos einen „Check“ anlegen (Period 30 Minuten, Grace 30
  Minuten) und seine Adresse eintragen. Solange der Bot läuft, ruft die App sie regelmäßig auf; bleibt der Anruf aus,
  schreibt dir der Dienst. Er erfährt nichts über Wallet oder Positionen, nur dass angerufen wurde. „Speichern und
  Wächter testen“ prüft es sofort.

## Benachrichtigungen

Die App meldet sich auf dem Handy, auch wenn sie geschlossen ist:

| Titel | Wann |
|---|---|
| ⚠️ Außerhalb der Range · WETH/USDC #12 · Base | Der Preis hat die Range verlassen. |
| 🔄 Rebalance startet · … | Der Bot fängt an, die Position neu aufzustellen. |
| ✅ Rebalanced · WETH/USDC #13 (vorher #12) · Base | Fertig, mit der neuen Range und dem Rest im Wallet. |
| 🔁 Compound startet / ✅ Compound fertig · … | Erträge werden wieder eingezahlt. |
| ❌ Angehalten · … / ⚠️ Achtung · … | Etwas klappt nicht, z. B. kein Gas mehr. |

Dafür braucht die App die Erlaubnis für Benachrichtigungen. Sie fragt danach, sobald du den Bot einschaltest
oder eine Position auf „Automatisch“ stellst. Fehlt die Erlaubnis, steht auf der Übersicht ein Hinweis mit
dem Knopf „Benachrichtigungen erlauben“. Ob alles klappt, zeigt Einstellungen → „Test-Benachrichtigung
senden“. Telegram brauchst du dafür nicht; wer es einrichtet, bekommt dieselben Meldungen zusätzlich dort.
