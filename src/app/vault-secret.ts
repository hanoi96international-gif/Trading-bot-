// The app's vault holds one secret. Since 1.21.0 it can hold two keys: the EVM key (as before) and, after a line
// "solana:", the Solana key in Phantom's format (base58 of 64 bytes). A vault written by an older version is just the
// EVM key and reads the same.

const SOLANA_MARK = '\nsolana:';

export interface VaultKeys {
  evm: string;
  solana?: string;
}

export function unpackKeys(secret: string): VaultKeys {
  const at = secret.indexOf(SOLANA_MARK);
  if (at < 0) return { evm: secret.trim() };
  const solana = secret.slice(at + SOLANA_MARK.length).trim();
  return { evm: secret.slice(0, at).trim(), solana: solana || undefined };
}

export function packKeys(keys: VaultKeys): string {
  const evm = keys.evm.trim();
  if (!evm) throw new Error('Ohne EVM-Schlüssel gibt es keinen Tresor.');
  if (/\s/.test(evm) || evm.includes(SOLANA_MARK.trim())) throw new Error('Der EVM-Schlüssel hat ein unerwartetes Format.');
  const solana = keys.solana?.trim();
  if (!solana) return evm;
  if (/\s/.test(solana)) throw new Error('Der Solana-Schlüssel hat ein unerwartetes Format.');
  return `${evm}${SOLANA_MARK}${solana}`;
}
