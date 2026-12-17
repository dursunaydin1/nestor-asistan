// FR-PER-01/02: create or edit a person. The phone is checked against the office on blur
// (online only); a colleague's client is named by the colleague only.
import {
  clientStatuses,
  formatPhone,
  personRoles,
  personSchema,
  toE164,
  type ClientStatus,
  type PersonRole,
} from '@app/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { to } from '../../app/paths.ts';
import {
  Button,
  ChipGroup,
  Notice,
  SelectInput,
  TextArea,
  TextInput,
} from '../../components/ui.tsx';
import { db, type Person } from '../../data/db.ts';
import { supabase } from '../../data/supabase.ts';
import { insertRow, updateRow } from '../../data/write.ts';
import { label, t, tf } from '../../i18n/index.ts';
import { fieldErrors, type FieldErrors } from '../shared/forms.ts';
import { PageTop } from '../shared/PageTop.tsx';

type Conflict =
  { status: 'mine'; person_id: string } | { status: 'other'; owner_name: string } | null;

export function PersonFormPage() {
  const { id } = useParams();
  const existing = useLiveQuery(() => (id ? db.persons.get(id) : undefined), [id]);
  if (id && !existing) return null;
  if (existing?.anonymized_at) {
    return (
      <>
        <PageTop title={t('person.edit')} />
        <div className="px-4">
          <Notice>{t('person.anonymizedNotice')}</Notice>
        </div>
      </>
    );
  }
  return <PersonForm key={existing?.id ?? 'new'} initial={existing} />;
}

function PersonForm({ initial }: { initial: Person | undefined }) {
  const navigate = useNavigate();
  const [values, setValues] = useState({
    name: initial?.name ?? '',
    phone1_e164: initial?.phone1_e164 ? formatPhone(initial.phone1_e164) : '',
    phone2_e164: initial?.phone2_e164 ? formatPhone(initial.phone2_e164) : '',
    email: initial?.email ?? '',
    source: initial?.source ?? '',
    notes: initial?.notes ?? '',
    roles: (initial?.roles ?? ['client']) as PersonRole[],
    client_status: (initial?.client_status ?? 'new') as ClientStatus,
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [conflict, setConflict] = useState<Conflict>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  async function checkPhone(raw: string) {
    setConflict(null);
    const e164 = toE164(raw);
    if (!e164 || !navigator.onLine || e164 === initial?.phone1_e164) return;
    const { data } = await supabase.rpc('check_phone_conflict', { p_phone: e164 });
    const result = data as Conflict | { status: 'none' } | null;
    if (result?.status === 'mine' && result.person_id !== initial?.id) setConflict(result);
    if (result?.status === 'other') setConflict(result);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = personSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setSaving(true);
    let personId = initial?.id;
    if (personId) await updateRow('persons', personId, parsed.data);
    else {
      const owner = (await db.meta.get('profile'))?.value as { id: string } | undefined;
      personId = await insertRow('persons', parsed.data, { owner_id: owner?.id });
    }
    void navigate(to.person(personId), { replace: true });
  }

  return (
    <>
      <PageTop title={initial ? t('person.edit') : t('person.new')} />
      <form onSubmit={submit} noValidate className="space-y-4 px-4 pb-6">
        <TextInput
          label={t('person.name')}
          value={values.name}
          onChange={(event) => set('name', event.target.value)}
          error={errors.name}
          autoComplete="off"
          maxLength={200}
        />
        <TextInput
          label={t('person.phone1')}
          type="tel"
          inputMode="tel"
          value={values.phone1_e164}
          onChange={(event) => set('phone1_e164', event.target.value)}
          onBlur={(event) => void checkPhone(event.target.value)}
          error={errors.phone1_e164}
          placeholder="0532 123 45 67"
        />
        {conflict?.status === 'mine' && (
          <Notice>
            {t('person.conflictMine')}{' '}
            <Link className="font-semibold underline" to={to.person(conflict.person_id)}>
              {t('person.openExisting')}
            </Link>
          </Notice>
        )}
        {conflict?.status === 'other' && (
          <Notice tone="error">{tf('person.conflictOther', { name: conflict.owner_name })}</Notice>
        )}
        <TextInput
          label={t('person.phone2')}
          type="tel"
          inputMode="tel"
          value={values.phone2_e164}
          onChange={(event) => set('phone2_e164', event.target.value)}
          error={errors.phone2_e164}
        />
        <TextInput
          label={t('person.email')}
          type="email"
          inputMode="email"
          value={values.email}
          onChange={(event) => set('email', event.target.value)}
          error={errors.email}
        />
        <ChipGroup
          label={t('person.roles')}
          options={personRoles.map((value) => ({ value, label: label('personRoles', value) }))}
          value={values.roles}
          onChange={(next) => set('roles', next)}
          error={errors.roles}
        />
        <SelectInput
          label={t('person.status')}
          value={values.client_status}
          options={clientStatuses.map((value) => ({
            value,
            label: label('clientStatuses', value),
          }))}
          onChange={(event) => set('client_status', event.target.value as ClientStatus)}
        />
        <TextInput
          label={t('person.source')}
          hint={t('person.sourceHint')}
          value={values.source}
          onChange={(event) => set('source', event.target.value)}
          error={errors.source}
          maxLength={100}
        />
        <TextArea
          label={t('person.notes')}
          value={values.notes}
          onChange={(event) => set('notes', event.target.value)}
          error={errors.notes}
        />
        <div className="flex gap-3 pt-2">
          <Button variant="secondary" className="flex-1" onClick={() => void navigate(-1)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" className="flex-1" disabled={saving}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </>
  );
}
