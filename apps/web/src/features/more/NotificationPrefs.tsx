// FR-NOTIF-02: how notifications reach the user outside the app. In-app is always on; each
// change is saved at once. The server routes every new notification by these choices.
import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Notice } from '../../components/ui.tsx';
import { disablePush, enablePush, pushState, type PushState } from '../../data/push.ts';
import { supabase } from '../../data/supabase.ts';
import { t } from '../../i18n/index.ts';
import { deviceName } from './ProfilePage.tsx';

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

// Push needs this device's own permission and subscription, apart from the account choice
function ThisDevice() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    void pushState().then(setState);
  }, []);

  async function change(on: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      setState(on ? await enablePush(deviceName(navigator.userAgent)) : await disablePush());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  if (!state) return null;
  return (
    <div className="space-y-2 py-2">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="text-sm text-slate-800">{t('notificationPrefs.thisDevice')}</span>
        {(state === 'on' || state === 'off') && (
          <Button variant="secondary" disabled={busy} onClick={() => void change(state === 'off')}>
            {state === 'on' ? t('notificationPrefs.deviceOff') : t('notificationPrefs.deviceOn')}
          </Button>
        )}
      </div>
      <p className="text-sm text-slate-600">{t(`notificationPrefs.deviceState.${state}`)}</p>
      {failed && <Notice tone="error">{t('notificationPrefs.deviceFailed')}</Notice>}
    </div>
  );
}

export function NotificationPrefs({ userId }: { userId: string }) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  // One save at a time: a failed save then rolls back to the last stored choice, never over a
  // newer one
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!navigator.onLine) return;
    const { data, error } = await supabase
      .from('profiles')
      .select('notification_prefs')
      .eq('id', userId)
      .maybeSingle();
    setLoadFailed(Boolean(error) || !data);
    if (data) setPrefs((data as { notification_prefs: Prefs }).notification_prefs ?? {});
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(next: Prefs) {
    if (saving) return;
    const before = prefs;
    setPrefs(next);
    setFailed(false);
    setSaving(true);
    const { error } = await supabase
      .from('profiles')
      .update({ notification_prefs: next })
      .eq('id', userId);
    setSaving(false);
    if (error) {
      setPrefs(before);
      setFailed(true);
    }
  }

  if (loadFailed && !prefs) {
    return (
      <section className="space-y-2 pt-6">
        <h2 className="text-lg font-semibold text-brand-900">{t('notificationPrefs.title')}</h2>
        <Notice tone="error">{t('notificationPrefs.loadFailed')}</Notice>
        <Button variant="secondary" onClick={() => void load()}>
          {t('errors.retry')}
        </Button>
      </section>
    );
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
          disabled={saving}
          onChange={(value) => void save({ ...prefs, push: value })}
        />
        {push && <ThisDevice />}
        <Toggle
          label={t('notificationPrefs.email')}
          checked={email}
          disabled={saving}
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
            disabled={saving || (!push && !email)}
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
