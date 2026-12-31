export interface JupiterAsset {
  mint: string;
  symbol: string;
  name: string;
  fullName: string;
  issuer: string;
  kind: 'stock' | 'preipo' | 'fund' | 'metal' | 'commodity';
  icon: string;
  liquidityUsd: number;
  marketCapUsd?: number;
}
export function assetName(name: string): string;
export function jupiterAssets(cached: (name: string, url: string, pauseMs: number) => Promise<unknown>, minUsd: number, kept?: ReadonlySet<string>): Promise<JupiterAsset[]>;
