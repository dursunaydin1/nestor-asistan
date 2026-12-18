// FR-PROP: a listing's price and status changes over time, newest first. Online only: the
// history is written by database triggers and is not kept on the device.
import { useEffect, useState } from 'react';
import { Card } from '../../components/ui.tsx';
import { supabase } from '../../data/supabase.ts';
import { formatDateTime, formatMoney, label, t, tf } from '../../i18n/index.ts';
import { Section } from '../shared/PageTop.tsx';
import { useMembers } from '../shared/useMembers.ts';

type Change = { id: string; at: string; by: string | null; text: string };

export function HistorySection({ propertyId }: { propertyId: string }) {
  const members = useMembers();
  const [changes, setChanges] = useState<Change[] | null>(null);

  useEffect(() => {
    if (!navigator.onLine) return;
    let live = true;
    void Promise.all([
      supabase
        .from('property_price_history')
        .select('id, price_kind, old_price, new_price, changed_by, changed_at')
        .eq('property_id', propertyId)
        .order('changed_at', { ascending: false })
        .limit(20),
      supabase
        .from('property_status_history')
        .select('id, old_status, new_status, changed_by, changed_at')
        .eq('property_id', propertyId)
        .order('changed_at', { ascending: false })
        .limit(20),
    ]).then(([prices, statuses]) => {
      if (!live) return;
      const priceRows = (prices.data ?? []) as {
        id: string;
        price_kind: 'sale' | 'rent' | 'transfer';
        old_price: number | null;
        new_price: number | null;
        changed_by: string | null;
        changed_at: string;
      }[];
      const statusRows = (statuses.data ?? []) as {
        id: string;
        old_status: string | null;
        new_status: string;
        changed_by: string | null;
        changed_at: string;
      }[];
      setChanges(
        [
          ...priceRows.map((row) => ({
            id: row.id,
            at: row.changed_at,
            by: row.changed_by,
            text: tf('history.price', {
              kind: t(`history.priceKinds.${row.price_kind}`),
              from: formatMoney(row.old_price),
              to: formatMoney(row.new_price),
            }),
          })),
          ...statusRows
            // The first status is the listing being created, shown elsewhere
            .filter((row) => row.old_status !== null)
            .map((row) => ({
              id: row.id,
              at: row.changed_at,
              by: row.changed_by,
              text: tf('history.status', {
                from: label('propertyStatuses', row.old_status ?? ''),
                to: label('propertyStatuses', row.new_status),
              }),
            })),
        ].sort((a, b) => b.at.localeCompare(a.at)),
      );
    });
    return () => {
      live = false;
    };
  }, [propertyId]);

  if (!changes?.length) return null;
  return (
    <Section title={t('history.title')}>
      <Card className="divide-y divide-slate-100 p-0">
        {changes.map((change) => (
          <div key={change.id} className="space-y-0.5 px-4 py-3 text-sm">
            <p className="text-slate-900">{change.text}</p>
            <p className="text-xs text-slate-600">
              {formatDateTime(change.at)}
              {change.by && members.get(change.by) && ` · ${members.get(change.by)?.name}`}
            </p>
          </div>
        ))}
      </Card>
    </Section>
  );
}
