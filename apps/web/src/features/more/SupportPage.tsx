// FR-PLT-04: a user writes to platform support and sees their own requests and their status.
// Online only: tickets go straight to the server (a suspended office can still write).
import { LifeBuoy } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Badge, Button, Card, Notice, TextArea, TextInput } from '../../components/ui.tsx';
import { supabase } from '../../data/supabase.ts';
import { formatDateTime, label, t } from '../../i18n/index.ts';
import { PageTop } from '../shared/PageTop.tsx';

type Ticket = {
  id: string;
  subject: string;
  message: string;
  status: 'open' | 'answered' | 'closed';
  answer: string | null;
  created_at: string;
};

const tones = { open: 'accent', answered: 'success', closed: 'neutral' } as const;

export function SupportPage() {
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<{ subject?: string; message?: string; _form?: string }>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);

  const load = useCallback(async () => {
    if (!navigator.onLine) return;
    const { data } = await supabase
      .from('support_tickets')
      .select('id, subject, message, status, answer, created_at')
      .order('created_at', { ascending: false })
      .limit(50);
    setTickets((data ?? []) as Ticket[]);
  }, []);

  useEffect(() => {
    void load();
    const up = () => {
      setOnline(true);
      void load();
    };
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, [load]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    const next: typeof errors = {};
    if (!subject.trim()) next.subject = t('validation.required');
    if (!message.trim()) next.message = t('validation.required');
    setErrors(next);
    if (Object.keys(next).length) return;
    setSending(true);
    setSent(false);
    const { error } = await supabase
      .from('support_tickets')
      .insert({ subject: subject.trim(), message: message.trim() });
    setSending(false);
    if (error) {
      setErrors({ _form: t('support.failed') });
      return;
    }
    setSubject('');
    setMessage('');
    setSent(true);
    await load();
  }

  return (
    <>
      <PageTop title={t('support.title')} />
      <div className="space-y-4 px-4 pb-6">
        {!online && <Notice>{t('support.offline')}</Notice>}
        <form onSubmit={submit} noValidate className="space-y-4">
          <TextInput
            label={t('support.subject')}
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            error={errors.subject}
            maxLength={200}
          />
          <TextArea
            label={t('support.message')}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            error={errors.message}
            rows={5}
            maxLength={5000}
          />
          {errors._form && <Notice tone="error">{errors._form}</Notice>}
          {sent && <Notice>{t('support.sent')}</Notice>}
          <Button type="submit" className="w-full" disabled={sending || !online}>
            {sending ? t('common.wait') : t('support.send')}
          </Button>
        </form>
        <h2 className="pt-2 text-lg font-semibold text-brand-900">{t('support.mine')}</h2>
        {tickets && tickets.length === 0 && (
          <EmptyState
            icon={LifeBuoy}
            title={t('support.emptyTitle')}
            text={t('support.emptyText')}
          />
        )}
        {tickets?.map((ticket) => (
          <Card key={ticket.id} className="space-y-1">
            <p className="flex items-start justify-between gap-2">
              <span className="font-semibold text-brand-900">{ticket.subject}</span>
              <Badge tone={tones[ticket.status]}>{label('supportStatus', ticket.status)}</Badge>
            </p>
            <p className="text-sm whitespace-pre-wrap text-slate-700">{ticket.message}</p>
            {ticket.answer && (
              <div className="rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-900">
                <span className="block text-xs font-semibold">{t('support.answer')}</span>
                <span className="whitespace-pre-wrap">{ticket.answer}</span>
              </div>
            )}
            <p className="text-xs text-slate-600">{formatDateTime(ticket.created_at)}</p>
          </Card>
        ))}
      </div>
    </>
  );
}
