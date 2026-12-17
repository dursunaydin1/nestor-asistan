// FR-PROP-01..12: create or edit a property, its type-specific details and private terms
import {
  propertyKinds,
  propertyPrivateSchema,
  propertySchema,
  propertyStatuses,
  transactions,
  type PropertyKind,
  type PropertyStatus,
  type Transaction,
} from '@app/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { Lock } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { to } from '../../app/paths.ts';
import { useMe } from '../../app/session.tsx';
import {
  Button,
  ChipGroup,
  Notice,
  SelectInput,
  TextArea,
  TextInput,
} from '../../components/ui.tsx';
import { db, type Property, type PropertyPrivate } from '../../data/db.ts';
import { insertRow, updateRow } from '../../data/write.ts';
import { label, t } from '../../i18n/index.ts';
import { roomOptions } from '../requests/RequestFormPage.tsx';
import { fieldErrors, num, numText, onlyFields, type FieldErrors } from '../shared/forms.ts';
import { PageTop } from '../shared/PageTop.tsx';
import { RegionPicker } from '../shared/RegionPicker.tsx';
import type { RegionPath } from '../shared/regions.ts';
import { completeness, detailFields } from './detailFields.ts';

export function PropertyFormPage() {
  const { id } = useParams();
  const property = useLiveQuery(() => (id ? db.properties.get(id) : undefined), [id]);
  const secret = useLiveQuery(
    async () => (id ? ((await db.property_private.get(id)) ?? null) : null),
    [id],
  );
  if (id && (!property || secret === undefined)) return null;
  return (
    <PropertyForm key={property?.id ?? 'new'} initial={property} initialPrivate={secret ?? null} />
  );
}

type DetailValue = string | boolean | string[] | undefined;

function PropertyForm({
  initial,
  initialPrivate,
}: {
  initial: Property | undefined;
  initialPrivate: PropertyPrivate | null;
}) {
  const navigate = useNavigate();
  const { profile } = useMe();
  const canEdit = !initial || initial.agent_id === profile.id || profile.role === 'admin';
  const [values, setValues] = useState({
    kind: (initial?.kind ?? 'residential') as PropertyKind,
    transactions: (initial?.transactions ?? ['sale']) as Transaction[],
    price_sale: numText(initial?.price_sale),
    price_rent: numText(initial?.price_rent),
    price_transfer: numText(initial?.price_transfer),
    status: (initial?.status ?? 'active') as PropertyStatus,
    title: initial?.title ?? '',
    description: initial?.description ?? '',
    address: initial?.address ?? '',
    rooms: initial?.rooms ?? '',
    area_gross: numText(initial?.area_gross),
    area_net: numText(initial?.area_net),
    floor: numText(initial?.floor),
  });
  const [region, setRegion] = useState<RegionPath>({
    province_id: initial?.province_id ?? null,
    district_id: initial?.district_id ?? null,
    neighborhood_id: initial?.neighborhood_id ?? null,
  });
  const [details, setDetails] = useState<Record<string, DetailValue>>(
    Object.fromEntries(
      Object.entries(initial?.details ?? {}).map(([key, value]) => [
        key,
        typeof value === 'number' ? String(value).replace('.', ',') : (value as DetailValue),
      ]),
    ),
  );
  const [secret, setSecret] = useState({
    min_price_sale: numText(initialPrivate?.min_price_sale),
    min_price_rent: numText(initialPrivate?.min_price_rent),
    negotiation_note: initialPrivate?.negotiation_note ?? '',
    commission_buyer_rate: numText(initialPrivate?.commission_buyer_rate),
    commission_seller_rate: numText(initialPrivate?.commission_seller_rate),
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  // Only the fields of the chosen kind are kept; numbers go in as numbers
  function detailPayload(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const field of detailFields[values.kind]) {
      const raw = details[field.key];
      if (raw === undefined || raw === '' || (Array.isArray(raw) && raw.length === 0)) continue;
      if (field.type === 'int' || field.type === 'number') out[field.key] = num(String(raw));
      else out[field.key] = raw;
    }
    return out;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const priced = (tx: Transaction[], ...need: Transaction[]) => need.some((n) => tx.includes(n));
    const input = {
      kind: values.kind,
      transactions: values.transactions,
      price_sale: priced(values.transactions, 'sale') ? num(values.price_sale) : null,
      price_rent: priced(values.transactions, 'rent') ? num(values.price_rent) : null,
      price_transfer: priced(values.transactions, 'transfer_sale', 'transfer_rent')
        ? num(values.price_transfer)
        : null,
      status: values.status,
      title: values.title,
      description: values.description,
      address: values.address,
      rooms: values.kind === 'residential' && values.rooms ? values.rooms : null,
      area_gross: num(values.area_gross),
      area_net: num(values.area_net),
      floor: values.kind === 'land' || values.kind === 'agricultural' ? null : num(values.floor),
      details: detailPayload(),
      ...region,
    };
    const privateInput = {
      min_price_sale: num(secret.min_price_sale),
      min_price_rent: num(secret.min_price_rent),
      negotiation_note: secret.negotiation_note,
      commission_buyer_rate: num(secret.commission_buyer_rate),
      commission_seller_rate: num(secret.commission_seller_rate),
    };
    const parsed = propertySchema.safeParse(input);
    const parsedPrivate = propertyPrivateSchema.safeParse(privateInput);
    const nextErrors = {
      ...(parsed.success ? {} : fieldErrors(parsed.error)),
      ...(parsedPrivate.success
        ? {}
        : Object.fromEntries(
            Object.entries(fieldErrors(parsedPrivate.error)).map(([k, v]) => [`private.${k}`, v]),
          )),
    };
    setErrors(nextErrors);
    if (!parsed.success || !parsedPrivate.success || saving) return;

    setSaving(true);
    try {
      const row = { ...parsed.data, completeness: completeness(parsed.data) };
      let propertyId = initial?.id;
      // Edits send only what the form shows: columns it leaves out keep their stored values
      if (propertyId)
        await updateRow('properties', propertyId, {
          ...onlyFields(parsed.data, input),
          completeness: row.completeness,
        });
      else propertyId = await insertRow('properties', row, { agent_id: profile.id, code: null });

      const hasSecret = Object.values(parsedPrivate.data).some((value) => value !== null);
      if (initialPrivate)
        await updateRow(
          'property_private',
          propertyId,
          onlyFields(parsedPrivate.data, privateInput),
        );
      else if (hasSecret)
        await insertRow('property_private', { ...parsedPrivate.data, id: propertyId });

      void navigate(to.property(propertyId), { replace: true });
    } finally {
      setSaving(false);
    }
  }

  if (!canEdit) {
    return (
      <>
        <PageTop title={t('property.edit')} />
        <div className="px-4">
          <Notice>{t('property.readOnly')}</Notice>
        </div>
      </>
    );
  }

  const tx = values.transactions;
  return (
    <>
      <PageTop title={initial ? t('property.edit') : t('property.new')} />
      <form onSubmit={submit} noValidate className="space-y-4 px-4 pb-6">
        <SelectInput
          label={t('property.kind')}
          value={values.kind}
          options={propertyKinds.map((value) => ({ value, label: label('propertyKinds', value) }))}
          onChange={(event) => set('kind', event.target.value as PropertyKind)}
        />
        <ChipGroup
          label={t('property.transactions')}
          options={transactions.map((value) => ({ value, label: label('transactions', value) }))}
          value={tx}
          onChange={(next) => set('transactions', next)}
          error={errors.transactions}
        />
        {tx.includes('sale') && (
          <TextInput
            label={t('property.priceSale')}
            inputMode="numeric"
            value={values.price_sale}
            onChange={(e) => set('price_sale', e.target.value)}
            error={errors.price_sale}
          />
        )}
        {tx.includes('rent') && (
          <TextInput
            label={t('property.priceRent')}
            inputMode="numeric"
            value={values.price_rent}
            onChange={(e) => set('price_rent', e.target.value)}
            error={errors.price_rent}
          />
        )}
        {(tx.includes('transfer_sale') || tx.includes('transfer_rent')) && (
          <TextInput
            label={t('property.priceTransfer')}
            inputMode="numeric"
            value={values.price_transfer}
            onChange={(e) => set('price_transfer', e.target.value)}
            error={errors.price_transfer}
          />
        )}
        <SelectInput
          label={t('property.status')}
          value={values.status}
          options={propertyStatuses.map((value) => ({
            value,
            label: label('propertyStatuses', value),
          }))}
          onChange={(event) => set('status', event.target.value as PropertyStatus)}
        />
        <TextInput
          label={t('property.title')}
          value={values.title}
          onChange={(e) => set('title', e.target.value)}
          error={errors.title}
          maxLength={200}
        />
        <RegionPicker value={region} onChange={setRegion} />
        {errors.province_id && <p className="text-sm text-red-700">{errors.province_id}</p>}
        <TextInput
          label={t('property.address')}
          value={values.address}
          onChange={(e) => set('address', e.target.value)}
          error={errors.address}
          maxLength={500}
        />
        <div className="grid grid-cols-2 gap-3">
          {values.kind === 'residential' && (
            <SelectInput
              label={t('property.rooms')}
              value={values.rooms}
              placeholder={t('common.select')}
              options={roomOptions.map((value) => ({ value, label: value }))}
              onChange={(e) => set('rooms', e.target.value)}
              error={errors.rooms}
            />
          )}
          {(values.kind === 'residential' || values.kind === 'commercial') && (
            <TextInput
              label={t('property.floor')}
              inputMode="numeric"
              value={values.floor}
              onChange={(e) => set('floor', e.target.value)}
              error={errors.floor}
            />
          )}
          <TextInput
            label={t('property.areaGross')}
            inputMode="decimal"
            value={values.area_gross}
            onChange={(e) => set('area_gross', e.target.value)}
            error={errors.area_gross}
          />
          <TextInput
            label={t('property.areaNet')}
            inputMode="decimal"
            value={values.area_net}
            onChange={(e) => set('area_net', e.target.value)}
            error={errors.area_net}
          />
        </div>

        <fieldset className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <legend className="px-1 text-sm font-semibold text-brand-900">
            {t('property.details')}
          </legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {detailFields[values.kind].map((field) => {
              const name = t(`details.${field.key}` as never);
              const error = errors[`details.${field.key}`];
              const value = details[field.key];
              const setDetail = (next: DetailValue) =>
                setDetails((current) => ({ ...current, [field.key]: next }));
              if (field.type === 'bool') {
                return (
                  <label
                    key={field.key}
                    className="flex min-h-11 items-center gap-3 text-slate-800"
                  >
                    <input
                      type="checkbox"
                      className="size-5 accent-brand-800"
                      checked={value === true}
                      onChange={(e) => setDetail(e.target.checked ? true : undefined)}
                    />
                    {name}
                  </label>
                );
              }
              if (field.type === 'enum') {
                return (
                  <SelectInput
                    key={field.key}
                    label={name}
                    value={(value as string | undefined) ?? ''}
                    placeholder={t('common.select')}
                    options={field.options.map((option) => ({
                      value: option,
                      label: label(`options.${field.group}`, option),
                    }))}
                    onChange={(e) => setDetail(e.target.value || undefined)}
                    error={error}
                  />
                );
              }
              if (field.type === 'multi') {
                return (
                  <ChipGroup
                    key={field.key}
                    label={name}
                    options={field.options.map((option) => ({
                      value: option,
                      label: label(`options.${field.group}`, option),
                    }))}
                    value={(value as string[] | undefined) ?? []}
                    onChange={(next) => setDetail(next)}
                    error={error}
                  />
                );
              }
              return (
                <TextInput
                  key={field.key}
                  label={name}
                  inputMode={
                    field.type === 'text' ? 'text' : field.type === 'int' ? 'numeric' : 'decimal'
                  }
                  value={(value as string | undefined) ?? ''}
                  onChange={(e) => setDetail(e.target.value)}
                  error={error}
                />
              );
            })}
          </div>
        </fieldset>

        <TextArea
          label={t('property.description')}
          rows={5}
          value={values.description}
          onChange={(e) => set('description', e.target.value)}
          error={errors.description}
        />

        <fieldset className="space-y-3 rounded-2xl border border-accent-200 bg-accent-50 p-4">
          <legend className="flex items-center gap-1.5 px-1 text-sm font-semibold text-accent-900">
            <Lock className="size-4" aria-hidden="true" />
            {t('property.private')}
          </legend>
          <p className="text-sm text-accent-900">{t('property.privateHint')}</p>
          <div className="grid grid-cols-2 gap-3">
            <TextInput
              label={t('property.minPriceSale')}
              inputMode="numeric"
              value={secret.min_price_sale}
              onChange={(e) => setSecret({ ...secret, min_price_sale: e.target.value })}
              error={errors['private.min_price_sale']}
            />
            <TextInput
              label={t('property.minPriceRent')}
              inputMode="numeric"
              value={secret.min_price_rent}
              onChange={(e) => setSecret({ ...secret, min_price_rent: e.target.value })}
              error={errors['private.min_price_rent']}
            />
            <TextInput
              label={t('property.commissionBuyer')}
              inputMode="decimal"
              value={secret.commission_buyer_rate}
              onChange={(e) => setSecret({ ...secret, commission_buyer_rate: e.target.value })}
              error={errors['private.commission_buyer_rate']}
            />
            <TextInput
              label={t('property.commissionSeller')}
              inputMode="decimal"
              value={secret.commission_seller_rate}
              onChange={(e) => setSecret({ ...secret, commission_seller_rate: e.target.value })}
              error={errors['private.commission_seller_rate']}
            />
          </div>
          <TextArea
            label={t('property.negotiation')}
            value={secret.negotiation_note}
            onChange={(e) => setSecret({ ...secret, negotiation_note: e.target.value })}
            error={errors['private.negotiation_note']}
          />
        </fieldset>

        {Object.keys(errors).length > 0 && <Notice tone="error">{t('validation.invalid')}</Notice>}
        <div className="flex gap-3 pt-2">
          <Button variant="secondary" className="flex-1" onClick={() => void navigate(-1)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" className="flex-1" disabled={saving}>
            {saving ? t('common.wait') : t('common.save')}
          </Button>
        </div>
      </form>
    </>
  );
}
