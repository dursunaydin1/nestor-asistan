// Pick one of the user's persons (for a new request or contact note from the create menu)
import { formatPhone } from '@app/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { Search, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { paths } from '../../app/paths.ts';
import { db } from '../../data/db.ts';
import { t } from '../../i18n/index.ts';
import { personMatches } from '../persons/CustomersPage.tsx';

export function PersonPicker({ onPick }: { onPick: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const persons = useLiveQuery(
    async () =>
      (await db.persons.toArray())
        .filter((p) => !p.deleted_at && !p.anonymized_at && personMatches(p, query.trim()))
        .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
        .slice(0, 50),
    [query],
  );
  return (
    <div className="space-y-3">
      <label className="relative block">
        <span className="sr-only">{t('common.search')}</span>
        <Search
          className="pointer-events-none absolute top-3 left-3 size-5 text-slate-400"
          aria-hidden="true"
        />
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('person.searchPlaceholder')}
          className="min-h-11 w-full rounded-xl border border-slate-300 bg-white pr-3 pl-10 text-base"
        />
      </label>
      <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
        {(persons ?? []).map((person) => (
          <li key={person.id}>
            <button
              type="button"
              onClick={() => onPick(person.id)}
              className="flex min-h-12 w-full flex-col items-start px-4 py-2 text-left hover:bg-slate-50"
            >
              <span className="font-semibold text-brand-900">{person.name}</span>
              {person.phone1_e164 && (
                <span className="text-sm text-slate-600">{formatPhone(person.phone1_e164)}</span>
              )}
            </button>
          </li>
        ))}
        <li>
          <Link
            to={paths.personNew}
            className="flex min-h-12 items-center gap-2 px-4 font-semibold text-brand-800"
          >
            <UserPlus className="size-5" aria-hidden="true" />
            {t('person.new')}
          </Link>
        </li>
      </ul>
    </div>
  );
}
