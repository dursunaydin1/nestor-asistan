// Minimal typed translator. The product is Turkish-only (PRD §12), so a library like i18next
// would only add bundle weight. Keys are checked at compile time against tr.json.
import tr from './tr.json';

type Messages = typeof tr;

type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type MessageKey = Leaves<Messages>;

// Falls back to the key itself so a missing message is visible rather than blank
export function t(key: MessageKey): string {
  let node: unknown = tr;
  for (const part of key.split('.')) {
    node = (node as Record<string, unknown> | undefined)?.[part];
  }
  return typeof node === 'string' ? node : key;
}

// "{n} kayıt bekliyor" with { n: 3 }
export function tf(key: MessageKey, values: Record<string, string | number>): string {
  return t(key).replace(/\{(\w+)\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match,
  );
}

// Label of a storage value in a tr.json group ("clientStatuses", "options.heating"…); a missing
// label shows its key, and i18n tests check every enum value has one
export function label(group: string, value: string): string {
  return t(`${group}.${value}` as MessageKey);
}

const money = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
export function formatMoney(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${money.format(value)} TL`;
}

const date = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
const dateTime = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
export function formatDate(value: string | null | undefined): string {
  return value ? date.format(new Date(value.length === 10 ? `${value}T12:00:00` : value)) : '—';
}
export function formatDateTime(value: string | null | undefined): string {
  return value ? dateTime.format(new Date(value)) : '—';
}
