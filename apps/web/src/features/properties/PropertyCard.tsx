import { CloudUpload } from 'lucide-react';
import { Link } from 'react-router';
import { to } from '../../app/paths.ts';
import { Badge } from '../../components/ui.tsx';
import type { Property } from '../../data/db.ts';
import { formatMoney, label, t } from '../../i18n/index.ts';
import { useRegionLabel } from '../shared/regions.ts';

export function mainPrice(property: Property): string {
  if (property.transactions.includes('sale') && property.price_sale)
    return formatMoney(property.price_sale);
  if (property.transactions.includes('rent') && property.price_rent)
    return `${formatMoney(property.price_rent)} / ay`;
  if (property.price_transfer) return formatMoney(property.price_transfer);
  return '—';
}

export function PropertyCard({
  property,
  pending = false,
}: {
  property: Property;
  pending?: boolean;
}) {
  const region = useRegionLabel(property);
  return (
    <Link
      to={to.property(property.id)}
      className="block rounded-2xl border border-slate-200 bg-white p-4 hover:border-brand-200"
    >
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-slate-500">
            {property.code ? `#${property.code}` : t('common.new')} ·{' '}
            {label('propertyKinds', property.kind)} ·{' '}
            {property.transactions.map((v) => label('transactions', v)).join(', ')}
          </span>
          <span className="mt-0.5 block truncate font-semibold text-brand-900">
            {property.title || region || label('propertyKinds', property.kind)}
          </span>
          {region && <span className="block truncate text-sm text-slate-600">{region}</span>}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className="font-bold text-brand-900">{mainPrice(property)}</span>
          {property.status !== 'active' && (
            <Badge tone="accent">{label('propertyStatuses', property.status)}</Badge>
          )}
          {pending && (
            <CloudUpload className="size-4 text-slate-400" aria-label={t('common.notSynced')} />
          )}
        </span>
      </span>
      <span className="mt-2 flex gap-3 text-sm text-slate-700">
        {property.rooms && <span>{property.rooms}</span>}
        {property.area_gross && (
          <span>
            {property.area_gross} {t('common.m2')}
          </span>
        )}
        {property.floor !== null && property.floor !== undefined && (
          <span>{property.floor}. kat</span>
        )}
      </span>
    </Link>
  );
}
