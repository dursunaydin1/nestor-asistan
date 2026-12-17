// A signed-in user without an office opens one (FR-AUTH-01) or joins through an invite link.
import { Building2, WifiOff } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { signOut } from '../../app/session.tsx';
import { Button, Notice, TextInput } from '../../components/ui.tsx';
import { supabase } from '../../data/supabase.ts';
import { syncNow } from '../../data/sync.ts';
import { t } from '../../i18n/index.ts';
import { AuthLayout } from './LoginPage.tsx';

export function OnboardingPage({ email, offline }: { email: string; offline: boolean }) {
  const [office, setOffice] = useState('');
  const [name, setName] = useState('');
  const [errors, setErrors] = useState<{ office?: string; name?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const next = {
      ...(office.trim() ? {} : { office: t('validation.required') }),
      ...(name.trim() ? {} : { name: t('validation.required') }),
    };
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    const { error } = await supabase.rpc('create_office', {
      p_office_name: office.trim(),
      p_user_name: name.trim(),
    });
    if (error) {
      setBusy(false);
      setErrors({ form: t('onboarding.failed') });
      return;
    }
    // The profile arrives with the sync and the app opens
    await syncNow();
  }

  return (
    <AuthLayout>
      <h1 className="text-xl font-bold text-brand-900">{t('onboarding.title')}</h1>
      <p className="text-sm text-slate-600">
        {t('onboarding.signedInAs').replace('{email}', email)}
      </p>
      {offline ? (
        <>
          <Notice>
            <WifiOff className="mr-2 inline size-4" aria-hidden="true" />
            {t('onboarding.offline')}
          </Notice>
          <Button className="w-full" onClick={() => void syncNow()}>
            {t('errors.retry')}
          </Button>
        </>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <TextInput
            label={t('onboarding.officeName')}
            value={office}
            onChange={(event) => setOffice(event.target.value)}
            error={errors.office}
            maxLength={200}
            autoComplete="organization"
          />
          <TextInput
            label={t('onboarding.yourName')}
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={errors.name}
            maxLength={200}
            autoComplete="name"
          />
          {errors.form && <Notice tone="error">{errors.form}</Notice>}
          <Button type="submit" icon={Building2} disabled={busy} className="w-full">
            {busy ? t('common.wait') : t('onboarding.create')}
          </Button>
          <p className="text-sm text-slate-600">{t('onboarding.inviteHint')}</p>
        </form>
      )}
      <Button
        variant="ghost"
        className="w-full"
        onClick={() => void signOut().catch(() => window.alert(t('more.signOutFailed')))}
      >
        {t('more.signOut')}
      </Button>
    </AuthLayout>
  );
}
