import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { LogoMark } from '../brand/LogoMark.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { InvitePage, pendingInviteToken } from '../features/auth/InvitePage.tsx';
import { LoginPage } from '../features/auth/LoginPage.tsx';
import { OnboardingPage } from '../features/auth/OnboardingPage.tsx';
import { t } from '../i18n/index.ts';
import { Settings } from 'lucide-react';
import { BottomNav } from './BottomNav.tsx';
import { CreateMenu } from './CreateMenu.tsx';
import { prefetchScreens } from './screens.ts';
import { useSession } from './session.tsx';
import { SyncBadge } from './SyncBadge.tsx';

function Splash() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-brand-800" role="status">
      <LogoMark className="h-14 w-auto animate-pulse" />
      <span className="sr-only">{t('common.loading')}</span>
    </div>
  );
}

export function AppShell() {
  const session = useSession();
  const ready = session.status === 'ready';
  useEffect(() => {
    if (ready) prefetchScreens();
  }, [ready]);

  if (session.status === 'loading') return <Splash />;
  if (session.status === 'unconfigured') {
    return <EmptyState icon={Settings} title={t('setup.title')} text={t('setup.text')} />;
  }
  if (session.status === 'signed_out') return <LoginPage />;
  if (session.status === 'onboarding') {
    return pendingInviteToken() ? (
      <InvitePage />
    ) : (
      <OnboardingPage email={session.email} offline={session.offline} />
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 print:hidden bg-brand-800 pt-[env(safe-area-inset-top)] text-white">
        <div className="flex h-14 items-center gap-2.5 px-4">
          <LogoMark className="h-7 w-auto" />
          <span className="text-lg font-bold tracking-tight">{t('app.name')}</span>
          <SyncBadge />
        </div>
      </header>

      {/* Bottom padding keeps content clear of the nav bar and the floating create button */}
      <main className="mx-auto w-full max-w-3xl flex-1 pb-[calc(var(--spacing-nav)+env(safe-area-inset-bottom)+5rem)] print:max-w-none print:pb-0">
        <Outlet />
      </main>

      <div className="print:hidden">
        <CreateMenu />
        <BottomNav />
      </div>
    </div>
  );
}
