import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../data/db.ts';

export type RegionPath = {
  province_id: number | null;
  district_id: number | null;
  neighborhood_id: number | null;
};

// "Moda, Kadıköy, İstanbul" from whatever levels are set
export async function regionLabel(path: Partial<RegionPath> | undefined): Promise<string> {
  if (!path) return '';
  const [n, d, p] = await Promise.all([
    path.neighborhood_id ? db.neighborhoods.get(path.neighborhood_id) : undefined,
    path.district_id ? db.districts.get(path.district_id) : undefined,
    path.province_id ? db.provinces.get(path.province_id) : undefined,
  ]);
  return [n?.name, d?.name, p?.name].filter(Boolean).join(', ');
}

export function useRegionLabel(path: Partial<RegionPath> | undefined): string {
  return (
    useLiveQuery(
      () => regionLabel(path),
      [path?.province_id, path?.district_id, path?.neighborhood_id],
    ) ?? ''
  );
}
