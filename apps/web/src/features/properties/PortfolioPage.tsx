// FR-PROP: office-wide portfolio, mine first, searchable offline
import { normalizeTr, propertyStatuses, type PropertyStatus } from '@app/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { Building2, Plus, Search } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { Link } from 'react-router';
import { paths } from '../../app/paths.ts';
import { useMe } from '../../app/session.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { db, type Property } from '../../data/db.ts';
import { label, t } from '../../i18n/index.ts';
import { usePendingIds } from '../shared/useMembers.ts';
import { PropertyCard } from './PropertyCard.tsx';

// Same fields as the server's search_text (code, title, address, region names)
export async function propertySearchText(property: Property): Promise<string> {
  const [n, d, p] = await Promise.all([
    property.neighborhood_id ? db.neighborhoods.get(property.neighborhood_id) : undefined,
    property.district_id ? db.districts.get(property.district_id) : undefined,
    property.province_id ? db.provinces.get(property.province_id) : undefined,
  ]);
  return normalizeTr(
    [property.code, property.title, property.address, n?.name, d?.name, p?.name]
      .filter(Boolean)
      .join(' '),
  );
}

export function PortfolioPage() {
  const { profile } = useMe();
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [status, setStatus] = useState<PropertyStatus | ''>('active');
  const [query, setQuery] = useState('');
  const deferred = normalizeTr(useDeferredValue(query));
  const pending = usePendingIds('properties');

  const properties = useLiveQuery(async () => {
    const rows = (await db.properties.toArray()).filter(
      (p) =>
        !p.deleted_at &&
        (scope === 'all' || p.agent_id === profile.id) &&
        (!status || p.status === status),
    );
    const matched = deferred
      ? (
          await Promise.all(
            rows.map(async (p) =>
              (await propertySearchText(p)).includes(deferred.replace(/^#/, '')) ? p : null,
            ),
          )
        ).filter((p): p is Property => p !== null)
      : rows;
    return matched.sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''));
  }, [scope, status, deferred, profile.id]);

  return (
    <>
      <PageHeader title={t('pages.portfolio.title')} />
      <div className="space-y-3 px-4">
        <div className="grid grid-cols-2 rounded-xl bg-slate-200 p-1" role="group">
          {(['mine', 'all'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={scope === value}
              onClick={() => setScope(value)}
              className={`min-h-10 rounded-lg text-sm font-semibold ${scope === value ? 'bg-white text-brand-900 shadow' : 'text-slate-700'}`}
            >
              {t(value === 'mine' ? 'property.mine' : 'property.all')}
            </button>
          ))}
        </div>
        <label className="relative block">
          <span className="sr-only">{t('common.search')}</span>
          <Search
            className="pointer-events-none absolute top-3 left-3 size-5 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('property.searchPlaceholder')}
            className="min-h-11 w-full rounded-xl border border-slate-300 bg-white pr-3 pl-10 text-base"
          />
        </label>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {(['', ...propertyStatuses] as const).map((value) => (
            <button
              key={value || 'all'}
              type="button"
              aria-pressed={status === value}
              onClick={() => setStatus(value)}
              className={`min-h-9 shrink-0 rounded-full border px-3 text-sm font-medium ${
                status === value
                  ? 'border-brand-800 bg-brand-800 text-white'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              {value ? label('propertyStatuses', value) : t('common.all')}
            </button>
          ))}
        </div>
      </div>
      {properties && properties.length === 0 ? (
        <EmptyState
          icon={Building2}
          title={t('pages.portfolio.emptyTitle')}
          text={t('pages.portfolio.emptyText')}
          action={
            <Link
              to={paths.propertyNew}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-800 px-5 font-semibold text-white"
            >
              <Plus className="size-5" aria-hidden="true" />
              {t('property.new')}
            </Link>
          }
        />
      ) : (
        <ul className="mt-3 space-y-3 px-4">
          {(properties ?? []).map((property) => (
            <li key={property.id}>
              <PropertyCard property={property} pending={pending.has(property.id)} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
