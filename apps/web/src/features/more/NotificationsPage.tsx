// FR-NOTIF-01: in-app notifications. Online only: they are created on the server and are never
// stored on the device, so nothing about a colleague's work stays behind on a shared phone.
import { useLiveQuery } from 'dexie-react-hooks';
import { Bell } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { to } from '../../app/paths.ts';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Badge, Notice } from '../../components/ui.tsx';
import { db } from '../../data/db.ts';
import { supabase } from '../../data/supabase.ts';
import { formatDateTime, t, tf } from '../../i18n/index.ts';
import { PageTop } from '../shared/PageTop.tsx';
import { useMembers } from '../shared/useMembers.ts';

export type AppNotification = {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
};

const pageSize = 50;

// Unread count for the More menu badge; null while unknown (offline, not loaded yet)
export async function unreadNotifications(): Promise<number | null> {
  if (!navigator.onLine) return null;
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .is('read_at', null);
  return error ? null : (count ?? 0);
}

function text(id: unknown): string | null {
  return typeof id === 'string' ? id : null;
}

function NotificationRow({ item }: { item: AppNotification }) {
  const members = useMembers();
  const propertyId = text(item.payload.property_id);
  const requestId = text(item.payload.request_id);
  const property = useLiveQuery(
    () => (propertyId ? db.properties.get(propertyId) : undefined),
    [propertyId],
  );
  const request = useLiveQuery(
    () => (requestId ? db.requests.get(requestId) : undefined),
    [requestId],
  );
  const person = useLiveQuery(
    () => (request?.person_id ? db.persons.get(request.person_id) : undefined),
    [request?.person_id],
  );
  const propertyName = property
    ? property.title || (property.code ? `#${property.code}` : t('notifications.aProperty'))
    : t('notifications.aProperty');

  let message: string;
  let href: string | null = null;
  switch (item.kind) {
    case 'match':
      message = tf('notifications.match', {
        property: propertyName,
        person: person?.name ?? t('notifications.aClient'),
      });
      href = requestId ? to.request(requestId) : null;
      break;
    case 'property_match':
      message = tf('notifications.propertyMatch', { property: propertyName });
      href = propertyId ? to.property(propertyId) : null;
      break;
    case 'change_request': {
      const by = members.get(text(item.payload.requested_by) ?? '');
      message = tf('notifications.changeRequest', {
        by: by?.name ?? t('notifications.aColleague'),
        property: propertyName,
      });
      href = propertyId ? to.property(propertyId) : null;
      break;
    }
    case 'phone_conflict': {
      const owner = members.get(text(item.payload.owner_id) ?? '');
      const by = members.get(text(item.payload.requested_by) ?? '');
      message = tf('notifications.phoneConflict', {
        by: by?.name ?? t('notifications.aColleague'),
        owner: owner?.name ?? t('notifications.aColleague'),
      });
      break;
    }
    default:
      message = t('notifications.other');
  }

  const body = (
    <>
      <span className="block font-medium text-brand-900">{message}</span>
      <span className="mt-1 flex items-center gap-2 text-xs text-slate-600">
        {formatDateTime(item.created_at)}
        {!item.read_at && <Badge tone="accent">{t('notifications.new')}</Badge>}
      </span>
    </>
  );
  return (
    <li>
      {href ? (
        <Link to={href} className="block p-4 hover:bg-slate-50">
          {body}
        </Link>
      ) : (
        <div className="p-4">{body}</div>
      )}
    </li>
  );
}

export function NotificationsPage() {
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      if (!navigator.onLine) {
        setFailed(true);
        return;
      }
      const { data, error } = await supabase
        .from('notifications')
        .select('id, kind, payload, read_at, created_at')
        .order('created_at', { ascending: false })
        .limit(pageSize);
      if (!live) return;
      if (error) {
        setFailed(true);
        return;
      }
      setItems(data as AppNotification[]);
      // Opening the list reads what it shows (not older ones past the page, nor ones that
      // arrived meanwhile); the "new" marks stay until the next visit
      const unread = data.filter((item) => !item.read_at).map((item) => item.id);
      if (unread.length) {
        await supabase
          .from('notifications')
          .update({ read_at: new Date().toISOString() })
          .in('id', unread)
          .is('read_at', null);
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  return (
    <>
      <PageTop title={t('notifications.title')} />
      {failed && (
        <div className="px-4">
          <Notice tone="error">{t('notifications.offline')}</Notice>
        </div>
      )}
      {items && items.length === 0 && (
        <EmptyState
          icon={Bell}
          title={t('notifications.emptyTitle')}
          text={t('notifications.emptyText')}
        />
      )}
      {items && items.length > 0 && (
        <ul className="mx-4 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {items.map((item) => (
            <NotificationRow key={item.id} item={item} />
          ))}
        </ul>
      )}
    </>
  );
}
