// FR-TODAY-01: what needs doing now: overdue and due reminders, new matches, stale listings
import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarCheck, Clock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { to } from '../../app/paths.ts';
import { useMe } from '../../app/session.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { InstallCard } from '../install/InstallCard.tsx';
import { Badge } from '../../components/ui.tsx';
import { db, type Reminder } from '../../data/db.ts';
import { updateRow } from '../../data/write.ts';
import { formatDate, label, t, tf } from '../../i18n/index.ts';
import { todayIso } from '../persons/PersonDetailPage.tsx';
import { PropertyCard } from '../properties/PropertyCard.tsx';
import { Section } from '../shared/PageTop.tsx';

const staleMs = 30 * 24 * 60 * 60 * 1000;
const newMatchMs = 7 * 24 * 60 * 60 * 1000;

// The date the screen is about, moved on at midnight and when the app comes back to the front,
// so a page left open overnight does not keep showing yesterday
function useToday(): string {
  const [today, setToday] = useState(todayIso);
  useEffect(() => {
    const refresh = () => setToday(todayIso());
    const midnight = new Date();
    midnight.setHours(24, 0, 1, 0);
    const timer = window.setTimeout(refresh, midnight.getTime() - Date.now());
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [today]);
  return today;
}

function ReminderRow({ reminder }: { reminder: Reminder }) {
  const person = useLiveQuery(
    () => (reminder.person_id ? db.persons.get(reminder.person_id) : undefined),
    [reminder.person_id],
  );
  const property = useLiveQuery(
    () => (reminder.property_id ? db.properties.get(reminder.property_id) : undefined),
    [reminder.property_id],
  );
  const overdue = reminder.due_date < todayIso();
  const target = person
    ? { href: to.person(person.id), text: person.name }
    : property
      ? {
          href: to.property(property.id),
          text: property.title || (property.code ? `#${property.code}` : ''),
        }
      : null;
  return (
    <li className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3">
      <input
        type="checkbox"
        className="size-6 shrink-0 accent-brand-800"
        aria-label={`${t('today.markDone')}: ${target?.text ?? label('reminderKinds', reminder.kind)}`}
        onChange={() =>
          void updateRow('reminders', reminder.id, { done_at: new Date().toISOString() })
        }
      />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-brand-900">
          {label('reminderKinds', reminder.kind)}
          {target && (
            <>
              {' · '}
              <Link to={target.href} className="underline">
                {target.text}
              </Link>
            </>
          )}
        </span>
        {reminder.note && (
          <span className="block truncate text-sm text-slate-700">{reminder.note}</span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <Badge tone={overdue ? 'danger' : 'neutral'}>{formatDate(reminder.due_date)}</Badge>
        <button
          type="button"
          onClick={() => void updateRow('reminders', reminder.id, { due_date: todayIso(1) })}
          className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-brand-800"
        >
          <Clock className="size-3.5" aria-hidden="true" />
          {t('today.snooze')}
        </button>
      </span>
    </li>
  );
}

export function TodayPage() {
  const { profile } = useMe();
  const today = useToday();
  const data = useLiveQuery(async () => {
    const reminders = (await db.reminders.where('user_id').equals(profile.id).toArray())
      .filter((r) => !r.deleted_at && !r.done_at)
      .sort((a, b) => a.due_date.localeCompare(b.due_date));
    const myRequests = new Set(
      (await db.requests.where('owner_id').equals(profile.id).toArray())
        .filter((r) => !r.deleted_at)
        .map((r) => r.id),
    );
    const matches = (await db.matches.where('status').equals('suggested').toArray()).filter(
      (m) =>
        !m.invalid_at &&
        myRequests.has(m.request_id) &&
        Date.now() - Date.parse(m.created_at ?? '') < newMatchMs,
    );
    const stale = (await db.properties.where('agent_id').equals(profile.id).toArray()).filter(
      (p) =>
        !p.deleted_at &&
        p.status === 'active' &&
        p.last_checked_at &&
        Date.now() - Date.parse(p.last_checked_at) > staleMs,
    );
    return {
      overdue: reminders.filter((r) => r.due_date < today),
      due: reminders.filter((r) => r.due_date === today),
      upcoming: reminders.filter((r) => r.due_date > today).slice(0, 10),
      matches,
      stale,
    };
  }, [profile.id, today]);

  const empty =
    data &&
    !data.overdue.length &&
    !data.due.length &&
    !data.upcoming.length &&
    !data.matches.length &&
    !data.stale.length;

  return (
    <>
      <PageHeader title={t('pages.today.title')} />
      <p className="px-4 text-slate-600">
        {tf('today.greeting', { name: profile.name.split(' ')[0] ?? profile.name })}
      </p>
      <div className="px-4 pt-3">
        <InstallCard dismissible />
      </div>
      {empty && (
        <EmptyState
          icon={CalendarCheck}
          title={t('pages.today.emptyTitle')}
          text={t('pages.today.emptyText')}
        />
      )}
      {data && data.overdue.length > 0 && (
        <Section title={t('today.overdue')}>
          <ul className="space-y-2">
            {data.overdue.map((r) => (
              <ReminderRow key={r.id} reminder={r} />
            ))}
          </ul>
        </Section>
      )}
      {data && data.due.length > 0 && (
        <Section title={t('today.due')}>
          <ul className="space-y-2">
            {data.due.map((r) => (
              <ReminderRow key={r.id} reminder={r} />
            ))}
          </ul>
        </Section>
      )}
      {data && data.matches.length > 0 && (
        <Section title={t('today.newMatches')}>
          <ul className="space-y-2">
            {data.matches.map((match) => (
              <li key={match.id}>
                <Link
                  to={to.request(match.request_id)}
                  className="flex items-center justify-between rounded-2xl border border-accent-200 bg-accent-50 p-3 font-semibold text-brand-900"
                >
                  <MatchLabel requestId={match.request_id} />
                  <Badge tone="accent">{tf('request.score', { n: match.score })}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {data && data.upcoming.length > 0 && (
        <Section title={t('today.upcoming')}>
          <ul className="space-y-2">
            {data.upcoming.map((r) => (
              <ReminderRow key={r.id} reminder={r} />
            ))}
          </ul>
        </Section>
      )}
      {data && data.stale.length > 0 && (
        <Section title={t('today.stale')}>
          <ul className="space-y-3">
            {data.stale.map((p) => (
              <li key={p.id}>
                <PropertyCard property={p} />
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

function MatchLabel({ requestId }: { requestId: string }) {
  const name = useLiveQuery(async () => {
    const request = await db.requests.get(requestId);
    return request ? (await db.persons.get(request.person_id))?.name : undefined;
  }, [requestId]);
  return <span>{name ?? '—'}</span>;
}
