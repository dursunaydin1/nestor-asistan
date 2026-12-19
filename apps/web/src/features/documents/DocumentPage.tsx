// One document: read it, have it signed on the screen, print it or save it as PDF
import { useLiveQuery } from 'dexie-react-hooks';
import { PenLine, Printer, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useMe } from '../../app/session.tsx';
import { Button, Notice } from '../../components/ui.tsx';
import { db } from '../../data/db.ts';
import { deleteRow, updateRow } from '../../data/write.ts';
import { t } from '../../i18n/index.ts';
import { PageTop, Section } from '../shared/PageTop.tsx';
import { DocumentView } from './DocumentView.tsx';
import { SignaturePad } from './SignaturePad.tsx';
import type { DocumentContent } from './templates.ts';

export function DocumentPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { profile } = useMe();
  const document = useLiveQuery(() => db.documents.get(id), [id]);
  const [signature, setSignature] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!document) return null;
  const content = document.content as unknown as DocumentContent;
  const canEdit =
    !document.owner_id || document.owner_id === profile.id || profile.role === 'admin';

  async function sign() {
    if (!signature || saving) return;
    setSaving(true);
    try {
      await updateRow('documents', id, { signature, signed_at: new Date().toISOString() });
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!window.confirm(t('common.confirmDelete'))) return;
    await deleteRow('documents', id);
    void navigate(-1);
  }

  return (
    <>
      <div className="print:hidden">
        <PageTop
          title={content.title}
          subtitle={document.signed_at ? t('documents.signedBadge') : t('documents.unsigned')}
        />
      </div>
      <div className="space-y-4 px-4 print:px-0">
        <DocumentView
          content={content}
          signature={document.signature}
          signedAt={document.signed_at}
        />
        <div className="space-y-3 print:hidden">
          {!document.signed_at && canEdit && (
            <Section title={tSign(content.partyRole)}>
              <SignaturePad onChange={setSignature} />
              <Notice>{t('documents.signNotice')}</Notice>
              <Button
                icon={PenLine}
                className="w-full"
                disabled={!signature || saving}
                onClick={() => void sign()}
              >
                {t('documents.saveSignature')}
              </Button>
            </Section>
          )}
          <Button
            variant="secondary"
            icon={Printer}
            className="w-full"
            onClick={() => window.print()}
          >
            {t('documents.print')}
          </Button>
          {canEdit && (
            <Button
              variant="secondary"
              icon={Trash2}
              className="w-full text-red-700"
              onClick={() => void remove()}
            >
              {t('common.delete')}
            </Button>
          )}
        </div>
      </div>
    </>
  );
}

function tSign(role: string): string {
  return `${role} ${t('documents.signTitle')}`;
}
