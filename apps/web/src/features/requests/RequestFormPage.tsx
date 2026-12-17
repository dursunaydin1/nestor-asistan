// FR-REQ-01: what a client is looking for. Regions are separate rows (request_regions).
import {
  paymentMethods,
  propertyKinds,
  requestFeatures,
  requestSchema,
  requestStatuses,
  transactions,
  urgencies,
  zoningTypes,
  type PaymentMethod,
  type PropertyKind,
  type RequestStatus,
  type RequestValues,
  type Transaction,
  type Urgency,
} from '@app/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { to } from '../../app/paths.ts';
import {
  Button,
  ChipGroup,
  Notice,
  SelectInput,
  TextArea,
  TextInput,
} from '../../components/ui.tsx';
import { db, type Request, type RequestRegion } from '../../data/db.ts';
import { deleteRow, insertRow, updateRow } from '../../data/write.ts';
import { label, t, tf } from '../../i18n/index.ts';
import { fieldErrors, num, numText, type FieldErrors } from '../shared/forms.ts';
import { PageTop } from '../shared/PageTop.tsx';
import { PersonPicker } from '../shared/PersonPicker.tsx';
import { RegionPicker } from '../shared/RegionPicker.tsx';
import { useRegionLabel, type RegionPath } from '../shared/regions.ts';

export const roomOptions = ['1+0', '1+1', '2+1', '3+1', '3+2', '4+1', '4+2', '5+1', '5+2', '6+1'];
type Feature = (typeof requestFeatures)[number];
type Zoning = (typeof zoningTypes)[number];

const builtKinds: PropertyKind[] = ['residential', 'commercial'];
const landKinds: PropertyKind[] = ['land', 'agricultural'];
// Empty optional numbers are left out of preferences (the schema has no nulls there)
const optionalNum = (value: string) => num(value) ?? undefined;

export function RequestFormPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const existing = useLiveQuery(() => (id ? db.requests.get(id) : undefined), [id]);
  const regions = useLiveQuery(
    async () =>
      id
        ? (await db.request_regions.where('request_id').equals(id).toArray()).filter(
            (r) => !r.deleted_at,
          )
        : [],
    [id],
  );
  const [personId, setPersonId] = useState(params.get('kisi'));
  if (id && (!existing || !regions)) return null;

  const owner = existing?.person_id ?? personId;
  if (!owner) {
    return (
      <>
        <PageTop title={t('request.new')} />
        <div className="px-4">
          <PersonPicker onPick={setPersonId} />
        </div>
      </>
    );
  }
  return (
    <RequestForm
      key={existing?.id ?? owner}
      personId={owner}
      initial={existing}
      initialRegions={regions ?? []}
    />
  );
}

function RegionChip({ region, onRemove }: { region: RegionPath; onRemove: () => void }) {
  const text = useRegionLabel(region);
  return (
    <li className="flex items-center gap-1 rounded-full bg-brand-50 py-1 pr-1 pl-3 text-sm text-brand-900">
      {text}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`${t('common.delete')}: ${text}`}
        className="flex size-8 items-center justify-center rounded-full hover:bg-brand-100"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </li>
  );
}

function RequestForm({
  personId,
  initial,
  initialRegions,
}: {
  personId: string;
  initial: Request | undefined;
  initialRegions: RequestRegion[];
}) {
  const navigate = useNavigate();
  const person = useLiveQuery(() => db.persons.get(personId), [personId]);
  const [values, setValues] = useState({
    kind: (initial?.kind ?? 'residential') as PropertyKind,
    transactions: (initial?.transactions ?? ['sale']) as Transaction[],
    budget_min: numText(initial?.budget_min),
    budget_max: numText(initial?.budget_max),
    area_min: numText(initial?.area_min),
    area_max: numText(initial?.area_max),
    rooms: initial?.rooms ?? [],
    urgency: (initial?.urgency ?? 'normal') as Urgency,
    payment: (initial?.payment ?? []) as PaymentMethod[],
    features: (initial?.preferences.required_features ?? []) as Feature[],
    max_building_age: numText(initial?.preferences.max_building_age),
    floor_min: numText(initial?.preferences.floor_min),
    floor_max: numText(initial?.preferences.floor_max),
    zoning: (initial?.preferences.zoning ?? []) as Zoning[],
    no_shared_deed: initial?.preferences.shared_deed_ok === false,
    notes: initial?.notes ?? '',
    status: (initial?.status ?? 'active') as RequestStatus,
  });
  const [regions, setRegions] = useState<(RegionPath & { id?: string })[]>(initialRegions);
  // What the form opened with: saving applies only the user's own additions and removals, so a
  // region that sync brings in meanwhile is neither removed nor added twice
  const [baseline] = useState(initialRegions);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState<RegionPath>({
    province_id: null,
    district_id: null,
    neighborhood_id: null,
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const set = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  function addRegion() {
    if (!picking.province_id) return;
    const same = (r: RegionPath) =>
      r.province_id === picking.province_id &&
      r.district_id === picking.district_id &&
      r.neighborhood_id === picking.neighborhood_id;
    if (!regions.some(same)) setRegions([...regions, picking]);
    setPicking({ province_id: picking.province_id, district_id: null, neighborhood_id: null });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = requestSchema.safeParse({
      person_id: personId,
      kind: values.kind,
      transactions: values.transactions,
      budget_min: num(values.budget_min),
      budget_max: num(values.budget_max),
      area_min: num(values.area_min),
      area_max: num(values.area_max),
      rooms: values.kind === 'residential' && values.rooms.length ? values.rooms : null,
      urgency: values.urgency,
      payment: values.payment.length ? values.payment : null,
      preferences: {
        ...(initial?.preferences ?? {}),
        required_features: values.features.length ? values.features : undefined,
        // Wishes that do not apply to the kind are dropped, so a changed kind leaves none behind
        ...(builtKinds.includes(values.kind)
          ? {
              max_building_age: optionalNum(values.max_building_age),
              floor_min: optionalNum(values.floor_min),
              floor_max: optionalNum(values.floor_max),
            }
          : { max_building_age: undefined, floor_min: undefined, floor_max: undefined }),
        ...(landKinds.includes(values.kind)
          ? {
              zoning: values.zoning.length ? values.zoning : undefined,
              shared_deed_ok: values.no_shared_deed ? false : undefined,
            }
          : { zoning: undefined, shared_deed_ok: undefined }),
      },
      notes: values.notes,
      status: values.status,
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      await save(parsed.data);
    } finally {
      setSaving(false);
    }
  }

  async function save(data: RequestValues) {
    let requestId = initial?.id;
    if (requestId) {
      // A request's person is fixed (no update grant on person_id)
      const editable: Partial<RequestValues> = { ...data };
      delete editable.person_id;
      await updateRow('requests', requestId, editable);
    } else {
      requestId = await insertRow('requests', data, { owner_id: person?.owner_id });
    }
    // Regions are replaced, never edited (request_regions update grant is deleted_at only)
    const key = (r: RegionPath) => `${r.province_id}/${r.district_id}/${r.neighborhood_id}`;
    const wanted = new Set(regions.map(key));
    const live = new Map(initialRegions.map((r) => [key(r), r.id]));
    // Additions go first: between the two writes the server then sees the old and new regions
    // together, never an empty set, which would mean "anywhere" to the matcher
    const had = new Set(baseline.map(key));
    for (const region of regions) {
      if (had.has(key(region)) || live.has(key(region))) continue;
      await insertRow('request_regions', {
        request_id: requestId,
        province_id: region.province_id,
        district_id: region.district_id,
        neighborhood_id: region.neighborhood_id,
      });
    }
    for (const old of baseline) {
      const id = live.get(key(old));
      if (!wanted.has(key(old)) && id) await deleteRow('request_regions', id);
    }
    void navigate(to.request(requestId), { replace: true });
  }

  return (
    <>
      <PageTop
        title={initial ? t('request.edit') : t('request.new')}
        subtitle={person ? tf('request.forPerson', { name: person.name }) : undefined}
      />
      <form onSubmit={submit} noValidate className="space-y-4 px-4 pb-6">
        <SelectInput
          label={t('request.kind')}
          value={values.kind}
          options={propertyKinds.map((value) => ({ value, label: label('propertyKinds', value) }))}
          onChange={(event) => set('kind', event.target.value as PropertyKind)}
        />
        <ChipGroup
          label={t('request.transactions')}
          options={transactions.map((value) => ({ value, label: label('transactions', value) }))}
          value={values.transactions}
          onChange={(next) => set('transactions', next)}
          error={errors.transactions}
        />
        <div className="grid grid-cols-2 gap-3">
          <TextInput
            label={t('request.budgetMin')}
            inputMode="numeric"
            value={values.budget_min}
            onChange={(e) => set('budget_min', e.target.value)}
            error={errors.budget_min}
          />
          <TextInput
            label={t('request.budgetMax')}
            inputMode="numeric"
            value={values.budget_max}
            onChange={(e) => set('budget_max', e.target.value)}
            error={errors.budget_max}
          />
          <TextInput
            label={t('request.areaMin')}
            inputMode="numeric"
            value={values.area_min}
            onChange={(e) => set('area_min', e.target.value)}
            error={errors.area_min}
          />
          <TextInput
            label={t('request.areaMax')}
            inputMode="numeric"
            value={values.area_max}
            onChange={(e) => set('area_max', e.target.value)}
            error={errors.area_max}
          />
        </div>
        {values.kind === 'residential' && (
          <ChipGroup
            label={t('request.rooms')}
            options={roomOptions.map((value) => ({ value, label: value }))}
            value={values.rooms}
            onChange={(next) => set('rooms', next)}
            error={errors.rooms}
          />
        )}
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium text-slate-700">{t('request.regions')}</legend>
          {regions.length === 0 ? (
            <p className="text-sm text-slate-600">{t('request.noRegions')}</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {regions.map((region, index) => (
                <RegionChip
                  key={`${region.province_id}-${region.district_id}-${region.neighborhood_id}`}
                  region={region}
                  onRemove={() => setRegions(regions.filter((_, i) => i !== index))}
                />
              ))}
            </ul>
          )}
          <RegionPicker value={picking} onChange={setPicking} />
          <Button variant="secondary" onClick={addRegion} disabled={!picking.province_id}>
            {t('request.addRegion')}
          </Button>
        </fieldset>
        <ChipGroup
          label={t('request.features')}
          options={requestFeatures.map((value) => ({
            value,
            label: label('requestFeatures', value),
          }))}
          value={values.features}
          onChange={(next) => set('features', next)}
        />
        {builtKinds.includes(values.kind) && (
          <div className="grid grid-cols-3 gap-3">
            <TextInput
              label={t('request.maxBuildingAge')}
              inputMode="numeric"
              value={values.max_building_age}
              onChange={(e) => set('max_building_age', e.target.value)}
              error={errors['preferences.max_building_age']}
            />
            <TextInput
              label={t('request.floorMin')}
              inputMode="numeric"
              value={values.floor_min}
              onChange={(e) => set('floor_min', e.target.value)}
              error={errors['preferences.floor_min']}
            />
            <TextInput
              label={t('request.floorMax')}
              inputMode="numeric"
              value={values.floor_max}
              onChange={(e) => set('floor_max', e.target.value)}
              error={errors['preferences.floor_max']}
            />
          </div>
        )}
        {landKinds.includes(values.kind) && (
          <>
            <ChipGroup
              label={t('request.zoning')}
              options={zoningTypes.map((value) => ({
                value,
                label: label('options.zoning', value),
              }))}
              value={values.zoning}
              onChange={(next) => set('zoning', next)}
            />
            <SelectInput
              label={t('request.sharedDeed')}
              value={values.no_shared_deed ? 'no' : 'any'}
              options={[
                { value: 'any', label: t('request.sharedDeedAny') },
                { value: 'no', label: t('request.sharedDeedNo') },
              ]}
              onChange={(event) => set('no_shared_deed', event.target.value === 'no')}
            />
          </>
        )}
        <div className="grid grid-cols-2 gap-3">
          <SelectInput
            label={t('request.urgency')}
            value={values.urgency}
            options={urgencies.map((value) => ({ value, label: label('urgencies', value) }))}
            onChange={(event) => set('urgency', event.target.value as Urgency)}
          />
          <SelectInput
            label={t('request.status')}
            value={values.status}
            options={requestStatuses.map((value) => ({
              value,
              label: label('requestStatuses', value),
            }))}
            onChange={(event) => set('status', event.target.value as RequestStatus)}
          />
        </div>
        <ChipGroup
          label={t('request.payment')}
          options={paymentMethods.map((value) => ({ value, label: label('payments', value) }))}
          value={values.payment}
          onChange={(next) => set('payment', next)}
        />
        <TextArea
          label={t('request.notes')}
          value={values.notes}
          onChange={(e) => set('notes', e.target.value)}
          error={errors.notes}
        />
        {errors._form && <Notice tone="error">{errors._form}</Notice>}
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
