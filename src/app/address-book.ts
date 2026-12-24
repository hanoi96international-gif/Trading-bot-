// Who the wallet sends to: saved contacts and the last receivers, both only on this device. Also the look at an address
// before sending: known, new, or only looking like a known one (a common fraud: somebody sends dust from an address with
// the same first and last characters and hopes that it is copied from the list of transactions).
import { getAddress } from 'ethers';
import type { KeyValueStorage } from './platform.ts';

export type Family = 'evm' | 'solana';

export interface Contact {
  name: string;
  address: string;
  family: Family;
}

export interface Receiver {
  address: string;
  family: Family;
  at: number;
  count: number;
}

export interface AddressCheck {
  /** Name of the contact or of an own account. */
  name?: string;
  /** Sent to before from this app. */
  before?: Receiver;
  /** A known address that starts and ends the same but is another one. */
  lookalike?: { address: string; name?: string };
}

const CONTACTS_KEY = 'adressbuch';
const RECEIVERS_KEY = 'empfaenger';
const MAX_CONTACTS = 200;
const MAX_RECEIVERS = 30;
export const MAX_CONTACT_NAME = 40;
/** What people compare: the first and last characters. */
const SAME_START = 4;
const SAME_END = 4;

export class AddressBookError extends Error {}

export class AddressBook {
  private contactList: Contact[];
  private receiverList: Receiver[];

  constructor(private readonly storage: KeyValueStorage) {
    this.contactList = read<Contact>(storage.get(CONTACTS_KEY)).filter((entry) => typeof entry.name === 'string');
    this.receiverList = read<Receiver>(storage.get(RECEIVERS_KEY)).filter((entry) => entry.at > 0);
  }

  contacts(family?: Family): Contact[] {
    return this.contactList.filter((entry) => !family || entry.family === family).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }

  /** The last receivers, the newest first. */
  receivers(family?: Family): Receiver[] {
    return this.receiverList.filter((entry) => !family || entry.family === family).sort((a, b) => b.at - a.at);
  }

  /** Saves a contact; a contact with the same address gets the new name. */
  save(contact: Contact): void {
    const name = contact.name.replace(/\s+/g, ' ').trim().slice(0, MAX_CONTACT_NAME);
    if (!name) throw new AddressBookError('Gib dem Kontakt einen Namen.');
    const address = normal(contact.address, contact.family);
    const taken = this.contactList.find((entry) => entry.name.toLowerCase() === name.toLowerCase() && entry.address !== address && entry.family === contact.family);
    if (taken) throw new AddressBookError(`Den Namen „${taken.name}“ gibt es schon für eine andere Adresse.`);
    const rest = this.contactList.filter((entry) => entry.address !== address);
    if (rest.length >= MAX_CONTACTS) throw new AddressBookError(`Mehr als ${MAX_CONTACTS} Kontakte nimmt die App nicht auf.`);
    this.contactList = [...rest, { name, address, family: contact.family }];
    this.storage.set(CONTACTS_KEY, JSON.stringify(this.contactList));
  }

  remove(address: string): void {
    this.contactList = this.contactList.filter((entry) => entry.address !== address);
    this.storage.set(CONTACTS_KEY, JSON.stringify(this.contactList));
  }

  /** Something was sent there. */
  used(address: string, family: Family, now = Date.now()): void {
    const to = normal(address, family);
    const old = this.receiverList.find((entry) => entry.address === to);
    this.receiverList = [{ address: to, family, at: now, count: (old?.count ?? 0) + 1 }, ...this.receiverList.filter((entry) => entry !== old)].slice(0, MAX_RECEIVERS);
    this.storage.set(RECEIVERS_KEY, JSON.stringify(this.receiverList));
  }

  /** What the app knows about an address before money goes there; `own`: the wallet's own accounts. */
  check(address: string, family: Family, own: readonly { address: string; name: string }[] = []): AddressCheck {
    let to: string;
    try {
      to = normal(address, family);
    } catch {
      return {};
    }
    const named = [...own, ...this.contacts(family)];
    const name = named.find((entry) => entry.address === to)?.name;
    const before = this.receiverList.find((entry) => entry.address === to);
    if (name !== undefined || before) return { ...(name !== undefined ? { name } : {}), ...(before ? { before } : {}) };
    const all = [...named, ...this.receivers(family).map((entry) => ({ address: entry.address, name: undefined }))];
    const twin = all.find((entry) => looksLike(entry.address, to, family));
    return twin ? { lookalike: { address: twin.address, ...(twin.name ? { name: twin.name } : {}) } } : {};
  }

  /** For the backup of the app (no secrets in it). */
  export(): { contacts: Contact[] } {
    return { contacts: this.contactList };
  }
}

function looksLike(a: string, b: string, family: Family): boolean {
  if (a === b) return false;
  const [x, y] = family === 'evm' ? [a.slice(2).toLowerCase(), b.slice(2).toLowerCase()] : [a, b];
  return x.slice(0, SAME_START) === y.slice(0, SAME_START) && x.slice(-SAME_END) === y.slice(-SAME_END);
}

function normal(address: string, family: Family): string {
  if (family === 'solana') return address.trim();
  try {
    return getAddress(address.trim());
  } catch {
    throw new AddressBookError('Die Adresse stimmt nicht.');
  }
}

function read<T extends { address: string; family: Family }>(text: string | undefined | null): T[] {
  try {
    const list = JSON.parse(text ?? '[]') as unknown;
    return Array.isArray(list) ? (list as T[]).filter((entry) => typeof entry?.address === 'string' && (entry.family === 'evm' || entry.family === 'solana')) : [];
  } catch {
    return [];
  }
}
