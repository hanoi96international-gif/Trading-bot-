export const RPCS: Readonly<Record<string, string>>;
export function ethCall(chainId: string, to: string, data: string): Promise<string>;
