// FR-PER-03/04: one person with status, contact log, reminders and requests
import {
  clientStatuses,
  contactChannels,
  contactLogSchema,
  formatPhone,
  reminderKinds,
  reminderSchema,
  type ClientStatus,
  type ContactChannel,
  type ReminderKind,
} from '@app/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { FileSignature, MessageCircle, Pencil, Phone, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { to } from '../../app/paths.ts';
import { useMe } from '../../app/session.tsx';
import {
  Badge,
  Button,
  Card,
  Notice,
  SelectInput,
  TextArea,
  TextInput,
} from '../../components/ui.tsx';
import { db, type Person } from '../../data/db.ts';
import { deleteRow, insertRow, updateRow } from '../../data/write.ts';
import { formatDate, formatDateTime, formatMoney, label, t } from '../../i18n/index.ts';
import { fieldErrors, type FieldErrors } from '../shared/forms.ts';
import { AiDraft } from '../ai/AiDraft.tsx';
import { notesFacts } from '../ai/facts.ts';
import { PageTop, Section } from '../shared/PageTop.tsx';
import { StatusHistory } from './StatusHistory.tsx';
import { useMembers } from '../shared/useMembers.ts';

export function todayIso(offsetDays = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function PersonDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { profile } = useMe();
  const members = useMembers();
  const person = useLiveQuery(() => db.persons.get(id), [id]);
  if (!person) return null;
  // FR-PER-06: an anonymised person is kept for statistics only and cannot be changed
  if (person.anonymized_at) {
    return (
      <>
        <PageTop title={t('person.anonymized')} />
        <div className="px-4">
          <Notice>{t('person.anonymizedNotice')}</Notice>
        </div>
      </>
    );
  }

  const whatsapp = person.phone1_e164?.replace('+', '');
  async function remove() {
    if (!window.confirm(t('common.confirmDelete'))) return;
    await deleteRow('persons', id);
    void navigate(-1);
  }

  return (
    <>
      <PageTop
        title={person.anonymized_at ? t('person.anonymized') : person.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {person.roles.map((role) => (
              <Badge key={role}>{label('personRoles', role)}</Badge>
            ))}
            {person.owner_id !== profile.id && (
              <span>
                {t('person.owner')}: {members.get(person.owner_id)?.name ?? '—'}
              </span>
            )}
          </span>
        }
        action={
          <Link
            to={to.personEdit(id)}
            aria-label={t('common.edit')}
            className="flex size-11 items-center justify-center rounded-full text-brand-800 hover:bg-brand-50"
          >
            <Pencil className="size-5" aria-hidden="true" />
          </Link>
        }
      />

      <div className="space-y-3 px-4">
        {person.phone1_e164 && (
          <div className="grid grid-cols-2 gap-3">
            <a
              href={`tel:${person.phone1_e164}`}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-800 font-semibold text-white"
            >
              <Phone className="size-5" aria-hidden="true" />
              {t('person.call')}
            </a>
            <a
              href={`https://wa.me/${whatsapp}`}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 font-semibold text-white"
            >
              <MessageCircle className="size-5" aria-hidden="true" />
              {t('person.whatsapp')}
            </a>
          </div>
        )}
        <Card className="space-y-2 text-sm">
          {person.phone1_e164 && <p>{formatPhone(person.phone1_e164)}</p>}
          {person.phone2_e164 && <p>{formatPhone(person.phone2_e164)}</p>}
          {person.email && <p>{person.email}</p>}
          {person.source && (
            <p className="text-slate-600">
              {t('person.source')}: {person.source}
            </p>
          )}
          {person.notes && <p className="whitespace-pre-wrap text-slate-700">{person.notes}</p>}
        </Card>
        <SelectInput
          label={t('person.status')}
          value={person.client_status}
          options={clientStatuses.map((value) => ({
            value,
            label: label('clientStatuses', value),
          }))}
          onChange={(event) =>
            void updateRow('persons', id, { client_status: event.target.value as ClientStatus })
          }
        />
        <StatusHistory personId={id} version={person.version} />
      </div>

      <PersonRequests person={person} />
      <ContactLogSection person={person} />
      <DocumentsSection personId={id} />
      <RemindersSection personId={id} ownerId={person.owner_id} />

      <div className="px-4 pt-8">
        <Button
          variant="secondary"
          icon={Trash2}
          className="w-full text-red-700"
          onClick={() => void remove()}
        >
          {t('common.delete')}
        </Button>
      </div>
    </>
  );
}

function PersonRequests({ person }: { person: Person }) {
  const requests = useLiveQuery(
    async () =>
      (await db.requests.where('person_id').equals(person.id).toArray()).filter(
        (r) => !r.deleted_at,
      ),
    [person.id],
  );
  return (
    <Section
      title={t('person.requests')}
      action={
        <Link
          to={to.requestFor(person.id)}
          className="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-800"
        >
          <Plus className="size-5" aria-hidden="true" />
          {t('person.addRequest')}
        </Link>
      }
    >
      {requests?.length === 0 && <p className="text-sm text-slate-600">{t('person.noRequests')}</p>}
      <ul className="space-y-2">
        {(requests ?? []).map((request) => (
          <li key={request.id}>
            <Link
              to={to.request(request.id)}
              className="block rounded-2xl border border-slate-200 bg-white p-4 hover:border-brand-200"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-semibold text-brand-900">
                  {label('propertyKinds', request.kind)} ·{' '}
                  {request.transactions.map((tr) => label('transactions', tr)).join(', ')}
                </span>
                <Badge tone={request.status === 'active' ? 'brand' : 'neutral'}>
                  {label('requestStatuses', request.status)}
                </Badge>
              </span>
              <span className="mt-1 block text-sm text-slate-600">
                {request.budget_max ? `≤ ${formatMoney(request.budget_max)}` : ''}
                {request.rooms?.length ? ` · ${request.rooms.join(', ')}` : ''}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function DocumentsSection({ personId }: { personId: string }) {
  const documents = useLiveQuery(
    async () =>
      (await db.documents.where('person_id').equals(personId).toArray())
        .filter((document) => !document.deleted_at)
        .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '')),
    [personId],
  );
  return (
    <Section title={t('documents.title')}>
      <div className="grid grid-cols-2 gap-2">
        <Link
          to={to.documentFor(personId, 'viewing')}
          className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-center text-sm font-semibold text-brand-900"
        >
          <FileSignature className="size-5 shrink-0" aria-hidden="true" />
          {t('documents.newViewing')}
        </Link>
        <Link
          to={to.documentFor(personId, 'authorization')}
          className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-center text-sm font-semibold text-brand-900"
        >
          <FileSignature className="size-5 shrink-0" aria-hidden="true" />
          {t('documents.newAuthorization')}
        </Link>
      </div>
      <ul className="space-y-2">
        {(documents ?? []).map((document) => (
          <li key={document.id}>
            <Link
              to={to.document(document.id)}
              className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4 text-sm"
            >
              <span className="font-semibold text-brand-900">
                {label('documentKinds', document.kind)}
              </span>
              <span className="text-slate-600">
                {formatDate(document.created_at)} ·{' '}
                {document.signed_at ? t('documents.signedBadge') : t('documents.unsigned')}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function ContactLogSection({ person }: { person: Person }) {
  const personId = person.id;
  const [open, setOpen] = useState(false);
  const entries = useLiveQuery(
    async () =>
      (await db.contact_log.where('person_id').equals(personId).toArray())
        .filter((entry) => !entry.deleted_at)
        .sort((a, b) => b.contacted_at.localeCompare(a.contacted_at)),
    [personId],
  );
  return (
    <Section
      title={t('person.contacts')}
      action={
        !open && (
          <Button variant="ghost" icon={Plus} onClick={() => setOpen(true)}>
            {t('person.addContact')}
          </Button>
        )
      }
    >
      {open && <ContactForm personId={personId} onDone={() => setOpen(false)} />}
      {entries?.length === 0 && !open && (
        <p className="text-sm text-slate-600">{t('person.noContacts')}</p>
      )}
      <ul className="space-y-2">
        {entries?.some((entry) => entry.note) && (
          <li>
            <AiDraft
              kind="summary"
              start={t('ai.summary')}
              buildFacts={async () =>
                notesFacts({
                  status: person.client_status,
                  notes: person.notes,
                  requests: (
                    await db.requests.where('person_id').equals(personId).toArray()
                  ).filter((request) => !request.deleted_at),
                  contacts: entries,
                })
              }
            />
          </li>
        )}
        {(entries ?? []).map((entry) => (
          <li key={entry.id} className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
            <p className="flex justify-between gap-2 text-slate-600">
              <span className="font-semibold text-brand-900">
                {label('channels', entry.channel)}
              </span>
              <span>{formatDateTime(entry.contacted_at)}</span>
            </p>
            {entry.note && <p className="mt-1 whitespace-pre-wrap text-slate-800">{entry.note}</p>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function ContactForm({ personId, onDone }: { personId: string; onDone: () => void }) {
  const [channel, setChannel] = useState<ContactChannel>('phone');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = contactLogSchema.safeParse({
      person_id: personId,
      channel,
      note,
      contacted_at: new Date().toISOString(),
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    await insertRow('contact_log', parsed.data);
    onDone();
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="space-y-3 rounded-2xl border border-brand-200 bg-brand-50/50 p-4"
    >
      <SelectInput
        label={t('person.channel')}
        value={channel}
        options={contactChannels.map((value) => ({ value, label: label('channels', value) }))}
        onChange={(event) => setChannel(event.target.value as ContactChannel)}
      />
      <TextArea
        label={t('person.note')}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        error={errors.note}
      />
      <div className="flex gap-3">
        <Button variant="secondary" className="flex-1" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" className="flex-1">
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}

function RemindersSection({ personId, ownerId }: { personId: string; ownerId: string }) {
  const [open, setOpen] = useState(false);
  const reminders = useLiveQuery(
    async () =>
      (await db.reminders.where('person_id').equals(personId).toArray())
        .filter((reminder) => !reminder.deleted_at && !reminder.done_at)
        .sort((a, b) => a.due_date.localeCompare(b.due_date)),
    [personId],
  );
  return (
    <Section
      title={t('person.reminders')}
      action={
        !open && (
          <Button variant="ghost" icon={Plus} onClick={() => setOpen(true)}>
            {t('person.addReminder')}
          </Button>
        )
      }
    >
      {open && (
        <ReminderForm
          target={{ person_id: personId }}
          assignee={ownerId}
          onDone={() => setOpen(false)}
        />
      )}
      {reminders?.length === 0 && !open && (
        <p className="text-sm text-slate-600">{t('person.noReminders')}</p>
      )}
      <ul className="space-y-2">
        {(reminders ?? []).map((reminder) => (
          <li
            key={reminder.id}
            className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm"
          >
            <input
              type="checkbox"
              className="size-6 accent-brand-800"
              aria-label={t('today.markDone')}
              onChange={() =>
                void updateRow('reminders', reminder.id, { done_at: new Date().toISOString() })
              }
            />
            <span className="flex-1">
              <span className="block font-semibold text-brand-900">
                {label('reminderKinds', reminder.kind)}
              </span>
              {reminder.note && <span className="block text-slate-700">{reminder.note}</span>}
            </span>
            <Badge tone={reminder.due_date < todayIso() ? 'danger' : 'neutral'}>
              {formatDate(reminder.due_date)}
            </Badge>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function ReminderForm({
  target,
  assignee,
  onDone,
}: {
  target: { person_id?: string; property_id?: string };
  assignee?: string;
  onDone: () => void;
}) {
  const [kind, setKind] = useState<ReminderKind>('follow_up');
  const [due, setDue] = useState(todayIso(1));
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = reminderSchema.safeParse({ ...target, kind, due_date: due, note });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    const me = (await db.meta.get('profile'))?.value as { id: string };
    // A reminder about a colleague's client goes to that colleague (rule 3)
    await insertRow('reminders', { ...parsed.data, user_id: assignee ?? me.id });
    onDone();
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="space-y-3 rounded-2xl border border-brand-200 bg-brand-50/50 p-4"
    >
      <div className="grid grid-cols-2 gap-3">
        <SelectInput
          label={t('person.kind')}
          value={kind}
          options={reminderKinds.map((value) => ({ value, label: label('reminderKinds', value) }))}
          onChange={(event) => setKind(event.target.value as ReminderKind)}
        />
        <TextInput
          label={t('person.dueDate')}
          type="date"
          value={due}
          min={todayIso()}
          onChange={(event) => setDue(event.target.value)}
          error={errors.due_date}
        />
      </div>
      <TextInput
        label={t('person.note')}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        error={errors.note}
        maxLength={2000}
      />
      <div className="flex gap-3">
        <Button variant="secondary" className="flex-1" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" className="flex-1">
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}
