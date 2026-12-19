import { describe, expect, it } from 'vitest';
import { buildRegions, parseCsv } from './regions.ts';
import { fixName, turkiyeApiToCsv, villageIdOffset } from './turkiyeApi.ts';

const data = {
  provinces: [{ id: 34, name: 'İstanbul' }],
  districts: [{ id: 1708, name: 'Üsküdar', provinceId: 34 }],
  neighborhoods: [
    { id: 5, name: 'Valide-İ  Atik', provinceId: 34, districtId: 1708 },
    { id: 7, name: 'Kuzguncuk', provinceId: 34, districtId: 1708 },
  ],
  villages: [{ id: 5, name: 'Kuzguncuk', provinceId: 34, districtId: 1708 }],
};

describe('turkiyeApiToCsv', () => {
  it('moves villages to their own id range and names them as villages', () => {
    const { regions, errors } = buildRegions(parseCsv(turkiyeApiToCsv(data)));
    expect(errors).toEqual([]);
    expect(regions.il).toEqual([
      { id: 34, parentId: null, name: 'İstanbul', normalized: 'istanbul' },
    ]);
    expect(regions.mahalle.map((m) => [m.id, m.name])).toEqual([
      [5, 'Valide-i Atik'],
      [7, 'Kuzguncuk'],
      [5 + villageIdOffset, 'Kuzguncuk Köyü'],
    ]);
  });

  it('refuses a place whose district is missing or in another province', () => {
    expect(() =>
      turkiyeApiToCsv({
        ...data,
        villages: [{ id: 9, name: 'X', provinceId: 6, districtId: 1708 }],
      }),
    ).toThrow(/uyuşmuyor/);
  });

  it('lowers the suffix of Ottoman compounds only', () => {
    expect(fixName('Şeyh Şaban-I Veli')).toBe('Şeyh Şaban-ı Veli');
    expect(fixName('Kuva-İ Milliye')).toBe('Kuva-i Milliye');
    expect(fixName('İnönü')).toBe('İnönü');
  });
});
