// What has not reached the office yet, and what the server refused (ADR-0001)
import { useLiveQuery } from 'dexie-react-hooks';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, Notice } from '../../components/ui.tsx';
import { db, getMeta, type OutboxEntry } from '../../data/db.ts';
import { syncNow, type SyncReport } from '../../data/sync.ts';
import { discardWrite } from '../../data/write.ts';
import { formatDateTime, label, t } from '../../i18n/index.ts';
import { PageTop, Section } from '../shared/PageTop.tsx';

function EntryRow({ entry }: { entry: OutboxEntry }) {
  const name = (entry.values.name ?? entry.values.title ?? entry.values.note ?? '') as string;
  return (
    <li className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3 text-sm">
      <p className="flex items-center justify-between gap-2">
        <span className="font-semibold text-brand-900">
          {label('sync.tables', entry.table)}
          {name ? ` · ${name}` : ''}
        </span>
        <span className="text-slate-500">{formatDateTime(entry.queuedAt)}</span>
      </p>
      {entry.status === 'attention' && (
        <>
          <p className="text-red-800">{label('sync.problems', entry.problem ?? 'unknown')}</p>
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => entry.seq !== undefined && void discardWrite(entry.seq)}
          >
            {t('sync.discard')}
          </Button>
        </>
      )}
    </li>
  );
}

export function SyncPage() {
  const [busy, setBusy] = useState(false);
  const last = useLiveQuery(() => getMeta<SyncReport>('lastSync'));
  const entries = useLiveQuery(() => db.outbox.orderBy('seq').toArray(), []);
  const attention = (entries ?? []).filter((e) => e.status === 'attention');
  const waiting = (entries ?? []).filter((e) => e.status !== 'attention');

  return (
    <>
      <PageTop title={t('sync.title')} />
      <div className="space-y-3 px-4">
        <Card className="flex items-center justify-between gap-3">
          <span className="text-sm">
            <span className="block text-slate-600">{t('sync.lastSync')}</span>
            <span className="font-semibold text-brand-900">
              {last ? formatDateTime(last.at) : t('sync.never')}
            </span>
          </span>
          {last?.outcome === 'offline' && <Badge>{t('sync.offline')}</Badge>}
        </Card>
        <Button
          icon={RefreshCw}
          className="w-full"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void syncNow().finally(() => setBusy(false));
          }}
        >
          {busy ? t('common.wait') : t('sync.syncNow')}
        </Button>
        {entries?.length === 0 && <Notice>{t('sync.allSent')}</Notice>}
      </div>
      {attention.length > 0 && (
        <Section title={t('sync.attentionTitle')}>
          <ul className="space-y-2">
            {attention.map((e) => (
              <EntryRow key={e.seq} entry={e} />
            ))}
          </ul>
        </Section>
      )}
      {waiting.length > 0 && (
        <Section title={t('sync.pendingTitle')}>
          <ul className="space-y-2">
            {waiting.map((e) => (
              <EntryRow key={e.seq} entry={e} />
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
