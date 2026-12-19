import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bell,
  ChevronRight,
  LifeBuoy,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { paths } from '../../app/paths.ts';
import { signOut, useMe } from '../../app/session.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Badge, Button, Card } from '../../components/ui.tsx';
import { db } from '../../data/db.ts';
import { syncNow } from '../../data/sync.ts';
import { label, t, tf } from '../../i18n/index.ts';
import { InstallCard } from '../install/InstallCard.tsx';
import { unreadNotifications } from './NotificationsPage.tsx';
import { isPlatformAdmin } from './PlatformPage.tsx';

// Sign-out clears this device (shared phones); unsent work goes with it, so try to send it first
// and ask before anything is lost
async function confirmSignOut(): Promise<void> {
  try {
    if ((await db.outbox.count()) > 0) await syncNow();
    const unsent = await db.outbox.count();
    if (unsent > 0 && !window.confirm(tf('more.signOutUnsent', { n: unsent }))) return;
    await signOut();
  } catch {
    window.alert(t('more.signOutFailed'));
  }
}

export function MorePage() {
  const { profile, office, email } = useMe();
  const waiting = useLiveQuery(() => db.outbox.count(), []);
  const [unread, setUnread] = useState<number | null>(null);
  const [platform, setPlatform] = useState(false);
  useEffect(() => {
    void unreadNotifications().then(setUnread);
    void isPlatformAdmin().then(setPlatform);
  }, []);
  const links = [
    {
      to: paths.notifications,
      icon: Bell,
      text: t('more.notifications'),
      badge: unread ? String(unread) : null,
    },
    { to: paths.team, icon: Users, text: t('more.team') },
    {
      to: paths.sync,
      icon: RefreshCw,
      text: t('more.sync'),
      badge: waiting ? String(waiting) : null,
    },
    { to: paths.support, icon: LifeBuoy, text: t('more.support') },
    { to: paths.diagnostics, icon: Smartphone, text: t('more.diagnostics') },
    ...(platform ? [{ to: paths.platform, icon: ShieldCheck, text: t('more.platform') }] : []),
  ];
  return (
    <>
      <PageHeader title={t('pages.more.title')} />
      <div className="space-y-4 px-4">
        <Card className="space-y-1">
          <p className="flex items-center justify-between gap-2">
            <span className="text-lg font-semibold text-brand-900">{profile.name}</span>
            <Link to={paths.profile} className="text-sm font-semibold text-brand-800 underline">
              {t('profile.edit')}
            </Link>
          </p>
          <p className="text-sm text-slate-600">{email}</p>
          <p className="flex flex-wrap items-center gap-2 pt-1 text-sm">
            <Badge tone="brand">{label('roles', profile.role)}</Badge>
            {office && <span className="font-medium text-slate-800">{office.name}</span>}
            {office && <Badge>{label('plans', office.plan_id)}</Badge>}
          </p>
        </Card>
        <InstallCard />
        <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {links.map(({ to, icon: Icon, text, badge }) => (
            <li key={to}>
              <Link
                to={to}
                className="flex min-h-14 items-center gap-3 px-4 font-medium text-brand-900 hover:bg-slate-50"
              >
                <Icon className="size-5 text-brand-700" aria-hidden="true" />
                <span className="flex-1">{text}</span>
                {badge && <Badge tone="accent">{badge}</Badge>}
                <ChevronRight className="size-5 text-slate-400" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
        <Button
          variant="secondary"
          icon={LogOut}
          className="w-full"
          onClick={() => void confirmSignOut()}
        >
          {t('more.signOut')}
        </Button>
      </div>
    </>
  );
}
