// Why the bot cannot manage a pool (src/pool-verify.ts), in the user's words.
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
  'Gebühr zu hoch': ['Seine Gebühr liegt über 3 %', 'Gebühr über 3 %'],
};
