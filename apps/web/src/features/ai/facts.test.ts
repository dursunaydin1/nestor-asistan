import { describe, expect, it } from 'vitest';
import type { ContactLog, Property, Request } from '../../data/db.ts';
import { firstName, listingFacts, maxFactsLength, messageFacts, notesFacts } from './facts.ts';

const property = {
  id: 'p1',
  kind: 'residential',
  transactions: ['sale'],
  price_sale: 4500000,
  price_rent: null,
  price_transfer: null,
  rooms: '3+1',
  area_gross: 120,
  area_net: 105,
  floor: 3,
  address: 'Örnek Sokak No: 5',
  title: null,
  description: null,
  details: { elevator: true, block_no: '101', heating: 'combi' },
} as unknown as Property;

const request = {
  id: 'r1',
  kind: 'residential',
  transactions: ['sale'],
  budget_min: null,
  budget_max: 5000000,
  rooms: ['3+1'],
  preferences: {},
  notes: 'Okula yakın olsun',
} as unknown as Request;

describe('AI facts', () => {
  it('describe a listing without the street address or land registry numbers', () => {
    const facts = listingFacts(property, 'Caferağa, Kadıköy, İstanbul');
    expect(facts).toContain('Konum: Caferağa, Kadıköy, İstanbul');
    expect(facts).toContain('Oda: 3+1');
    expect(facts).toContain('Brüt alan: 120 m²');
    expect(facts).not.toContain('Örnek Sokak');
    expect(facts).not.toContain('101');
  });

  it('greet the customer by first name only', () => {
    expect(firstName('  Ayşe Nur Yılmaz ')).toBe('Ayşe');
    const facts = messageFacts({
      property,
      propertyRegion: 'Kadıköy',
      request,
      customerName: 'Ayşe Yılmaz',
      agentName: 'Deniz',
      officeName: 'Örnek Emlak',
    });
    expect(facts).toContain('Müşterinin adı: Ayşe');
    expect(facts).not.toContain('Yılmaz');
    expect(facts).toContain('Talep notu: Okula yakın olsun');
    expect(facts).toContain('Ofis: Örnek Emlak');
  });

  it('keep the newest contact notes when they do not all fit', () => {
    const contacts = Array.from({ length: 40 }, (_, i) => ({
      id: `c${i}`,
      channel: 'phone',
      contacted_at: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(),
      note: `not ${i} ${'x'.repeat(200)}`,
    })) as unknown as ContactLog[];
    const facts = notesFacts({ status: 'searching', notes: null, requests: [request], contacts });
    expect(facts.length).toBeLessThanOrEqual(maxFactsLength);
    expect(facts).toContain('not 39 ');
    expect(facts).not.toContain('not 0 ');
  });
});
