// FR-AUTH: the user's own profile: name, the phone shown on public property pages (M10) and
// quiet hours for push and e-mail notifications (FR-NOTIF-02). Online only: role and status
// are server decisions, and only these columns are writable by the user.
import { formatPhone, toE164 } from '@app/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useMe } from '../../app/session.tsx';
import { Button, Notice, TextInput } from '../../components/ui.tsx';
import { supabase } from '../../data/supabase.ts';
import { syncNow } from '../../data/sync.ts';
import { t } from '../../i18n/index.ts';
import { PageTop } from '../shared/PageTop.tsx';

type Form = { name: string; phone: string; quiet_start: string; quiet_end: string };
type Errors = Partial<Record<keyof Form | '_form', string>>;

// Postgres "time" comes back as 22:00:00; the input wants 22:00
const hhmm = (value: string | null) => (value ? value.slice(0, 5) : '');

export function ProfilePage() {
  const { profile } = useMe();
  const navigate = useNavigate();
  const [form, setForm] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const offline = !navigator.onLine;

  useEffect(() => {
    if (offline) return;
    void supabase
      .from('profiles')
      .select('name, phone_e164, quiet_start, quiet_end')
      .eq('id', profile.id)
      .maybeSingle()
      .then(({ data }) => {
        const row = data as {
          name: string;
          phone_e164: string | null;
          quiet_start: string | null;
          quiet_end: string | null;
        } | null;
        if (!row) return;
        setForm({
          name: row.name,
          phone: row.phone_e164 ? formatPhone(row.phone_e164) : '',
          quiet_start: hhmm(row.quiet_start),
          quiet_end: hhmm(row.quiet_end),
        });
      });
  }, [offline, profile.id]);

  const set = (key: keyof Form, value: string) => {
    setSaved(false);
    setForm((current) => (current ? { ...current, [key]: value } : current));
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form || saving) return;
    const next: Errors = {};
    const name = form.name.trim();
    if (!name) next.name = t('validation.required');
    const phone = form.phone.trim() ? toE164(form.phone) : null;
    if (form.phone.trim() && !phone) next.phone = t('validation.phone');
    // Both ends or neither (database check)
    if (Boolean(form.quiet_start) !== Boolean(form.quiet_end)) {
      next.quiet_end = t('profile.quietBoth');
    }
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    const { error } = await supabase
      .from('profiles')
      .update({
        name,
        phone_e164: phone,
        quiet_start: form.quiet_start || null,
        quiet_end: form.quiet_end || null,
      })
      .eq('id', profile.id);
    setSaving(false);
    if (error) {
      setErrors({ _form: t('profile.failed') });
      return;
    }
    setSaved(true);
    // The name is shown across the app from the synced profile
    void syncNow();
  }

  return (
    <>
      <PageTop title={t('profile.title')} />
      <div className="px-4 pb-6">
        {offline && <Notice>{t('profile.offline')}</Notice>}
        {form && (
          <form onSubmit={submit} noValidate className="space-y-4">
            <TextInput
              label={t('profile.name')}
              value={form.name}
              onChange={(event) => set('name', event.target.value)}
              error={errors.name}
              autoComplete="name"
              maxLength={200}
            />
            <TextInput
              label={t('profile.phone')}
              hint={t('profile.phoneHint')}
              type="tel"
              inputMode="tel"
              value={form.phone}
              onChange={(event) => set('phone', event.target.value)}
              error={errors.phone}
              placeholder="0532 123 45 67"
              autoComplete="tel"
            />
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-slate-700">{t('profile.quiet')}</legend>
              <p className="text-sm text-slate-600">{t('profile.quietHint')}</p>
              <div className="grid grid-cols-2 gap-3">
                <TextInput
                  label={t('profile.quietStart')}
                  type="time"
                  value={form.quiet_start}
                  onChange={(event) => set('quiet_start', event.target.value)}
                  error={errors.quiet_start}
                />
                <TextInput
                  label={t('profile.quietEnd')}
                  type="time"
                  value={form.quiet_end}
                  onChange={(event) => set('quiet_end', event.target.value)}
                  error={errors.quiet_end}
                />
              </div>
            </fieldset>
            {errors._form && <Notice tone="error">{errors._form}</Notice>}
            {saved && <Notice>{t('common.saved')}</Notice>}
            <div className="flex gap-3 pt-2">
              <Button variant="secondary" className="flex-1" onClick={() => void navigate(-1)}>
                {t('common.back')}
              </Button>
              <Button type="submit" className="flex-1" disabled={saving}>
                {saving ? t('common.wait') : t('common.save')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}
