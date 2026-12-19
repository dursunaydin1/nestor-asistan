// What the app sends to the AI drafts: the facts already on screen, as labelled Turkish lines.
// Never phone numbers, e-mail addresses, the street address, private terms (lowest price,
// commission) or the customer's surname.
import type { ContactLog, Property, Request } from '../../data/db.ts';
import { formatDate, formatMoney, label, t } from '../../i18n/index.ts';
import { detailFields } from '../properties/detailFields.ts';

// Must match the server's limit (supabase/functions/ai-assist/assist.ts)
export const maxFactsLength = 6000;

// Land registry numbers say nothing in a listing text
const skippedDetails = new Set(['block_no', 'parcel_no']);

export function detailText(group: string | undefined, value: unknown): string {
  if (value === true) return t('common.yes');
  if (value === false) return t('common.no');
  if (Array.isArray(value))
    return value.map((v) => label(`options.${group}`, String(v))).join(', ');
  if (group) return label(`options.${group}`, String(value));
  return String(value).replace('.', ',');
}

function line(name: string, value: string | number | null | undefined): string[] {
  return value === null || value === undefined || value === '' ? [] : [`${name}: ${value}`];
}

export function propertyFacts(property: Property, region: string): string[] {
  const details = property.details as Record<string, unknown>;
  const prices = [
    property.price_sale
      ? `${label('transactions', 'sale')} ${formatMoney(property.price_sale)}`
      : '',
    property.price_rent
      ? `${label('transactions', 'rent')} ${formatMoney(property.price_rent)} / ay`
      : '',
    property.price_transfer ? `Devir ${formatMoney(property.price_transfer)}` : '',
  ].filter(Boolean);
  return [
    ...line('Mülk tipi', label('propertyKinds', property.kind)),
    ...line('İşlem', property.transactions.map((v) => label('transactions', v)).join(', ')),
    ...line('Fiyat', prices.join(' · ')),
    ...line('Konum', region),
    ...line('Oda', property.rooms),
    ...line('Brüt alan', property.area_gross ? `${property.area_gross} m²` : null),
    ...line('Net alan', property.area_net ? `${property.area_net} m²` : null),
    ...line('Kat', property.floor ?? null),
    ...detailFields[property.kind]
      .filter((field) => details[field.key] !== undefined && !skippedDetails.has(field.key))
      .map(
        (field) =>
          `${t(`details.${field.key}` as never)}: ${detailText(
            'group' in field ? field.group : undefined,
            details[field.key],
          )}`,
      ),
    ...line('Mevcut başlık', property.title),
    ...line('Mevcut açıklama', property.description),
  ];
}

export function requestFacts(request: Request): string[] {
  const budget =
    request.budget_min || request.budget_max
      ? [request.budget_min, request.budget_max].map((n) => (n ? formatMoney(n) : '…')).join(' – ')
      : null;
  return [
    ...line('Aranan mülk tipi', label('propertyKinds', request.kind)),
    ...line('İşlem', request.transactions.map((v) => label('transactions', v)).join(', ')),
    ...line('Bütçe', budget),
    ...line('Oda', request.rooms?.join(', ')),
    ...line(
      'Olmazsa olmazlar',
      request.preferences.required_features?.map((f) => label('requestFeatures', f)).join(', '),
    ),
    ...line('Talep notu', request.notes),
  ];
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}

export function messageFacts(input: {
  property: Property;
  propertyRegion: string;
  request: Request;
  customerName: string | undefined;
  agentName: string;
  officeName: string | undefined;
}): string {
  return clip(
    [
      ...line('Müşterinin adı', input.customerName ? firstName(input.customerName) : null),
      ...line('Danışman', input.agentName),
      ...line('Ofis', input.officeName),
      '',
      'Müşterinin talebi:',
      ...requestFacts(input.request),
      '',
      'Önerilen portföy:',
      ...propertyFacts(input.property, input.propertyRegion).filter(
        (entry) => !entry.startsWith('Mevcut başlık'),
      ),
    ].join('\n'),
  );
}

export function listingFacts(property: Property, region: string): string {
  return clip(propertyFacts(property, region).join('\n'));
}

// Newest notes first, so the limit drops the oldest ones
export function notesFacts(input: {
  status: string;
  notes: string | null | undefined;
  requests: Request[];
  contacts: ContactLog[];
}): string {
  const head = [
    ...line('Müşteri durumu', label('clientStatuses', input.status)),
    ...line('Genel not', input.notes),
    ...input.requests.flatMap((request, i) => ['', `Talep ${i + 1}:`, ...requestFacts(request)]),
    '',
    'Görüşmeler (yeniden eskiye):',
  ].join('\n');
  const entries = [...input.contacts]
    .sort((a, b) => b.contacted_at.localeCompare(a.contacted_at))
    .map(
      (entry) =>
        `- ${formatDate(entry.contacted_at)} · ${label('channels', entry.channel)}${
          entry.note ? `: ${entry.note}` : ''
        }`,
    );
  let text = head;
  for (const entry of entries) {
    if (text.length + entry.length + 1 > maxFactsLength) break;
    text += `\n${entry}`;
  }
  return clip(text);
}

function clip(text: string): string {
  return text.length > maxFactsLength ? text.slice(0, maxFactsLength) : text;
}
