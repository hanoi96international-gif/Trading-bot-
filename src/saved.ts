// What the app saved is read back with a doubt: an entry without the fields every reader relies on is left out, instead
// of stopping the page (or the start of the app) that comes across it.

type Kind = 'string' | 'number' | 'list' | 'object';

const isKind = (value: unknown, kind: Kind): boolean =>
  kind === 'list' ? Array.isArray(value) : kind === 'number' ? Number.isFinite(value) : kind === 'object' ? isPlain(value) : typeof value === kind;

/** An object with fields (no list, not null). */
export function isPlain(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The whole entries of a saved list; anything else than a list has none. */
export function savedEntries<T extends object>(value: unknown, fields: { [K in keyof T]?: Kind }): T[] {
  if (!Array.isArray(value)) return [];
  const wanted = Object.entries(fields) as [string, Kind][];
  return value.filter((entry): entry is T => isPlain(entry) && wanted.every(([key, kind]) => isKind(entry[key], kind)));
}

/** The whole [key, entry] pairs of a saved map. */
export function savedPairs<T extends object>(value: unknown, fields: { [K in keyof T]?: Kind }): [string, T][] {
  if (!Array.isArray(value)) return [];
  return value.filter((pair): pair is [string, T] => Array.isArray(pair) && typeof pair[0] === 'string' && savedEntries<T>([pair[1]], fields).length === 1);
}
