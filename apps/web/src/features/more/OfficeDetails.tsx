// The office's legal name, licence number and contacts, printed at the top of its documents.
// Admins only, online only (organisation settings are a server decision).
import { useState, type FormEvent } from 'react';
import { Button, Card, Notice, TextInput } from '../../components/ui.tsx';
import { supabase } from '../../data/supabase.ts';
import { syncNow, type Office } from '../../data/sync.ts';
import { t } from '../../i18n/index.ts';

export function OfficeDetails({ office }: { office: Office }) {
  const [legalName, setLegalName] = useState(office.legal_name ?? '');
  const [licenseNo, setLicenseNo] = useState(office.license_no ?? '');
  const [phone, setPhone] = useState(office.contact?.phone ?? '');
  const [address, setAddress] = useState(office.contact?.address ?? '');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');

  async function save(event: FormEvent) {
    event.preventDefault();
    if (state === 'saving') return;
    setState('saving');
    const contact = { ...(office.contact ?? {}), phone: phone.trim(), address: address.trim() };
    const { error } = await supabase
      .from('organizations')
      .update({
        legal_name: legalName.trim() || null,
        license_no: licenseNo.trim() || null,
        contact,
      })
      .eq('id', office.id);
    setState(error ? 'failed' : 'saved');
    if (!error) void syncNow();
  }

  return (
    <Card>
      <form className="space-y-3" onSubmit={(event) => void save(event)}>
        <p className="font-semibold text-brand-900">{t('office.title')}</p>
        <p className="text-sm text-slate-600">{t('office.hint')}</p>
        <TextInput
          label={t('office.legalName')}
          value={legalName}
          maxLength={300}
          onChange={(event) => setLegalName(event.target.value)}
        />
        <TextInput
          label={t('office.licenseNo')}
          value={licenseNo}
          maxLength={50}
          onChange={(event) => setLicenseNo(event.target.value)}
        />
        <TextInput
          label={t('office.phone')}
          type="tel"
          value={phone}
          maxLength={40}
          onChange={(event) => setPhone(event.target.value)}
        />
        <TextInput
          label={t('office.address')}
          value={address}
          maxLength={300}
          onChange={(event) => setAddress(event.target.value)}
        />
        {state === 'saved' && <Notice>{t('common.saved')}</Notice>}
        {state === 'failed' && <Notice tone="error">{t('team.errors.generic')}</Notice>}
        <Button type="submit" className="w-full" disabled={state === 'saving'}>
          {state === 'saving' ? t('common.wait') : t('common.save')}
        </Button>
      </form>
    </Card>
  );
}
