// Token safety from GoPlus (no key needed): fakes of known coins, honeypots (a token that cannot be sold), taxes on
// buying and selling and other traps of new tokens. The app asks for the tokens it does not know before a position is
// opened in their pool or one is bought: it warns, and it refuses a fake and a token that cannot be sold.
import type { Requester } from './aggregator.ts';

const API = 'https://api.gopluslabs.io/api/v1/token_security';
const TIMEOUT_MS = 15_000;
/** A sell tax from this share keeps most of the money in the token: refused like a honeypot. */
const BLOCKING_TAX = 0.5;

export interface TokenSafety {
  /** Why no money goes into it (a fake, a honeypot, a token that cannot be sold); undefined: allowed. */
  block?: string;
  warnings: string[];
}

/** GoPlus's verdict on one token (undefined: GoPlus does not know it or does not answer). */
export async function tokenSafety(request: Requester, chainId: string, address: string, symbol: string): Promise<TokenSafety | undefined> {
  const key = address.toLowerCase();
  let json: { code?: number; result?: Record<string, Record<string, unknown>> };
  try {
    const response = await request({ method: 'GET', url: `${API}/${chainId}?contract_addresses=${key}`, headers: { accept: 'application/json' } }, TIMEOUT_MS);
    if (response.status !== 200) return undefined;
    json = JSON.parse(response.body);
  } catch {
    return undefined;
  }
  const info = json?.result?.[key];
  if (json?.code !== 1 || !info) return undefined;
  return judge(info, symbol);
}

/** The verdict from GoPlus's fields ("1" yes, "0" no, taxes as shares like "0.05"). */
export function judge(info: Record<string, unknown>, symbol: string): TokenSafety {
  const yes = (field: string) => info[field] === '1' || info[field] === 1;
  const share = (field: string) => {
    const value = Number(info[field]);
    return info[field] === undefined || info[field] === '' || !Number.isFinite(value) ? undefined : value;
  };
  const warnings: string[] = [];
  let block: string | undefined;
  const sellTax = share('sell_tax');
  const buyTax = share('buy_tax');
  // a copy of a known coin: GoPlus names the genuine one (30.12.2026: none of 85 genuine tokens of the list was called one)
  const fake = info.fake_token as { value?: unknown; true_token_address?: unknown } | null | undefined;
  if (fake && Number(fake.value) === 1) {
    const genuine = typeof fake.true_token_address === 'string' && /^0x[0-9a-fA-F]{40}$/.test(fake.true_token_address) ? ` Der echte Token: ${fake.true_token_address}.` : '';
    block = `${symbol} ist laut GoPlus eine Fälschung.${genuine}`;
  } else if (yes('is_honeypot')) block = `${symbol} ist laut GoPlus ein Honeypot: er lässt sich nicht verkaufen.`;
  else if (yes('cannot_sell_all')) block = `${symbol} lässt sich laut GoPlus nicht vollständig verkaufen.`;
  else if (sellTax !== undefined && sellTax >= BLOCKING_TAX) block = `${symbol} behält laut GoPlus beim Verkauf ${Math.round(sellTax * 100)} % ein.`;
  if (sellTax !== undefined && sellTax > 0 && sellTax < BLOCKING_TAX) warnings.push(`${symbol}: ${Math.round(sellTax * 1000) / 10} % Steuer beim Verkauf.`);
  if (buyTax !== undefined && buyTax > 0) warnings.push(`${symbol}: ${Math.round(buyTax * 1000) / 10} % Steuer beim Kauf.`);
  if (yes('cannot_buy')) warnings.push(`${symbol} lässt sich laut GoPlus nicht kaufen.`);
  if (yes('transfer_pausable')) warnings.push(`${symbol}: Der Besitzer kann Überweisungen anhalten.`);
  if (yes('is_blacklisted')) warnings.push(`${symbol}: Der Vertrag kann Adressen sperren.`);
  if (yes('owner_change_balance')) warnings.push(`${symbol}: Der Besitzer kann Guthaben ändern.`);
  if (yes('hidden_owner')) warnings.push(`${symbol}: versteckter Besitzer.`);
  if (yes('is_mintable')) warnings.push(`${symbol}: Es können neue Token geschaffen werden.`);
  if (info.is_open_source === '0') warnings.push(`${symbol}: Der Quelltext des Vertrags ist nicht veröffentlicht.`);
  return { block, warnings };
}
