import { describe, expect, it } from 'vitest';
import { num, onlyFields } from './forms.ts';

describe('num', () => {
  it('reads Turkish thousands and decimals', () => {
    expect(num('1.250.000')).toBe(1250000);
    expect(num('12,5')).toBe(12.5);
    expect(num(' 4 250 000 ')).toBe(4250000);
    expect(num('1.250,75')).toBe(1250.75);
    expect(num('-2')).toBe(-2);
    expect(num('')).toBeNull();
  });

  it('refuses malformed grouping instead of changing the magnitude', () => {
    expect(num('12.5')).toBeNaN();
    expect(num('1.25.000')).toBeNaN();
    expect(num('12,5,1')).toBeNaN();
    expect(num('abc')).toBeNaN();
    expect(num('9'.repeat(400))).toBeNaN();
  });
});

describe('onlyFields', () => {
  it('keeps only the fields the form sent', () => {
    expect(onlyFields({ title: 'A', lat: null, lng: null }, { title: 'A' })).toEqual({
      title: 'A',
    });
  });
});
