// FR-PLT: the platform admin's screen: every office with its usage, plan and status, and the
// support tickets to answer. Online only; every call is checked on the server (platform_admins).
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../data/supabase.ts';
import { Badge, Button, Card, Notice, SelectInput, TextArea } from '../../components/ui.tsx';
import { formatDate, formatDateTime, label, t, tf } from '../../i18n/index.ts';
import { PageTop, Section } from '../shared/PageTop.tsx';

type Office = {
  id: string;
  name: string;
  plan_id: string;
  status: 'active' | 'suspended' | 'closing';
  created_at: string;
  user_count: number;
  property_count: number;
  request_count: number;
  admins: string | null;
};

type Ticket = {
  id: string;
  subject: string;
  message: string;
  status: 'open' | 'answered' | 'closed';
  answer: string | null;
  created_at: string;
  office: string;
  sender: string;
};

const plans = ['free', 'standard', 'pro'];

// Whether the signed-in user is a platform admin (their own row is all RLS lets them see)
export async function isPlatformAdmin(): Promise<boolean> {
  if (!navigator.onLine) return false;
  const { data } = await supabase.from('platform_admins').select('user_id').maybeSingle();
  return Boolean(data);
}

function OfficeRow({ office, onSaved }: { office: Office; onSaved: () => Promise<void> }) {
  const [plan, setPlan] = useState(office.plan_id);
  const [status, setStatus] = useState(office.status);
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle');
  const changed = plan !== office.plan_id || status !== office.status;

  async function save() {
    setState('saving');
    const { error } = await supabase.rpc('platform_set_office', {
      p_org_id: office.id,
      p_plan_id: plan,
      p_status: status,
    });
    // Inputs stay locked until the list is reloaded, so no choice made meanwhile is lost
    if (!error) await onSaved();
    setState(error ? 'failed' : 'idle');
  }

  return (
    <Card className="space-y-3">
      <div>
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-brand-900">{office.name}</span>
          {office.status !== 'active' && (
            <Badge tone="danger">{label('officeStatus', office.status)}</Badge>
          )}
        </p>
        <p className="text-sm text-slate-600">
          {office.admins ?? '—'} · {formatDate(office.created_at)}
        </p>
        <p className="text-sm text-slate-700">
          {tf('platform.counts', {
            users: office.user_count,
            properties: office.property_count,
            requests: office.request_count,
          })}
        </p>
      </div>
      {office.status !== 'closing' && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <SelectInput
              label={t('more.plan')}
              value={plan}
              onChange={(event) => setPlan(event.target.value)}
              disabled={state === 'saving'}
              options={plans.map((id) => ({ value: id, label: label('plans', id) }))}
            />
            <SelectInput
              label={t('platform.status')}
              value={status}
              onChange={(event) => setStatus(event.target.value as Office['status'])}
              disabled={state === 'saving'}
              options={(['active', 'suspended'] as const).map((value) => ({
                value,
                label: label('officeStatus', value),
              }))}
            />
          </div>
          {state === 'failed' && <Notice tone="error">{t('team.errors.generic')}</Notice>}
          {changed && (
            <Button className="w-full" disabled={state === 'saving'} onClick={() => void save()}>
              {state === 'saving' ? t('common.wait') : t('common.save')}
            </Button>
          )}
        </>
      )}
    </Card>
  );
}

function TicketRow({ ticket, onSaved }: { ticket: Ticket; onSaved: () => Promise<void> }) {
  const [answer, setAnswer] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle');

  async function send(close: boolean) {
    setState('saving');
    const { error } = await supabase.rpc('platform_answer_ticket', {
      p_ticket_id: ticket.id,
      p_answer: answer,
      p_close: close,
    });
    if (!error) {
      setAnswer('');
      await onSaved();
    }
    setState(error ? 'failed' : 'idle');
  }

  return (
    <Card className="space-y-2">
      <p className="flex items-start justify-between gap-2">
        <span className="font-semibold text-brand-900">{ticket.subject}</span>
        <Badge tone={ticket.status === 'open' ? 'accent' : 'neutral'}>
          {label('supportStatus', ticket.status)}
        </Badge>
      </p>
      <p className="text-xs text-slate-600">
        {ticket.sender} · {ticket.office} · {formatDateTime(ticket.created_at)}
      </p>
      <p className="text-sm whitespace-pre-wrap text-slate-800">{ticket.message}</p>
      {ticket.answer && (
        <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm whitespace-pre-wrap text-brand-900">
          {ticket.answer}
        </p>
      )}
      {ticket.status !== 'closed' && (
        <>
          <TextArea
            label={t('platform.answer')}
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
            disabled={state === 'saving'}
            maxLength={5000}
          />
          {state === 'failed' && <Notice tone="error">{t('team.errors.generic')}</Notice>}
          <div className="flex gap-2">
            <Button
              className="flex-1"
              disabled={state === 'saving' || !answer.trim()}
              onClick={() => void send(false)}
            >
              {t('platform.reply')}
            </Button>
            <Button
              variant="secondary"
              className="flex-1"
              disabled={state === 'saving'}
              onClick={() => void send(true)}
            >
              {t('platform.close')}
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}

export function PlatformPage() {
  const [offices, setOffices] = useState<Office[] | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [denied, setDenied] = useState(false);
  const [ticketsFailed, setTicketsFailed] = useState(false);

  const load = useCallback(async () => {
    if (!navigator.onLine) return;
    const [officeResult, ticketResult] = await Promise.all([
      supabase.rpc('platform_offices'),
      supabase.rpc('platform_tickets'),
    ]);
    if (officeResult.error) {
      setDenied(true);
      return;
    }
    setDenied(false);
    setOffices(officeResult.data as Office[]);
    // A failed ticket load keeps what was shown and says so, rather than showing none
    setTicketsFailed(Boolean(ticketResult.error));
    if (!ticketResult.error) setTickets((ticketResult.data ?? []) as Ticket[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const open = tickets.filter((ticket) => ticket.status === 'open').length;
  return (
    <>
      <PageTop title={t('platform.title')} />
      {denied && (
        <div className="px-4">
          <Notice tone="error">{t('platform.denied')}</Notice>
        </div>
      )}
      {offices && (
        <>
          <Section title={tf('platform.tickets', { n: open })}>
            {ticketsFailed && (
              <div className="space-y-2">
                <Notice tone="error">{t('platform.ticketsFailed')}</Notice>
                <Button variant="secondary" onClick={() => void load()}>
                  {t('errors.retry')}
                </Button>
              </div>
            )}
            {!ticketsFailed && tickets.length === 0 && (
              <p className="text-sm text-slate-600">{t('platform.noTickets')}</p>
            )}
            {tickets.map((ticket) => (
              <TicketRow key={ticket.id} ticket={ticket} onSaved={load} />
            ))}
          </Section>
          <Section title={tf('platform.offices', { n: offices.length })}>
            {offices.map((office) => (
              <OfficeRow key={office.id} office={office} onSaved={load} />
            ))}
          </Section>
        </>
      )}
    </>
  );
}
