// Turns a zod result into field → Turkish message, using the shared validation keys
import { issueKey } from '@app/shared';
import { t, type MessageKey } from '../../i18n/index.ts';

export type FieldErrors = Record<string, string>;

export function fieldErrors(error: { issues: Parameters<typeof issueKey>[0][] }): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of error.issues) {
    const path = issue.path.join('.') || '_form';
    errors[path] ??= t(`validation.${issueKey(issue)}` as MessageKey);
  }
  return errors;
}

// Turkish number entry: dots group thousands (1.250.000), a comma marks decimals (12,5).
// A dot anywhere else (12.5) is ambiguous, so it is refused instead of read as 125.
const plainNumber = /^-?\d+(,\d+)?$/;
const groupedNumber = /^-?\d{1,3}(\.\d{3})+(,\d+)?$/;

// Form inputs are strings; numeric columns want numbers or null (NaN: not a number)
export function num(value: string): number | null {
  const compact = value.replace(/\s/g, '');
  if (compact === '') return null;
  if (!plainNumber.test(compact) && !groupedNumber.test(compact)) return Number.NaN;
  const parsed = Number(compact.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

// The parsed values of the fields a form actually shows: an edit must not clear columns the
// form leaves out (coordinates, fixed commissions…), which the schema would default to null
export function onlyFields<T extends Record<string, unknown>>(
  parsed: T,
  shown: Record<string, unknown>,
): Partial<T> {
  return Object.fromEntries(Object.entries(parsed).filter(([key]) => key in shown)) as Partial<T>;
}

export function numText(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value).replace('.', ',');
}
