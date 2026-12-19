// PRD §7.16: an admin sees how much of the office's plan is in use (users, listings, requests).
// Online only; the counters are kept by the server (org_usage).
import { useEffect, useState } from 'react';
import { Card } from '../../components/ui.tsx';
import { supabase } from '../../data/supabase.ts';
import { label, t } from '../../i18n/index.ts';

type Usage = { user_count: number; property_count: number; request_count: number };
type Limits = { max_users?: number; max_properties?: number; max_requests?: number };

function Meter({ name, used, max }: { name: string; used: number; max: number | undefined }) {
  const share = max ? Math.min(1, used / max) : 0;
  const full = max !== undefined && used >= max;
  return (
    <div className="space-y-1">
      <p className="flex justify-between text-sm">
        <span className="text-slate-700">{name}</span>
        <span className={`font-semibold ${full ? 'text-red-700' : 'text-slate-900'}`}>
          {max === undefined ? used : `${used} / ${max}`}
        </span>
      </p>
      {max !== undefined && (
        <div
          className="h-2 overflow-hidden rounded-full bg-slate-100"
          role="meter"
          aria-label={name}
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={used}
        >
          <div
            className={`h-full rounded-full ${full ? 'bg-red-600' : 'bg-brand-600'}`}
            style={{ width: `${share * 100}%` }}
          />
        </div>
      )}
    </div>
  );
}

export function UsageCard({ planId }: { planId: string }) {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [limits, setLimits] = useState<Limits>({});
  const [ai, setAi] = useState<{ used: number; cap: number | null } | null>(null);

  useEffect(() => {
    if (!navigator.onLine) return;
    void supabase
      .from('org_usage')
      .select('user_count, property_count, request_count')
      .maybeSingle()
      .then(({ data }) => setUsage((data as Usage | null) ?? null));
    void supabase
      .from('plans')
      .select('limits')
      .eq('id', planId)
      .maybeSingle()
      .then(({ data }) => setLimits(((data as { limits: Limits } | null)?.limits ?? {}) as Limits));
    void supabase
      .rpc('my_ai_usage')
      .single()
      .then(({ data }) => setAi((data as { used: number; cap: number | null } | null) ?? null));
  }, [planId]);

  if (!usage) return null;
  return (
    <Card className="space-y-3">
      <p className="flex items-center justify-between">
        <span className="font-semibold text-brand-900">{t('usage.title')}</span>
        <span className="text-sm text-slate-600">{label('plans', planId)}</span>
      </p>
      <Meter name={t('usage.users')} used={usage.user_count} max={limits.max_users} />
      <Meter name={t('usage.properties')} used={usage.property_count} max={limits.max_properties} />
      <Meter name={t('usage.requests')} used={usage.request_count} max={limits.max_requests} />
      {ai && <Meter name={t('ai.usage')} used={ai.used} max={ai.cap ?? undefined} />}
    </Card>
  );
}
