// Province → district → neighbourhood. Districts are cached locally; neighbourhoods load per
// district when online and stay for offline use.
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { SelectInput } from '../../components/ui.tsx';
import { db } from '../../data/db.ts';
import { ensureNeighborhoods } from '../../data/sync.ts';
import { t } from '../../i18n/index.ts';
import type { RegionPath } from './regions.ts';

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'tr');

export function RegionPicker({
  value,
  onChange,
  requireNeighborhood = false,
}: {
  value: RegionPath;
  onChange: (next: RegionPath) => void;
  requireNeighborhood?: boolean;
}) {
  const provinces = useLiveQuery(async () => (await db.provinces.toArray()).sort(byName), []);
  const districts = useLiveQuery(
    async () =>
      value.province_id
        ? (await db.districts.where('province_id').equals(value.province_id).toArray()).sort(byName)
        : [],
    [value.province_id],
  );
  const neighborhoods = useLiveQuery(
    async () =>
      value.district_id
        ? (await db.neighborhoods.where('district_id').equals(value.district_id).toArray()).sort(
            byName,
          )
        : [],
    [value.district_id],
  );

  useEffect(() => {
    if (value.district_id) void ensureNeighborhoods(value.district_id);
  }, [value.district_id]);

  const toNumber = (raw: string) => (raw ? Number(raw) : null);
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <SelectInput
        label={t('property.province')}
        value={value.province_id ?? ''}
        placeholder={t('common.select')}
        options={(provinces ?? []).map((p) => ({ value: String(p.id), label: p.name }))}
        onChange={(event) =>
          onChange({
            province_id: toNumber(event.target.value),
            district_id: null,
            neighborhood_id: null,
          })
        }
      />
      <SelectInput
        label={t('property.district')}
        value={value.district_id ?? ''}
        placeholder={t('common.select')}
        disabled={!value.province_id}
        options={(districts ?? []).map((d) => ({ value: String(d.id), label: d.name }))}
        onChange={(event) =>
          onChange({ ...value, district_id: toNumber(event.target.value), neighborhood_id: null })
        }
      />
      <SelectInput
        label={t('property.neighborhood')}
        value={value.neighborhood_id ?? ''}
        placeholder={requireNeighborhood ? t('common.select') : t('common.all')}
        disabled={!value.district_id}
        options={(neighborhoods ?? []).map((n) => ({ value: String(n.id), label: n.name }))}
        onChange={(event) => onChange({ ...value, neighborhood_id: toNumber(event.target.value) })}
      />
    </div>
  );
}
