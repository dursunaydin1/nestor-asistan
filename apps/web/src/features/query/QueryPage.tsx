// "Sorgula": a client on the phone asks for something; filter the office portfolio instantly,
// offline. Price compares against the price of the chosen transaction.
import { propertyKinds, transactions, type PropertyKind, type Transaction } from '@app/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '../../components/PageHeader.tsx';
import { ChipGroup, SelectInput, TextInput } from '../../components/ui.tsx';
import { db, type Property } from '../../data/db.ts';
import { label, t, tf } from '../../i18n/index.ts';
import { PropertyCard } from '../properties/PropertyCard.tsx';
import { roomOptions } from '../requests/RequestFormPage.tsx';
import { num } from '../shared/forms.ts';
import { RegionPicker } from '../shared/RegionPicker.tsx';
import type { RegionPath } from '../shared/regions.ts';

export function priceFor(property: Property, transaction: Transaction | ''): number | null {
  if (transaction === 'rent') return property.price_rent;
  if (transaction === 'transfer_sale' || transaction === 'transfer_rent')
    return property.price_transfer;
  if (transaction === 'sale') return property.price_sale;
  return property.price_sale ?? property.price_rent ?? property.price_transfer;
}

export type QueryFilters = {
  kind: PropertyKind | '';
  transaction: Transaction | '';
  priceMin: number | null;
  priceMax: number | null;
  rooms: string[];
  region: RegionPath;
};

export function matchesQuery(property: Property, filters: QueryFilters): boolean {
  if (property.deleted_at || property.status !== 'active') return false;
  if (filters.kind && property.kind !== filters.kind) return false;
  if (filters.transaction && !property.transactions.includes(filters.transaction)) return false;
  const price = priceFor(property, filters.transaction);
  if (filters.priceMin !== null && (price === null || price < filters.priceMin)) return false;
  if (filters.priceMax !== null && (price === null || price > filters.priceMax)) return false;
  if (filters.rooms.length && (!property.rooms || !filters.rooms.includes(property.rooms)))
    return false;
  const { province_id, district_id, neighborhood_id } = filters.region;
  if (neighborhood_id && property.neighborhood_id !== neighborhood_id) return false;
  if (district_id && property.district_id !== district_id) return false;
  if (province_id && property.province_id !== province_id) return false;
  return true;
}

export function QueryPage() {
  const [kind, setKind] = useState<PropertyKind | ''>('');
  const [transaction, setTransaction] = useState<Transaction | ''>('');
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [rooms, setRooms] = useState<string[]>([]);
  const [region, setRegion] = useState<RegionPath>({
    province_id: null,
    district_id: null,
    neighborhood_id: null,
  });

  const filters: QueryFilters = {
    kind,
    transaction,
    priceMin: Number.isNaN(num(priceMin)) ? null : num(priceMin),
    priceMax: Number.isNaN(num(priceMax)) ? null : num(priceMax),
    rooms,
    region,
  };
  const key = JSON.stringify(filters);
  const results = useLiveQuery(
    async () =>
      (await db.properties.toArray())
        .filter((p) => matchesQuery(p, filters))
        .sort((a, b) => (priceFor(a, transaction) ?? 0) - (priceFor(b, transaction) ?? 0)),
    [key],
  );

  return (
    <>
      <PageHeader title={t('pages.query.title')} />
      <div className="space-y-4 px-4">
        <div className="grid grid-cols-2 gap-3">
          <SelectInput
            label={t('query.kind')}
            value={kind}
            placeholder={t('common.all')}
            options={propertyKinds.map((value) => ({
              value,
              label: label('propertyKinds', value),
            }))}
            onChange={(e) => setKind(e.target.value as PropertyKind | '')}
          />
          <SelectInput
            label={t('query.transaction')}
            value={transaction}
            placeholder={t('common.all')}
            options={transactions.map((value) => ({ value, label: label('transactions', value) }))}
            onChange={(e) => setTransaction(e.target.value as Transaction | '')}
          />
          <TextInput
            label={t('query.priceMin')}
            inputMode="numeric"
            value={priceMin}
            onChange={(e) => setPriceMin(e.target.value)}
          />
          <TextInput
            label={t('query.priceMax')}
            inputMode="numeric"
            value={priceMax}
            onChange={(e) => setPriceMax(e.target.value)}
          />
        </div>
        <RegionPicker value={region} onChange={setRegion} />
        {(kind === '' || kind === 'residential') && (
          <ChipGroup
            label={t('query.rooms')}
            options={roomOptions.map((value) => ({ value, label: value }))}
            value={rooms}
            onChange={setRooms}
          />
        )}
        <p className="flex items-center gap-2 font-semibold text-brand-900" role="status">
          <Search className="size-5" aria-hidden="true" />
          {tf('query.results', { n: results?.length ?? 0 })}
          <span className="text-sm font-normal text-slate-600">· {t('query.onlyActive')}</span>
        </p>
      </div>
      {results?.length === 0 ? (
        <p className="px-4 pt-4 text-sm text-slate-600">{t('query.noResults')}</p>
      ) : (
        <ul className="mt-3 space-y-3 px-4">
          {(results ?? []).map((property) => (
            <li key={property.id}>
              <PropertyCard property={property} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
