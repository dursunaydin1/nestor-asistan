// FR-AUTH-03/04: members, invitations and roles. Online only: these are server decisions.
import { userRoles, type UserRole } from '@app/shared';
import { Copy, MessageCircle, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { paths } from '../../app/paths.ts';
import { useMe } from '../../app/session.tsx';
import { Badge, Button, Notice, SelectInput, TextInput } from '../../components/ui.tsx';
import { supabase } from '../../data/supabase.ts';
import { syncNow } from '../../data/sync.ts';
import { formatDate, label, t } from '../../i18n/index.ts';
import { PageTop, Section } from '../shared/PageTop.tsx';
import { useMembers } from '../shared/useMembers.ts';
import { OfficeDetails } from './OfficeDetails.tsx';
import { UsageCard } from './UsageCard.tsx';

type Invitation = { id: string; email: string; role: UserRole; expires_at: string };

function teamError(message: string | undefined, code: string | undefined): string {
  if (message?.startsWith('plan_limit')) return t('team.errors.plan_limit');
  if (message === 'last_admin') return t('team.errors.last_admin');
  if (code === '23505') return t('team.errors.member');
  return t('team.errors.generic');
}

export function TeamPage() {
  const { profile, office } = useMe();
  const members = [...useMembers().values()].sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const isAdmin = profile.role === 'admin';
  const [invites, setInvites] = useState<Invitation[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('staff');
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadInvites = useCallback(async () => {
    if (!isAdmin) return;
    const { data } = await supabase
      .from('invitations')
      .select('id, email, role, expires_at')
      .is('used_at', null)
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString());
    setInvites((data ?? []) as Invitation[]);
  }, [isAdmin]);

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  async function invite(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setLink(null);
    const { data, error: rpcError } = await supabase.rpc('create_invitation', {
      p_email: email,
      p_role: role,
    });
    if (rpcError) {
      setError(teamError(rpcError.message, rpcError.code));
      return;
    }
    setLink(`${window.location.origin}${paths.invite}?t=${(data as { token: string }).token}`);
    setEmail('');
    void loadInvites();
  }

  async function act(call: PromiseLike<{ error: { message: string; code: string } | null }>) {
    setError(null);
    const { error: rpcError } = await call;
    if (rpcError) setError(teamError(rpcError.message, rpcError.code));
    await syncNow();
    void loadInvites();
  }

  return (
    <>
      <PageTop title={t('team.title')} />
      {isAdmin && office && (
        <div className="px-4 pb-4">
          <UsageCard planId={office.plan_id} />
          <div className="pt-3">
            <OfficeDetails office={office} />
          </div>
        </div>
      )}
      {error && (
        <div className="px-4">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      <ul className="mx-4 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
        {members.map((member) => (
          <li key={member.id} className="space-y-2 p-4">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-brand-900">
                {member.name}
                {member.id === profile.id && ` (${t('team.you')})`}
              </span>
              <Badge tone="brand">{label('roles', member.role)}</Badge>
              {!member.is_active && <Badge tone="danger">{t('team.inactive')}</Badge>}
            </p>
            {isAdmin && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  onClick={() =>
                    void act(
                      supabase.rpc('set_member', {
                        p_user_id: member.id,
                        p_role: member.role === 'admin' ? 'staff' : 'admin',
                        p_is_active: member.is_active,
                      }),
                    )
                  }
                >
                  {member.role === 'admin' ? t('team.makeStaff') : t('team.makeAdmin')}
                </Button>
                {member.id !== profile.id && (
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void act(
                        supabase.rpc('set_member', {
                          p_user_id: member.id,
                          p_role: member.role,
                          p_is_active: !member.is_active,
                        }),
                      )
                    }
                  >
                    {member.is_active ? t('team.deactivate') : t('team.activate')}
                  </Button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>

      {isAdmin ? (
        <Section title={t('team.invite')}>
          <form onSubmit={invite} className="space-y-3" noValidate>
            <TextInput
              label={t('team.inviteEmail')}
              type="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <SelectInput
              label={t('team.inviteRole')}
              value={role}
              options={userRoles.map((value) => ({ value, label: label('roles', value) }))}
              onChange={(e) => setRole(e.target.value as UserRole)}
            />
            <Button
              type="submit"
              icon={UserPlus}
              className="w-full"
              disabled={!email.includes('@')}
            >
              {t('team.invite')}
            </Button>
          </form>
          {link && (
            <div className="space-y-3 rounded-2xl border border-brand-200 bg-brand-50 p-4">
              <p className="text-sm text-brand-900">{t('team.inviteCreated')}</p>
              <p className="break-all rounded-lg bg-white p-2 font-mono text-xs">{link}</p>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="secondary"
                  icon={Copy}
                  onClick={() =>
                    void navigator.clipboard.writeText(link).then(() => setCopied(true))
                  }
                >
                  {copied ? t('team.copied') : t('team.copyLink')}
                </Button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(link)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 font-semibold text-white"
                >
                  <MessageCircle className="size-5" aria-hidden="true" />
                  {t('team.shareWhatsapp')}
                </a>
              </div>
            </div>
          )}
          {invites.length > 0 && (
            <>
              <h3 className="pt-2 text-sm font-semibold text-slate-700">{t('team.openInvites')}</h3>
              <ul className="space-y-2">
                {invites.map((inv) => (
                  <li
                    key={inv.id}
                    className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-sm"
                  >
                    <span className="flex-1">
                      <span className="block font-medium">{inv.email}</span>
                      <span className="text-slate-600">
                        {label('roles', inv.role)} · {formatDate(inv.expires_at)}
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      onClick={() =>
                        void act(supabase.rpc('revoke_invitation', { p_invitation_id: inv.id }))
                      }
                    >
                      {t('team.revoke')}
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Section>
      ) : (
        <div className="px-4 pt-4">
          <Notice>{t('team.onlyAdmin')}</Notice>
        </div>
      )}
    </>
  );
}
