// FR-PROP-13: the agent (or an admin) sees colleagues' open change requests on a listing and
// closes each as done or not needed. Online only, like the requests themselves.
import { useCallback, useEffect, useState } from 'react';
import { Button, Card } from '../../components/ui.tsx';
import { supabase } from '../../data/supabase.ts';
import { formatDateTime, t } from '../../i18n/index.ts';
import { Section } from '../shared/PageTop.tsx';
import { useMembers } from '../shared/useMembers.ts';

type ChangeRequest = { id: string; note: string; requested_by: string; created_at: string };

export function ChangeRequestsSection({ propertyId }: { propertyId: string }) {
  const members = useMembers();
  const [open, setOpen] = useState<ChangeRequest[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!navigator.onLine) return;
    const { data } = await supabase
      .from('property_change_requests')
      .select('id, note, requested_by, created_at')
      .eq('property_id', propertyId)
      .eq('status', 'open')
      .order('created_at');
    setOpen((data ?? []) as ChangeRequest[]);
  }, [propertyId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function close(id: string, status: 'done' | 'dismissed') {
    setBusy(id);
    await supabase.from('property_change_requests').update({ status }).eq('id', id);
    setBusy(null);
    await load();
  }

  if (!open.length) return null;
  return (
    <Section title={t('changeRequests.title')}>
      {open.map((request) => (
        <Card key={request.id} className="space-y-2">
          <p className="text-sm whitespace-pre-wrap text-slate-900">{request.note}</p>
          <p className="text-xs text-slate-600">
            {members.get(request.requested_by)?.name ?? t('notifications.aColleague')} ·{' '}
            {formatDateTime(request.created_at)}
          </p>
          <div className="flex gap-2">
            <Button
              className="flex-1"
              disabled={busy === request.id}
              onClick={() => void close(request.id, 'done')}
            >
              {t('changeRequests.done')}
            </Button>
            <Button
              variant="secondary"
              className="flex-1"
              disabled={busy === request.id}
              onClick={() => void close(request.id, 'dismissed')}
            >
              {t('changeRequests.dismiss')}
            </Button>
          </div>
        </Card>
      ))}
    </Section>
  );
}
