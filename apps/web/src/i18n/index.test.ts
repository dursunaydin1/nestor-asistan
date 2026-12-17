import {
  brand,
  clientStatuses,
  contactChannels,
  deedTypes,
  facades,
  heatingTypes,
  matchStatuses,
  occupancies,
  parkingTypes,
  paymentMethods,
  personRoles,
  propertyKinds,
  propertyStatuses,
  reminderKinds,
  requestFeatures,
  requestStatuses,
  transactions,
  urgencies,
  userRoles,
  validationKeys,
  zoningTypes,
  type ValidationKey,
} from '@app/shared';
import { detailFields } from '../features/properties/detailFields.ts';
import { describe, expect, it } from 'vitest';
import { label, t, type MessageKey } from './index.ts';
import tr from './tr.json';

function leaves(node: unknown, prefix = ''): [string, unknown][] {
  if (typeof node !== 'object' || node === null) return [[prefix, node]];
  return Object.entries(node).flatMap(([key, value]) =>
    leaves(value, prefix ? `${prefix}.${key}` : key),
  );
}

describe('t()', () => {
  it('resolves nested keys from tr.json', () => {
    expect(t('nav.today')).toBe('Bugün');
    expect(t('pages.portfolio.emptyTitle')).toBe('Portföyünüz henüz boş');
  });

  it('falls back to the key when a message is missing', () => {
    expect(t('nav.unknown' as MessageKey)).toBe('nav.unknown');
    expect(t('nav' as MessageKey)).toBe('nav');
  });
});

describe('tr.json', () => {
  it('has only non-empty string messages', () => {
    for (const [key, value] of leaves(tr)) {
      expect(typeof value, key).toBe('string');
      expect((value as string).trim(), key).not.toBe('');
    }
  });

  // Form errors from packages/shared arrive as keys; a key without a message fails to compile
  it('has a message for every validation key', () => {
    const key = (name: ValidationKey): MessageKey => `validation.${name}`;
    for (const name of validationKeys) expect(t(key(name)), name).not.toBe(key(name));
  });

  it('has a label for every stored value the screens show', () => {
    const groups: [string, readonly string[]][] = [
      ['clientStatuses', clientStatuses],
      ['personRoles', personRoles],
      ['channels', contactChannels],
      ['reminderKinds', reminderKinds],
      ['propertyKinds', propertyKinds],
      ['transactions', transactions],
      ['propertyStatuses', propertyStatuses],
      ['requestStatuses', requestStatuses],
      ['urgencies', urgencies],
      ['payments', paymentMethods],
      ['requestFeatures', requestFeatures],
      ['matchStatuses', matchStatuses],
      ['roles', userRoles],
      ['options.heating', heatingTypes],
      ['options.parking', parkingTypes],
      ['options.deed', deedTypes],
      ['options.occupancy', occupancies],
      ['options.facade', facades],
      ['options.zoning', zoningTypes],
    ];
    for (const fields of Object.values(detailFields)) {
      for (const field of fields) {
        expect(t(`details.${field.key}` as MessageKey), field.key).not.toMatch(/^details\./);
        if ('options' in field) groups.push([`options.${field.group}`, field.options]);
      }
    }
    for (const [group, values] of groups) {
      for (const value of values)
        expect(label(group, value), `${group}.${value}`).not.toBe(`${group}.${value}`);
    }
  });

  // CLAUDE.md rule 11: the name lives in brand.ts and tr.json, and the two must agree
  it('uses the same product name as brand.ts', () => {
    expect(tr.app.name).toBe(brand.name);
  });
});
