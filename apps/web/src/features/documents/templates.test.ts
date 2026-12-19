import { describe, expect, it } from 'vitest';
import { buildDocument, defaultFee, validIdNo } from './templates.ts';

const office = {
  id: 'o1',
  name: 'Örnek Emlak',
  plan_id: 'free',
  status: 'active',
  legal_name: 'Örnek Gayrimenkul Ltd. Şti.',
  license_no: '3400000',
  contact: { phone: '0212 000 00 00', address: 'Kadıköy, İstanbul' },
};
const property = {
  id: 'p1',
  summary: '#1 · Konut · 3+1',
  region: 'Caferağa, Kadıköy, İstanbul',
  address: null,
  registry: null,
  price: '4.500.000 TL',
};

describe('documents', () => {
  it('checks a T.C. kimlik no', () => {
    expect(validIdNo('10000000146')).toBe(true);
    expect(validIdNo('10000000147')).toBe(false);
    expect(validIdNo('01234567890')).toBe(false);
    expect(validIdNo('123')).toBe(false);
  });

  it('fills a viewing record with the office, the customer and the terms', () => {
    const content = buildDocument({
      kind: 'viewing',
      date: '2026-12-19T10:00:00Z',
      office,
      agent: 'Deniz',
      party: { name: ' Ayşe Yılmaz ', phone: '0532 000 00 00', idNo: '' },
      properties: [property],
      viewing: { fee: defaultFee('sale'), validityMonths: 12 },
    });
    expect(content.title).toBe('Yer Gösterme Belgesi');
    expect(content.partyRole).toBe('Müşteri');
    expect(content.party.name).toBe('Ayşe Yılmaz');
    expect(content.office.licenseNo).toBe('3400000');
    expect(content.clauses[0]).toContain(
      'Örnek Gayrimenkul Ltd. Şti. tarafından tarafıma gösterilmiştir',
    );
    expect(content.clauses[1]).toContain('12 ay içinde');
    expect(content.clauses[2]).toContain('%2');
  });

  it('fills an authorisation with its deadline, price and exclusivity', () => {
    const content = buildDocument({
      kind: 'authorization',
      date: '2026-12-19T10:00:00Z',
      office: { ...office, legal_name: null },
      agent: 'Deniz',
      party: { name: 'Mehmet Kaya', phone: null, idNo: '10000000146' },
      properties: [property],
      authorization: {
        transaction: 'rent',
        price: 35000,
        fee: defaultFee('rent'),
        validUntil: '2027-03-19',
        exclusive: true,
      },
    });
    expect(content.partyRole).toBe('Malik');
    expect(content.clauses[0]).toContain('kiralık işlemi için');
    expect(content.clauses[0]).toContain('Örnek Emlak’i');
    expect(content.clauses[1]).toContain('(aylık)');
    expect(content.clauses[2]).toContain('münhasırdır');
    expect(content.clauses[3]).toContain('kira bedeli');
  });
});
