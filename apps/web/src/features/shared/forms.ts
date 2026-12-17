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

// Form inputs are strings; numeric columns want numbers or null
export function num(value: string): number | null {
  const cleaned = value.replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
  if (cleaned === '') return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function numText(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value).replace('.', ',');
}
