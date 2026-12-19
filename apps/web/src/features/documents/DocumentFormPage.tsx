// New document for a person: a viewing record (the customer's matched or chosen listings) or a
// listing authorisation (one of the owner's properties). Works offline; the text is fixed when
// saved and signed on the next screen.
import { formatPhone } from '@app/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { to } from '../../app/paths.ts';
import { useMe } from '../../app/session.tsx';
import { Button, ChipGroup, Notice, SelectInput, TextInput } from '../../components/ui.tsx';
import { db, type DocumentKind, type Property } from '../../data/db.ts';
import { insertRow } from '../../data/write.ts';
import { formatMoney, label, t } from '../../i18n/index.ts';
import { PageTop } from '../shared/PageTop.tsx';
import { PersonPicker } from '../shared/PersonPicker.tsx';
import { regionLabel } from '../shared/regions.ts';
import { mainPrice } from '../properties/PropertyCard.tsx';
import {
  buildDocument,
  defaultFee,
  titles,
  validIdNo,
  type DocumentProperty,
} from './templates.ts';

function todayIso(offsetMonths = 0): string {
  const date = new Date();
  date.setMonth(date.getMonth() + offsetMonths);
  return date.toLocaleDateString('sv-SE');
}

function propertyName(property: Property): string {
  return [
    property.code ? `#${property.code}` : null,
    property.title || label('propertyKinds', property.kind),
    property.rooms,
  ]
    .filter(Boolean)
    .join(' · ');
}

async function documentProperty(
  property: Property,
  withRegistry: boolean,
  deal?: 'sale' | 'rent',
): Promise<DocumentProperty> {
  const details = property.details as Record<string, unknown>;
  const registry =
    withRegistry && (details.block_no || details.parcel_no)
      ? `Ada ${String(details.block_no ?? '—')} / Parsel ${String(details.parcel_no ?? '—')}`
      : null;
  return {
    id: property.id,
    summary: [
      property.code ? `#${property.code}` : null,
      label('propertyKinds', property.kind),
      property.rooms,
      property.area_gross ? `${property.area_gross} m²` : null,
    ]
      .filter(Boolean)
      .join(' · '),
    region: await regionLabel(property),
    address: property.address || null,
    registry,
    price: dealPrice(property, deal),
  };
}

// An authorisation prints the price of the deal it covers; a viewing record the main price
function dealPrice(property: Property, deal?: 'sale' | 'rent'): string | null {
  if (deal) {
    const amount = deal === 'rent' ? property.price_rent : property.price_sale;
    return amount ? formatMoney(amount) : null;
  }
  const main = mainPrice(property);
  return main === '—' ? null : main;
}

export function DocumentFormPage() {
  const [params] = useSearchParams();
  const [personId, setPersonId] = useState(params.get('kisi'));
  const kind: DocumentKind = params.get('tur') === 'authorization' ? 'authorization' : 'viewing';
  const person = useLiveQuery(() => (personId ? db.persons.get(personId) : undefined), [personId]);
  return (
    <>
      <PageTop title={titles[kind]} subtitle={person?.name} />
      <div className="px-4">
        {personId && person ? (
          <DocumentForm kind={kind} personId={personId} />
        ) : (
          <PersonPicker onPick={setPersonId} />
        )}
      </div>
    </>
  );
}

function DocumentForm({ kind, personId }: { kind: DocumentKind; personId: string }) {
  const navigate = useNavigate();
  const { profile, office } = useMe();
  const person = useLiveQuery(() => db.persons.get(personId), [personId]);
  // Suggested first: the customer's matches (viewing) or the owner's properties (authorisation)
  const choices = useLiveQuery(async () => {
    const all = (await db.properties.toArray()).filter(
      (p) => !p.deleted_at && !['sold', 'rented', 'archived'].includes(p.status),
    );
    let suggested: Set<string>;
    if (kind === 'viewing') {
      const requests = await db.requests.where('person_id').equals(personId).toArray();
      const matches = await db.matches
        .where('request_id')
        .anyOf(requests.map((r) => r.id))
        .toArray();
      suggested = new Set(matches.filter((m) => !m.invalid_at).map((m) => m.property_id));
    } else {
      const owned = await db.property_owners.where('person_id').equals(personId).toArray();
      suggested = new Set(owned.filter((o) => !o.deleted_at).map((o) => o.property_id));
    }
    return { all, suggested };
  }, [kind, personId]);

  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [idNo, setIdNo] = useState('');
  const [transaction, setTransaction] = useState<'sale' | 'rent'>('sale');
  const [fee, setFee] = useState(defaultFee('sale'));
  const [feeTouched, setFeeTouched] = useState(false);
  const [validityMonths, setValidityMonths] = useState('12');
  const [validUntil, setValidUntil] = useState(todayIso(3));
  const [exclusive, setExclusive] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (!person || !choices) return null;

  const needle = search.trim().toLocaleLowerCase('tr');
  const listed = [...choices.all]
    .filter(
      (p) =>
        picked.includes(p.id) ||
        !needle ||
        `${p.code ?? ''} ${p.title ?? ''} ${p.search_text ?? ''}`
          .toLocaleLowerCase('tr')
          .includes(needle),
    )
    .sort(
      (a, b) =>
        Number(choices.suggested.has(b.id)) - Number(choices.suggested.has(a.id)) ||
        (b.updated_at ?? '').localeCompare(a.updated_at ?? ''),
    )
    .slice(0, 30);

  function toggle(id: string) {
    if (kind === 'authorization') {
      setPicked([id]);
      const property = choices?.all.find((p) => p.id === id);
      const deal = property?.transactions.includes('sale') ? 'sale' : 'rent';
      setTransaction(deal);
      if (!feeTouched) setFee(defaultFee(deal));
      return;
    }
    setPicked((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id].slice(0, 20),
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !person) return;
    if (picked.length === 0) return setError(t('documents.errors.noProperty'));
    if (idNo && !validIdNo(idNo)) return setError(t('documents.errors.idNo'));
    if (!fee.trim()) return setError(t('documents.errors.fee'));
    const months = Number(validityMonths);
    if (kind === 'viewing' && !(months >= 1 && months <= 36)) {
      return setError(t('documents.errors.validity'));
    }
    if (kind === 'authorization' && validUntil <= todayIso()) {
      return setError(t('documents.errors.validUntil'));
    }
    // A picked property may have gone meanwhile (deleted, sold on another device)
    const properties = (choices?.all ?? []).filter((p) => picked.includes(p.id));
    if (properties.length !== picked.length) {
      setPicked(properties.map((p) => p.id));
      return setError(t('documents.errors.noProperty'));
    }
    const property = properties[0];
    setError('');
    setSaving(true);
    try {
      await create(properties, property, months);
    } finally {
      setSaving(false);
    }
  }

  async function create(properties: Property[], property: Property | undefined, months: number) {
    if (!person) return;
    const content = buildDocument({
      kind,
      date: new Date().toISOString(),
      office,
      agent: profile.name,
      party: {
        name: person.name,
        phone: person.phone1_e164 ? formatPhone(person.phone1_e164) : null,
        idNo,
      },
      properties: await Promise.all(
        properties.map((p) =>
          kind === 'authorization'
            ? documentProperty(p, true, transaction)
            : documentProperty(p, false),
        ),
      ),
      viewing: { fee: fee.trim(), validityMonths: months },
      authorization: {
        transaction,
        price: (transaction === 'rent' ? property?.price_rent : property?.price_sale) ?? null,
        fee: fee.trim(),
        validUntil,
        exclusive,
      },
    });
    const id = await insertRow('documents', {
      kind,
      person_id: person.id,
      property_ids: properties.map((p) => p.id),
      content,
    });
    void navigate(to.document(id), { replace: true });
  }

  return (
    <form className="space-y-4" onSubmit={(event) => void submit(event)} noValidate>
      {!office?.license_no && <Notice>{t('documents.noLicense')}</Notice>}

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-slate-700">
          {kind === 'viewing' ? t('documents.pickProperties') : t('documents.pickProperty')}
        </legend>
        <TextInput
          label={t('common.search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {listed.length === 0 && (
          <p className="text-sm text-slate-600">{t('documents.noProperties')}</p>
        )}
        <ul className="space-y-2">
          {listed.map((property) => (
            <li key={property.id}>
              <label className="flex min-h-11 items-center gap-3 rounded-xl border border-slate-200 bg-white p-3">
                <input
                  type={kind === 'viewing' ? 'checkbox' : 'radio'}
                  name="property"
                  checked={picked.includes(property.id)}
                  onChange={() => toggle(property.id)}
                  className="size-5 accent-brand-800"
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-brand-900">{propertyName(property)}</span>
                  <span className="text-sm text-slate-600">{mainPrice(property)}</span>
                </span>
                {choices.suggested.has(property.id) && (
                  <span className="text-xs font-semibold text-accent-900">
                    {kind === 'viewing' ? t('documents.matched') : t('documents.owned')}
                  </span>
                )}
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      <TextInput
        label={t('documents.idNo')}
        hint={t('documents.idNoHint')}
        inputMode="numeric"
        maxLength={11}
        value={idNo}
        onChange={(event) => setIdNo(event.target.value.replace(/\D/g, ''))}
      />

      {kind === 'authorization' && (
        <>
          <ChipGroup
            label={t('documents.transaction')}
            options={(['sale', 'rent'] as const).map((value) => ({
              value,
              label: label('transactions', value),
            }))}
            value={[transaction]}
            onChange={(next) => {
              const deal = next.find((v) => v !== transaction) ?? transaction;
              setTransaction(deal);
              if (!feeTouched) setFee(defaultFee(deal));
            }}
          />
          {picked[0] && (
            <p className="text-sm text-slate-700">
              {t('documents.price')}:{' '}
              {formatMoney(
                (transaction === 'rent'
                  ? choices.all.find((p) => p.id === picked[0])?.price_rent
                  : choices.all.find((p) => p.id === picked[0])?.price_sale) ?? null,
              )}
            </p>
          )}
          <TextInput
            label={t('documents.validUntil')}
            type="date"
            value={validUntil}
            onChange={(event) => setValidUntil(event.target.value)}
          />
          <SelectInput
            label={t('documents.exclusive')}
            value={exclusive ? 'yes' : 'no'}
            options={[
              { value: 'no', label: t('documents.exclusiveNo') },
              { value: 'yes', label: t('documents.exclusiveYes') },
            ]}
            onChange={(event) => setExclusive(event.target.value === 'yes')}
          />
        </>
      )}

      {kind === 'viewing' && (
        <TextInput
          label={t('documents.validity')}
          inputMode="numeric"
          value={validityMonths}
          onChange={(event) => setValidityMonths(event.target.value.replace(/\D/g, ''))}
        />
      )}

      <TextInput
        label={t('documents.fee')}
        value={fee}
        maxLength={200}
        onChange={(event) => {
          setFee(event.target.value);
          setFeeTouched(true);
        }}
      />

      {error && <Notice tone="error">{error}</Notice>}
      <Button type="submit" className="w-full" disabled={saving}>
        {saving ? t('common.wait') : t('documents.create')}
      </Button>
    </form>
  );
}
