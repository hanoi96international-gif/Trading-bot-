export const FUND: RegExp;
export const PHYSICAL: RegExp;
export function isCompany(name: string): boolean;
export function isFund(name: string): boolean;
export function issuerOfCoin(coin: { name: string | null; symbol: string | null }): string | undefined;
export function leverageOf(name: string, ticker?: string): number | undefined;
export function shortName(name: string): string;
