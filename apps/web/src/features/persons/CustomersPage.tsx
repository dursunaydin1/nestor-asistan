// FR-PER: customer list with search and status filter, fully offline (IndexedDB)
import { clientStatuses, formatPhone, normalizeTr, type ClientStatus } from '@app/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { CloudUpload, Search, UserPlus, Users } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { Link } from 'react-router';
import { paths, to } from '../../app/paths.ts';
import { useMe } from '../../app/session.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Badge } from '../../components/ui.tsx';
import { db, type Person } from '../../data/db.ts';
import { label, t } from '../../i18n/index.ts';
import { useMembers, usePendingIds } from '../shared/useMembers.ts';

export function statusTone(status: ClientStatus): 'brand' | 'accent' | 'success' | 'neutral' {
  if (status === 'offer' || status === 'viewed') return 'accent';
  if (status === 'closed') return 'success';
  if (status === 'new' || status === 'searching') return 'brand';
  return 'neutral';
}

// Matches the server's search_text, so results agree online and offline
export function personMatches(person: Person, query: string): boolean {
  if (!query) return true;
  const haystack = normalizeTr(
    [person.name, person.email, person.phone1_e164, person.phone2_e164, person.source]
      .filter(Boolean)
      .join(' '),
  );
  const digits = query.replace(/\D/g, '');
  const phones = [person.phone1_e164, person.phone2_e164].filter(Boolean).join(' ');
  return (
    haystack.includes(normalizeTr(query)) ||
    (digits.length >= 3 && phones.includes(digits.replace(/^0/, '')))
  );
}

export function CustomersPage() {
  const { profile } = useMe();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<ClientStatus | ''>('');
  const deferredQuery = useDeferredValue(query.trim());
  const members = useMembers();
  const pending = usePendingIds('persons');

  const persons = useLiveQuery(
    async () =>
      (await db.persons.toArray())
        .filter((person) => !person.deleted_at && !person.anonymized_at)
        .filter((person) => !status || person.client_status === status)
        .filter((person) => personMatches(person, deferredQuery))
        .sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '')),
    [status, deferredQuery],
  );

  return (
    <>
      <PageHeader title={t('pages.customers.title')} />
      <div className="space-y-3 px-4">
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
            placeholder={t('person.searchPlaceholder')}
            className="min-h-11 w-full rounded-xl border border-slate-300 bg-white pr-3 pl-10 text-base"
          />
        </label>
        <div
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
          role="group"
          aria-label={t('person.status')}
        >
          {(['', ...clientStatuses] as const).map((value) => (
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
              {value ? label('clientStatuses', value) : t('common.all')}
            </button>
          ))}
        </div>
      </div>

      {persons && persons.length === 0 ? (
        <EmptyState
          icon={Users}
          title={t('pages.customers.emptyTitle')}
          text={t('pages.customers.emptyText')}
          action={
            <Link
              to={paths.personNew}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-800 px-5 font-semibold text-white"
            >
              <UserPlus className="size-5" aria-hidden="true" />
              {t('person.new')}
            </Link>
          }
        />
      ) : (
        <ul className="mt-3 divide-y divide-slate-200 border-y border-slate-200 bg-white">
          {(persons ?? []).map((person) => (
            <li key={person.id}>
              <Link
                to={to.person(person.id)}
                className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50"
              >
                <span
                  className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-50 font-semibold text-brand-800"
                  aria-hidden="true"
                >
                  {person.name.slice(0, 1).toLocaleUpperCase('tr-TR')}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-brand-900">{person.name}</span>
                  <span className="block truncate text-sm text-slate-600">
                    {person.phone1_e164 ? formatPhone(person.phone1_e164) : (person.email ?? '')}
                    {person.owner_id !== profile.id && members.get(person.owner_id)
                      ? ` · ${members.get(person.owner_id)?.name}`
                      : ''}
                  </span>
                </span>
                {pending.has(person.id) && (
                  <CloudUpload
                    className="size-4 text-slate-400"
                    aria-label={t('common.notSynced')}
                  />
                )}
                <Badge tone={statusTone(person.client_status)}>
                  {label('clientStatuses', person.client_status)}
                </Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
