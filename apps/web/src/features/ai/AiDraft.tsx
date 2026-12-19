// An AI draft or summary: one tap asks the server, the agent reads and edits the text, then
// copies it or (for a listing) puts it on the record. Nothing is sent or saved by itself.
import { Copy, RefreshCw, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Button, Notice, TextArea } from '../../components/ui.tsx';
import { askAi, type AiFailure, type AiKind } from '../../data/ai.ts';
import { t, tf } from '../../i18n/index.ts';

const failureText: Record<AiFailure, string> = {
  offline: t('ai.errors.offline'),
  limit: t('ai.errors.limit'),
  not_allowed: t('ai.errors.notAllowed'),
  unconfigured: t('ai.errors.unconfigured'),
  refused: t('ai.errors.refused'),
  failed: t('ai.errors.failed'),
};

export function AiDraft({
  kind,
  compact = false,
  start,
  buildFacts,
  apply,
}: {
  kind: AiKind;
  // A small button, for lists with one draft per item
  compact?: boolean;
  // Label of the first button, e.g. "İlan metni yaz"
  start: string;
  buildFacts: () => Promise<string> | string;
  apply?: { label: string; run: (text: string) => Promise<void> };
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<AiFailure | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [notice, setNotice] = useState('');

  async function ask() {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    setNotice('');
    const result = await askAi(kind, await buildFacts());
    setBusy(false);
    if (!result.ok) {
      setFailure(result.reason);
      return;
    }
    setText(result.text);
    setRemaining(result.remaining);
  }

  async function copy() {
    await navigator.clipboard.writeText(text).then(
      () => setNotice(t('ai.copied')),
      () => setNotice(t('ai.copyFailed')),
    );
  }

  return (
    <div className="space-y-3">
      {!text && (
        <Button
          variant={compact ? 'ghost' : 'secondary'}
          icon={Sparkles}
          className={compact ? '' : 'w-full'}
          disabled={busy}
          onClick={() => void ask()}
        >
          {busy ? t('ai.working') : start}
        </Button>
      )}
      {failure && <Notice tone="error">{failureText[failure]}</Notice>}
      {text && (
        <>
          <TextArea
            label={t('ai.draft')}
            hint={t('ai.check')}
            rows={kind === 'message' ? 6 : 9}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          {remaining !== null && (
            <p className="text-xs text-slate-600">{tf('ai.remaining', { n: remaining })}</p>
          )}
          {notice && <Notice>{notice}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" icon={Copy} onClick={() => void copy()}>
              {t('ai.copy')}
            </Button>
            <Button variant="ghost" icon={RefreshCw} disabled={busy} onClick={() => void ask()}>
              {busy ? t('ai.working') : t('ai.again')}
            </Button>
            {apply && (
              <Button
                className="ml-auto"
                onClick={() =>
                  void apply.run(text.trim()).then(() => {
                    setText('');
                    setNotice('');
                  })
                }
              >
                {apply.label}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
