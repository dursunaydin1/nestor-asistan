// FR-AUTH-01/02: e-mail and a one-time code, no password to forget. The same flow signs up.
import { Mail } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { LogoMark } from '../../brand/LogoMark.tsx';
import { Button, Notice, TextInput } from '../../components/ui.tsx';
import { supabase } from '../../data/supabase.ts';
import { t } from '../../i18n/index.ts';

const codeLength = 8;

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-brand-800 pt-[env(safe-area-inset-top)]">
      <div className="flex flex-col items-center gap-3 px-6 pt-12 pb-8 text-white">
        <LogoMark className="h-14 w-auto" />
        <p className="text-2xl font-bold tracking-tight">{t('app.name')}</p>
        <p className="text-center text-sm text-brand-100">{t('auth.tagline')}</p>
      </div>
      <main className="flex-1 rounded-t-3xl bg-white px-6 pt-8 pb-[calc(env(safe-area-inset-bottom)+2rem)]">
        <div className="mx-auto max-w-sm space-y-5">{children}</div>
      </main>
    </div>
  );
}

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendCode(event: FormEvent) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError(t('validation.email'));
      return;
    }
    setBusy(true);
    setError(null);
    const { error: sendError } = await supabase.auth.signInWithOtp({
      email: address,
      options: { shouldCreateUser: true },
    });
    setBusy(false);
    if (sendError) {
      setError(sendError.status === 429 ? t('auth.tooMany') : t('auth.sendFailed'));
      return;
    }
    setEmail(address);
    setStep('code');
  }

  async function verify(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { error: verifyError } = await supabase.auth.verifyOtp({
      email,
      token: code.trim(),
      type: 'email',
    });
    setBusy(false);
    // On success the session provider moves on by itself
    if (verifyError) setError(t('auth.badCode'));
  }

  return (
    <AuthLayout>
      <h1 className="text-xl font-bold text-brand-900">{t('auth.title')}</h1>
      {step === 'email' ? (
        <form onSubmit={sendCode} className="space-y-4" noValidate>
          <p className="text-sm text-slate-600">{t('auth.intro')}</p>
          <TextInput
            label={t('auth.email')}
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={error ?? undefined}
            required
          />
          <Button type="submit" icon={Mail} disabled={busy} className="w-full">
            {busy ? t('common.wait') : t('auth.sendCode')}
          </Button>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-4" noValidate>
          <Notice>{t('auth.codeSent').replace('{email}', email)}</Notice>
          <TextInput
            label={t('auth.code')}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={codeLength}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
            error={error ?? undefined}
          />
          <Button type="submit" disabled={busy || code.length !== codeLength} className="w-full">
            {busy ? t('common.wait') : t('auth.signIn')}
          </Button>
          <Button
            variant="ghost"
            className="w-full"
            onClick={() => {
              setStep('email');
              setCode('');
              setError(null);
            }}
          >
            {t('auth.otherEmail')}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
