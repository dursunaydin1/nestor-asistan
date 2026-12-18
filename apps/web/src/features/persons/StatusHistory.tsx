// FR-PER-03: how a client's status changed over time (written by a database trigger). Online
// only; shown to the client's owner and admins, as the policy allows.
import { useEffect, useState } from 'react';
import { supabase } from '../../data/supabase.ts';
import { formatDateTime, label, t } from '../../i18n/index.ts';

type Change = { id: string; old_status: string | null; new_status: string; changed_at: string };

export function StatusHistory({ personId, version }: { personId: string; version: number }) {
  const [changes, setChanges] = useState<Change[]>([]);

  // Reloaded when the synced row changes, so a status set here appears once it reaches the server
  useEffect(() => {
    if (!navigator.onLine) return;
    let live = true;
    void supabase
      .from('person_status_history')
      .select('id, old_status, new_status, changed_at')
      .eq('person_id', personId)
      .not('old_status', 'is', null)
      .order('changed_at', { ascending: false })
      .limit(10)
      .then(({ data }) => {
        if (live) setChanges((data ?? []) as Change[]);
      });
    return () => {
      live = false;
    };
  }, [personId, version]);

  if (!changes.length) return null;
  return (
    <details className="text-sm">
      <summary className="min-h-11 cursor-pointer py-2 font-medium text-brand-800">
        {t('person.statusHistory')}
      </summary>
      <ul className="space-y-1 pb-2">
        {changes.map((change) => (
          <li key={change.id} className="flex justify-between gap-2 text-slate-700">
            <span>
              {label('clientStatuses', change.old_status ?? '')} →{' '}
              {label('clientStatuses', change.new_status)}
            </span>
            <span className="text-slate-600">{formatDateTime(change.changed_at)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
