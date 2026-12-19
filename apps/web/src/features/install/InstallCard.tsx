// "Add to home screen" card: one button where the browser allows it, otherwise the steps for
// iPhone / iPad (Safari) or for other browsers. Hidden once the app runs installed.
import { Download, Share, SquarePlus, X } from 'lucide-react';
import { useState } from 'react';
import { Button, Card } from '../../components/ui.tsx';
import { t } from '../../i18n/index.ts';
import { promptInstall, useInstallWay } from './install.ts';

const dismissKey = 'install-card-dismissed';

// Storage can be unavailable (private mode, blocked site data): the card then just shows again
function wasDismissed(): boolean {
  try {
    return localStorage.getItem(dismissKey) === '1';
  } catch {
    return false;
  }
}

export function InstallCard({ dismissible = false }: { dismissible?: boolean }) {
  const way = useInstallWay();
  const [dismissed, setDismissed] = useState(() => dismissible && wasDismissed());
  if (way === 'installed' || dismissed) return null;

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(dismissKey, '1');
    } catch {
      // Not remembered on this device; it is hidden for now
    }
  }

  return (
    <Card className="space-y-3 border-brand-200 bg-brand-50">
      <div className="flex items-start gap-3">
        <Download className="mt-0.5 size-5 shrink-0 text-brand-700" aria-hidden="true" />
        <div className="flex-1 space-y-1">
          <p className="font-semibold text-brand-900">{t('install.title')}</p>
          <p className="text-sm text-slate-700">{t('install.text')}</p>
        </div>
        {dismissible && (
          <button
            type="button"
            onClick={dismiss}
            aria-label={t('install.later')}
            className="-m-2 rounded-lg p-2 text-slate-500 hover:bg-white"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        )}
      </div>
      {way === 'prompt' && (
        <Button icon={Download} className="w-full" onClick={() => void promptInstall()}>
          {t('install.button')}
        </Button>
      )}
      {way === 'ios' && (
        <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-800">
          <li>
            {t('install.ios1')}{' '}
            <Share className="inline size-4 align-text-bottom text-brand-700" aria-hidden="true" />
          </li>
          <li>
            {t('install.ios2')}{' '}
            <SquarePlus
              className="inline size-4 align-text-bottom text-brand-700"
              aria-hidden="true"
            />
          </li>
          <li>{t('install.ios3')}</li>
        </ol>
      )}
      {way === 'manual' && <p className="text-sm text-slate-700">{t('install.manual')}</p>}
    </Card>
  );
}
