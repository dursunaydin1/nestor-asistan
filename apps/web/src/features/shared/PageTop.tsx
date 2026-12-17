// Sub-page header: back link, title and an optional action
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { t } from '../../i18n/index.ts';

export function PageTop({
  title,
  action,
  subtitle,
}: {
  title: string;
  action?: ReactNode;
  subtitle?: ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <div className="flex items-start gap-2 px-2 pt-3 pb-2">
      <button
        type="button"
        onClick={() => void navigate(-1)}
        aria-label={t('common.back')}
        className="flex size-11 shrink-0 items-center justify-center rounded-full text-brand-800 hover:bg-brand-50"
      >
        <ArrowLeft className="size-6" aria-hidden="true" />
      </button>
      <div className="min-w-0 flex-1 pt-1.5">
        <h1 className="text-xl font-bold tracking-tight text-brand-900 break-words">{title}</h1>
        {subtitle && <div className="mt-1 text-sm text-slate-600">{subtitle}</div>}
      </div>
      {action}
    </div>
  );
}

export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3 px-4 pt-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-brand-900">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
