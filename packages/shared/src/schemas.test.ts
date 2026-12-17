import { describe, expect, it } from 'vitest';
import {
  issueKey,
  personSchema,
  propertySchema,
  requestRegionSchema,
  requestSchema,
  type PropertyInput,
} from './schemas.ts';

const personId = '0b7c1d6e-6a4f-4c4e-9a3b-6f1d2e3c4b5a';

function issues(result: { error?: { issues: Parameters<typeof issueKey>[0][] } }) {
  return (result.error?.issues ?? []).map((issue) => `${issue.path.join('.')}:${issueKey(issue)}`);
}

describe('personSchema', () => {
  it('normalises what the agent typed into the row the database expects', () => {
    const person = personSchema.parse({
      name: '  Ayşe Yılmaz ',
      phone1_e164: '0532 123 45 67',
      phone2_e164: '',
      email: ' Ayse@Example.COM ',
      notes: '   ',
    });
    expect(person).toEqual({
      name: 'Ayşe Yılmaz',
      phone1_e164: '+905321234567',
      phone2_e164: null,
      email: 'ayse@example.com',
      source: null,
      notes: null,
      roles: ['client'],
      client_status: 'new',
    });
  });

  it("maps zod's own issues to keys too", () => {
    expect(issues(personSchema.safeParse({ client_status: 'vip' }))).toEqual([
      'name:required',
      'client_status:invalid',
    ]);
  });

  it('reports translatable keys', () => {
    const result = personSchema.safeParse({
      name: ' ',
      phone1_e164: '123',
      email: 'not-an-email',
      roles: ['owner', 'owner'],
    });
    expect(issues(result)).toEqual([
      'name:required',
      'phone1_e164:phone',
      'email:email',
      'roles:duplicate',
    ]);
  });
});

describe('propertySchema', () => {
  const flat: PropertyInput = {
    kind: 'residential',
    transactions: ['sale'],
    price_sale: 4_250_000,
    rooms: '3+1',
    area_gross: 140,
    area_net: 120,
    details: { heating: 'combi', elevator: true, facade: ['south', 'west'] },
    neighborhood_id: 100102,
  };

  it('accepts a complete flat', () => {
    expect(propertySchema.parse(flat)).toMatchObject({
      status: 'active',
      price_rent: null,
      neighborhood_id: 100102,
      district_id: null,
    });
  });

  it('needs a price for every priced transaction, as the database does (FR-PROP-02)', () => {
    const result = propertySchema.safeParse({
      ...flat,
      transactions: ['sale', 'rent', 'transfer_rent', 'swap'],
    });
    expect(issues(result)).toEqual(['price_rent:priceRequired', 'price_transfer:priceRequired']);
  });

  it('lets swap stand without a price', () => {
    expect(
      propertySchema.safeParse({ ...flat, transactions: ['swap'], price_sale: null }).success,
    ).toBe(true);
  });

  it('rejects inconsistent numbers', () => {
    const result = propertySchema.safeParse({
      ...flat,
      price_sale: 10.005,
      area_net: 150,
      lat: 41,
      rooms: '3 + 1',
    });
    expect(issues(result)).toEqual([
      'price_sale:price',
      'rooms:rooms',
      'lat:coordinates',
      'area_net:netAboveGross',
    ]);
  });

  it('checks details against the schema of the kind', () => {
    const result = propertySchema.safeParse({
      ...flat,
      kind: 'land',
      details: { zoning: 'residential', heating: 'combi', floor_area_ratio: 50 },
    });
    expect(issues(result)).toEqual(['details.floor_area_ratio:range', 'details.heating:invalid']);
    expect(propertySchema.safeParse({ ...flat, details: { elevatr: true } }).success).toBe(false);
  });
});

describe('requestSchema', () => {
  it('fills defaults and keeps ranges in order', () => {
    expect(
      requestSchema.parse({
        person_id: personId,
        kind: 'residential',
        transactions: ['rent'],
        budget_max: 40_000,
      }),
    ).toMatchObject({ urgency: 'normal', status: 'active', preferences: {}, rooms: null });

    const result = requestSchema.safeParse({
      person_id: personId,
      kind: 'residential',
      transactions: ['sale'],
      budget_min: 5_000_000,
      budget_max: 4_000_000,
      area_min: 200,
      area_max: 100,
      preferences: { floor_min: 5, floor_max: 1, required_features: ['elevator'] },
    });
    expect(issues(result)).toEqual([
      'budget_min:minAboveMax',
      'area_min:minAboveMax',
      'preferences.floor_min:minAboveMax',
    ]);
  });
});

describe('requestRegionSchema', () => {
  it('needs at least one level', () => {
    const base = { request_id: personId };
    expect(requestRegionSchema.safeParse({ ...base, district_id: 1001 }).success).toBe(true);
    expect(issues(requestRegionSchema.safeParse(base))).toEqual(['province_id:required']);
  });
});
