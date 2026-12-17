import { describe, expect, it } from 'vitest';
import { formatPhone, toE164 } from './phone.ts';

describe('toE164', () => {
  it.each([
    ['0532 123 45 67', '+905321234567'],
    ['05321234567', '+905321234567'],
    ['532-123-4567', '+905321234567'],
    ['(0532) 123 45 67', '+905321234567'],
    ['+90 532 123 45 67', '+905321234567'],
    ['0090 532 123 45 67', '+905321234567'],
    ['0212 555 12 34', '+902125551234'],
    ['0850 123 45 67', '+908501234567'],
    ['+49 30 1234567', '+49301234567'],
  ])('reads %s as %s', (input, expected) => {
    expect(toE164(input)).toBe(expected);
  });

  it.each([
    [''],
    ['   '],
    ['0532 123 45'],
    ['0532 123 45 678'],
    ['0132 123 45 67'],
    ['+90 132 123 45 67'],
    ['0532 123 45 6x'],
    ['532+1234567'],
    ['+0 123'],
  ])('rejects %j', (input) => {
    expect(toE164(input)).toBeNull();
  });
});

describe('formatPhone', () => {
  it('shows Turkish numbers in the national form', () => {
    expect(formatPhone('+905321234567')).toBe('0532 123 45 67');
  });

  it('keeps foreign numbers as they are', () => {
    expect(formatPhone('+49301234567')).toBe('+49301234567');
  });
});
