// Why the bot cannot manage a pool (src/pool-verify.ts), and why the directory leaves one out it could (scripts/pool-
// scan/auswahl.ts), in the user's words.
import type { Omission } from '../pool-directory.ts';
import type { Refusal } from '../pool-verify.ts';

/** In a sentence, and in a few words. */
export const REFUSAL_TEXT: Record<Refusal, [string, string]> = {
  stumm: ['Die Chain antwortet gerade nicht', 'Chain antwortet nicht'],
  'anderer DEX': ['Er gehört zu einem DEX, den die App nicht verwaltet', 'DEX nicht in der App'],
  'andere Bauart': ['Diese Art von Pool kennt die App nicht', 'andere Bauart'],
  V2: ['Es ist ein V2-Pool: Dort gibt es keine Range, die der Bot nachführen könnte', 'V2: keine Range'],
  'V4 nicht auf der Chain': ['Uniswap V4 verwaltet die App auf dieser Chain nicht', 'V4 hier nicht dabei'],
  'Schlüssel unbekannt': ['Seine Daten (Gebühr und Hook) sind nirgends hinterlegt', 'Gebühr und Hook unbekannt'],
  'Hook redet mit': ['Sein Hook (ein fremdes Zusatzprogramm) redet bei Ein- und Auszahlungen mit: Er könnte dein Geld festhalten', 'Hook könnte dein Geld festhalten'],
  'Hook nicht messbar': ['Was sein Hook bei einem Tausch nimmt, lässt sich nicht messen', 'Kosten des Hooks nicht messbar'],
  'Hook zu teuer': ['Sein Hook nimmt mehr als 3 % eines Tauschs oder lässt den Positionen nichts', 'Hook nimmt über 3 % oder alles'],
  'Gebühr zu hoch': ['Seine Gebühr liegt über 3 %. Solche Pools lässt die App aus, manche nehmen die Hälfte eines Tauschs', 'Gebühr über 3 %'],
  'Token mit Abzug': ['Einer seiner Token behält bei jeder Überweisung einen Teil ein oder lässt ein fremdes Programm mitreden', 'Token behält bei Überweisungen etwas ein'],
  'keine Range': ['Jede Position gilt dort für alle Preise: Es gibt keine Range, die der Bot nachführen könnte', 'Positionen nur ohne Range'],
};

export const OMISSION_TEXT: Record<Omission, [string, string]> = {
  'unbekannter Token': ['Einen seiner Token kennt niemand: weder die Listen der App noch CoinGecko noch ein Herausgeber, und gehandelt wird er kaum. Solche Token macht jeder in einer Minute', 'unbekannter Token'],
  Nachahmer: ['Einer seiner Token heißt nur so wie ein bekannter Coin, Fonds oder eine Aktie, kommt aber von jemand anderem', 'Nachahmer'],
  'Kurs nur aus diesem Pool': ['Was einer seiner Token kostet, sagt nur dieser Pool selbst. Kein anderer Handel bestätigt es, also ist auch sein TVL nicht nachprüfbar', 'Kurs nicht nachprüfbar'],
  'Kurs neben dem Markt': ['Sein Kurs liegt weit neben dem Markt, und niemand handelt dort. Wer einzahlt, verliert den Unterschied an den Ersten, der es bemerkt', 'Kurs weit neben dem Markt'],
  'Geld nur in unbekannten Token': ['Sein angebliches Geld steckt in einem Token, den niemand kennt oder der sich nur Dollar nennt. Von dem anderen liegt fast nichts darin', 'fast nichts Bekanntes darin'],
  'ohne Namen': ['Einer seiner Token nennt keinen lesbaren Namen, oder er wirbt darin', 'Token ohne lesbaren Namen'],
};

/** In a sentence, and in a few words; a reason of a later program says itself. */
export const reasonText = (reason: string): [string, string] => (REFUSAL_TEXT as Record<string, [string, string]>)[reason] ?? (OMISSION_TEXT as Record<string, [string, string]>)[reason] ?? [reason, reason];
