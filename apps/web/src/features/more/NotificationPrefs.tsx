// FR-NOTIF-02: how notifications reach the user outside the app. In-app is always on; each
// change is saved at once. The server routes every new notification by these choices.
import { useEffect, useState } from 'react';
import { Card, Notice } from '../../components/ui.tsx';
import { supabase } from '../../data/supabase.ts';
import { t } from '../../i18n/index.ts';

type Prefs = { push?: boolean; email?: boolean; muted?: string[] };

const kinds = ['match', 'property_match', 'change_request', 'phone_conflict'] as const;

function Toggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center justify-between gap-3 text-sm text-slate-800">
      <span>{label}</span>
      <input
        type="checkbox"
        className="size-5 accent-brand-700"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

export function NotificationPrefs({ userId }: { userId: string }) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!navigator.onLine) return;
    void supabase
      .from('profiles')
      .select('notification_prefs')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setPrefs((data as { notification_prefs: Prefs }).notification_prefs ?? {});
      });
  }, [userId]);

  async function save(next: Prefs) {
    const before = prefs;
    setPrefs(next);
    setFailed(false);
    const { error } = await supabase
      .from('profiles')
      .update({ notification_prefs: next })
      .eq('id', userId);
    if (error) {
      setPrefs(before);
      setFailed(true);
    }
  }

  if (!prefs) return null;
  const push = prefs.push !== false;
  const email = prefs.email === true;
  const muted = new Set(prefs.muted ?? []);
  return (
    <section className="space-y-2 pt-6">
      <h2 className="text-lg font-semibold text-brand-900">{t('notificationPrefs.title')}</h2>
      <p className="text-sm text-slate-600">{t('notificationPrefs.hint')}</p>
      <Card className="divide-y divide-slate-100 py-1">
        <Toggle
          label={t('notificationPrefs.push')}
          checked={push}
          onChange={(value) => void save({ ...prefs, push: value })}
        />
        <Toggle
          label={t('notificationPrefs.email')}
          checked={email}
          onChange={(value) => void save({ ...prefs, email: value })}
        />
      </Card>
      <Card className="divide-y divide-slate-100 py-1">
        <p className="py-2 text-sm font-medium text-slate-700">{t('notificationPrefs.kinds')}</p>
        {kinds.map((kind) => (
          <Toggle
            key={kind}
            label={t(`notificationPrefs.kindNames.${kind}`)}
            checked={!muted.has(kind)}
            disabled={!push && !email}
            onChange={(value) => {
              const next = new Set(muted);
              if (value) next.delete(kind);
              else next.add(kind);
              void save({ ...prefs, muted: [...next] });
            }}
          />
        ))}
      </Card>
      {failed && <Notice tone="error">{t('profile.failed')}</Notice>}
    </section>
  );
}
