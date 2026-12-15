// The vaults the wallet deposited into from the app ("Meine Vaults"): kept on the phone, their value is read on chain
// (shares of the wallet, converted to the vault's token) and counts in the wallet's total.
import { getAddress } from 'ethers';
import type { KeyValueStorage } from './platform.ts';

export interface SavedVault {
  chainId: string;
  /** The vault contract (its shares are an ERC-20 token). */
  address: string;
  name: string;
  /** Name of the protocol, e.g. "Morpho". */
  protocol: string;
  /** DefiLlama's slug of the protocol and id of the vault (its page and APY in the finder). */
  project?: string;
  poolId?: string;
  /** The token one deposits and gets back. */
  asset: string;
  assetSymbol: string;
  assetDecimals: number;
  shareDecimals: number;
  /** APY when it was saved (the finder's newer one is shown where there is one). */
  apy?: number;
}

const KEY = 'myVaults';
const MAX_VAULTS = 50;

export class VaultBook {
  constructor(private readonly storage: KeyValueStorage) {}

  list(): SavedVault[] {
    try {
      const data = JSON.parse(this.storage.get(KEY) ?? '[]') as unknown;
      return Array.isArray(data) ? data.filter(isSavedVault) : [];
    } catch {
      return [];
    }
  }

  /** Adds the vault or updates it (one entry per chain and address). */
  add(vault: SavedVault): void {
    const entry = { ...vault, address: getAddress(vault.address), asset: getAddress(vault.asset) };
    const rest = this.list().filter((saved) => !same(saved, entry));
    this.save([entry, ...rest].slice(0, MAX_VAULTS));
  }

  remove(chainId: string, address: string): void {
    this.save(this.list().filter((saved) => !same(saved, { chainId, address })));
  }

  /** Everything (when the wallet is removed from the app). */
  clear(): void {
    this.storage.remove(KEY);
  }

  private save(list: SavedVault[]): void {
    this.storage.set(KEY, JSON.stringify(list));
  }
}

function same(a: Pick<SavedVault, 'chainId' | 'address'>, b: Pick<SavedVault, 'chainId' | 'address'>): boolean {
  return a.chainId === b.chainId && a.address.toLowerCase() === b.address.toLowerCase();
}

function isSavedVault(value: unknown): value is SavedVault {
  const v = value as Partial<SavedVault> | null;
  const address = /^0x[0-9a-fA-F]{40}$/;
  return (
    typeof v?.chainId === 'string' &&
    typeof v.address === 'string' &&
    address.test(v.address) &&
    typeof v.asset === 'string' &&
    address.test(v.asset) &&
    typeof v.name === 'string' &&
    typeof v.protocol === 'string' &&
    typeof v.assetSymbol === 'string' &&
    typeof v.assetDecimals === 'number' &&
    typeof v.shareDecimals === 'number'
  );
}
