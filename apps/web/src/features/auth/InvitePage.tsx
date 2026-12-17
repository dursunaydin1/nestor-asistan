// FR-AUTH-03: /davet?t=<token>. The token is kept across the sign-in so the link works for a
// user who opens it signed out.
import { LogOut, UserPlus, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { paths } from '../../app/paths.ts';
import { signOut, useSession } from '../../app/session.tsx';
import { Button, Notice, TextInput } from '../../components/ui.tsx';
import { supabase } from '../../data/supabase.ts';
import { syncNow } from '../../data/sync.ts';
import { t } from '../../i18n/index.ts';
import { AuthLayout, LoginPage } from './LoginPage.tsx';
import { OnboardingPage } from './OnboardingPage.tsx';

const storageKey = 'nestor:invite-token';

export function pendingInviteToken(): string | null {
  return sessionStorage.getItem(storageKey);
}

export function InvitePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const session = useSession();
  const [dismissed, setDismissed] = useState(false);
  const token = dismissed ? null : (params.get('t') ?? pendingInviteToken());
  const [office, setOffice] = useState<string | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (token) sessionStorage.setItem(storageKey, token);
  }, [token]);

  const canPeek = session.status === 'onboarding' && !session.offline;
  useEffect(() => {
    if (!canPeek || !token) return;
    void supabase.rpc('peek_invitation', { p_token: token }).then(({ data }) => {
      setOffice((data as { office_name?: string } | null)?.office_name ?? null);
    });
  }, [canPeek, token]);

  if (!token) {
    // Dismissed while shown in place of onboarding (AppShell): go straight on to it
    if (session.status === 'onboarding') {
      return <OnboardingPage email={session.email} offline={session.offline} />;
    }
    return <Navigate to={paths.today} replace />;
  }
  if (session.status === 'signed_out') return <LoginPage />;
  if (session.status === 'ready') {
    sessionStorage.removeItem(storageKey);
    return <Navigate to={paths.today} replace />;
  }

  // Leave the invitation behind and go on to opening an office (or signing out there)
  function dismiss() {
    sessionStorage.removeItem(storageKey);
    setDismissed(true);
    void navigate(paths.today, { replace: true });
  }

  async function accept(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError(t('validation.required'));
      return;
    }
    setBusy(true);
    const { error: acceptError } = await supabase.rpc('accept_invitation', {
      p_token: token,
      p_user_name: name.trim(),
    });
    if (acceptError) {
      setBusy(false);
      setError(acceptError.code === '42501' ? t('invite.wrongEmail') : t('invite.invalid'));
      return;
    }
    sessionStorage.removeItem(storageKey);
    await syncNow();
  }

  return (
    <AuthLayout>
      <h1 className="text-xl font-bold text-brand-900">{t('invite.title')}</h1>
      {office === null ? (
        <Notice tone="error">{t('invite.invalid')}</Notice>
      ) : (
        <form onSubmit={accept} className="space-y-4" noValidate>
          {office && (
            <p className="text-slate-700">{t('invite.join').replace('{office}', office)}</p>
          )}
          <TextInput
            label={t('onboarding.yourName')}
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={error ?? undefined}
            maxLength={200}
            autoComplete="name"
          />
          <Button type="submit" icon={UserPlus} disabled={busy || !office} className="w-full">
            {busy ? t('common.wait') : t('invite.accept')}
          </Button>
        </form>
      )}
      <div className="space-y-2 border-t border-slate-200 pt-4">
        {/* Signing out keeps the token, so the link still works for the right account */}
        <Button
          variant="secondary"
          icon={LogOut}
          className="w-full"
          onClick={() => void signOut().catch(() => window.alert(t('more.signOutFailed')))}
        >
          {t('invite.switchAccount')}
        </Button>
        <Button variant="ghost" icon={X} className="w-full" onClick={dismiss}>
          {t('invite.dismiss')}
        </Button>
      </div>
    </AuthLayout>
  );
}
