// Form layout of properties.details per kind; the values are checked by the shared zod schemas
import {
  deedTypes,
  facades,
  heatingTypes,
  occupancies,
  parkingTypes,
  zoningTypes,
  type PropertyKind,
} from '@app/shared';

export type DetailField =
  | { key: string; type: 'enum'; options: readonly string[]; group: string }
  | { key: string; type: 'multi'; options: readonly string[]; group: string }
  | { key: string; type: 'bool' }
  | { key: string; type: 'int' | 'number' | 'text' };

const building: DetailField[] = [
  { key: 'building_age', type: 'int' },
  { key: 'floors_total', type: 'int' },
  { key: 'heating', type: 'enum', options: heatingTypes, group: 'heating' },
  { key: 'parking', type: 'enum', options: parkingTypes, group: 'parking' },
  { key: 'deed', type: 'enum', options: deedTypes, group: 'deed' },
  { key: 'occupancy', type: 'enum', options: occupancies, group: 'occupancy' },
  { key: 'dues_monthly', type: 'number' },
  { key: 'elevator', type: 'bool' },
  { key: 'credit_eligible', type: 'bool' },
];

const plot: DetailField[] = [
  { key: 'block_no', type: 'text' },
  { key: 'parcel_no', type: 'text' },
  { key: 'shared_deed', type: 'bool' },
  { key: 'road_access', type: 'bool' },
  { key: 'water', type: 'bool' },
  { key: 'electricity', type: 'bool' },
  { key: 'credit_eligible', type: 'bool' },
];

export const detailFields: Record<PropertyKind, DetailField[]> = {
  residential: [
    {
      key: 'subtype',
      type: 'enum',
      group: 'subtype',
      options: [
        'apartment',
        'residence',
        'detached',
        'villa',
        'duplex',
        'farm_house',
        'summer_house',
      ],
    },
    { key: 'bathrooms', type: 'int' },
    ...building,
    { key: 'balcony', type: 'bool' },
    { key: 'furnished', type: 'bool' },
    { key: 'in_complex', type: 'bool' },
    { key: 'facade', type: 'multi', options: facades, group: 'facade' },
  ],
  commercial: [
    {
      key: 'subtype',
      type: 'enum',
      group: 'subtype',
      options: ['shop', 'office', 'warehouse', 'workshop', 'factory', 'hotel', 'building', 'other'],
    },
    { key: 'ceiling_height_m', type: 'number' },
    { key: 'frontage_m', type: 'number' },
    ...building,
  ],
  land: [
    { key: 'zoning', type: 'enum', options: zoningTypes, group: 'zoning' },
    { key: 'floor_area_ratio', type: 'number' },
    { key: 'height_limit_m', type: 'number' },
    ...plot,
  ],
  agricultural: [
    {
      key: 'subtype',
      type: 'enum',
      group: 'subtype',
      options: ['field', 'orchard', 'vineyard', 'olive_grove', 'pasture', 'greenhouse', 'other'],
    },
    { key: 'irrigated', type: 'bool' },
    { key: 'well', type: 'bool' },
    { key: 'tree_count', type: 'int' },
    ...plot,
  ],
};

// FR-PROP-15: a simple completeness score the list can sort and nudge by
export function completeness(property: {
  title?: string | null;
  description?: string | null;
  address?: string | null;
  neighborhood_id?: number | null;
  district_id?: number | null;
  area_gross?: number | null;
  rooms?: string | null;
  kind: PropertyKind;
  details?: Record<string, unknown>;
}): number {
  const checks = [
    Boolean(property.title),
    Boolean(property.description && property.description.length >= 50),
    Boolean(property.address),
    Boolean(property.district_id),
    Boolean(property.neighborhood_id),
    Boolean(property.area_gross),
    property.kind === 'residential' ? Boolean(property.rooms) : true,
  ];
  const fields = detailFields[property.kind];
  const filled = fields.filter((field) => property.details?.[field.key] !== undefined).length;
  const score =
    (checks.filter(Boolean).length / checks.length) * 70 + (filled / fields.length) * 30;
  return Math.round(score);
}
