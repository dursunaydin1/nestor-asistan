// Header indicator: offline, waiting writes, writes that need attention (ADR-0001: the user must
// know when something has not reached the office yet)
import { useLiveQuery } from 'dexie-react-hooks';
import { CloudOff, RefreshCw, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { db, getMeta } from '../data/db.ts';
import type { SyncReport } from '../data/sync.ts';
import { t } from '../i18n/index.ts';
import { paths } from './paths.ts';

export function SyncBadge() {
  const counts = useLiveQuery(async () => ({
    waiting: await db.outbox.where('status').anyOf('pending', 'sending').count(),
    attention: await db.outbox.where('status').equals('attention').count(),
  }));
  const last = useLiveQuery(() => getMeta<SyncReport>('lastSync'));

  let content: { icon: typeof CloudOff; label: string; tone: string } | null = null;
  if (counts && counts.attention > 0) {
    content = {
      icon: TriangleAlert,
      label: t('sync.attention').replace('{n}', String(counts.attention)),
      tone: 'bg-red-600',
    };
  } else if (last?.outcome === 'offline') {
    content = { icon: CloudOff, label: t('sync.offline'), tone: 'bg-brand-600' };
  } else if (counts && counts.waiting > 0) {
    content = {
      icon: RefreshCw,
      label: t('sync.waiting').replace('{n}', String(counts.waiting)),
      tone: 'bg-brand-600',
    };
  }
  if (!content) return null;
  const Icon = content.icon;
  return (
    <Link
      to={paths.sync}
      className={`ml-auto inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold ${content.tone}`}
    >
      <Icon className="size-4" aria-hidden="true" />
      {content.label}
    </Link>
  );
}
