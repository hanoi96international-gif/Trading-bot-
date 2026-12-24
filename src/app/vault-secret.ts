// The app's vault holds one secret, a text of lines. The first is the EVM key of the bot's account (as since the first
// version). Since 1.21.0 a line "solana:" may follow with the Solana key in Phantom's format (base58 of 64 bytes),
// since 2.0.0 a line "weitere:" with further accounts and, for a wallet made in the app, its seed phrase (JSON). A
// vault written by an older version reads the same.

const SOLANA_MARK = '\nsolana:';
const MORE_MARK = '\nweitere:';

/** A further account of the wallet: for sending, receiving and pages only. No bot ever touches it. */
export interface StoredAccount {
  evm: string;
  solana?: string;
  /** Number in the wallet's seed phrase (0 is the bot's account); undefined: its key was entered. */
  index?: number;
}

export interface VaultKeys {
  evm: string;
  solana?: string;
  /** Seed phrase of a wallet that was made in the app (never of one that was imported, unless the user wanted that). */
  phrase?: string;
  /** Number of the bot's account in the phrase. */
  phraseIndex?: number;
  accounts?: StoredAccount[];
}

export function unpackKeys(secret: string): VaultKeys {
  const cut = secret.indexOf(MORE_MARK);
  const more = cut < 0 ? {} : parseMore(secret.slice(cut + MORE_MARK.length));
  const keys = cut < 0 ? secret : secret.slice(0, cut);
  const at = keys.indexOf(SOLANA_MARK);
  if (at < 0) return { evm: keys.trim(), ...more };
  const solana = keys.slice(at + SOLANA_MARK.length).trim();
  return { evm: keys.slice(0, at).trim(), solana: solana || undefined, ...more };
}

export function packKeys(keys: VaultKeys): string {
  const evm = keys.evm.trim();
  if (!evm) throw new Error('Ohne EVM-Schlüssel gibt es keinen Tresor.');
  if (/\s/.test(evm) || evm.includes(SOLANA_MARK.trim())) throw new Error('Der EVM-Schlüssel hat ein unerwartetes Format.');
  const solana = keys.solana?.trim();
  if (solana && /\s/.test(solana)) throw new Error('Der Solana-Schlüssel hat ein unerwartetes Format.');
  const accounts = (keys.accounts ?? []).map((account) => {
    if (!/^0x[0-9a-f]{64}$/i.test(account.evm)) throw new Error('Ein Konto hat ein unerwartetes Format.');
    return { evm: account.evm, ...(account.solana ? { solana: account.solana } : {}), ...(account.index !== undefined ? { index: account.index } : {}) };
  });
  const more =
    keys.phrase || accounts.length
      ? `${MORE_MARK}${JSON.stringify({ ...(keys.phrase ? { phrase: keys.phrase, phraseIndex: keys.phraseIndex ?? 0 } : {}), ...(accounts.length ? { accounts } : {}) })}`
      : '';
  return `${evm}${solana ? `${SOLANA_MARK}${solana}` : ''}${more}`;
}

/** A damaged line must not cost the bot its key: what cannot be read is reported by its absence, the rest stays. */
function parseMore(text: string): Pick<VaultKeys, 'phrase' | 'phraseIndex' | 'accounts'> {
  let more: { phrase?: unknown; phraseIndex?: unknown; accounts?: unknown };
  try {
    more = JSON.parse(text) as typeof more;
  } catch {
    return {};
  }
  const accounts = (Array.isArray(more.accounts) ? more.accounts : []).filter(
    (account): account is StoredAccount => typeof account?.evm === 'string' && /^0x[0-9a-f]{64}$/i.test(account.evm),
  );
  const phrase = typeof more.phrase === 'string' && more.phrase ? more.phrase : undefined;
  return {
    ...(phrase ? { phrase, phraseIndex: Number.isInteger(more.phraseIndex) ? (more.phraseIndex as number) : 0 } : {}),
    ...(accounts.length ? { accounts } : {}),
  };
}
