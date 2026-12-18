// M10 (FR-PUB): the agent shares a property as a public page, by link or QR code. Online only:
// the link is made and closed on the server.
import { Copy, Link2, QrCode, Share2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { paths } from '../../app/paths.ts';
import { Button, Notice } from '../../components/ui.tsx';
import { supabase } from '../../data/supabase.ts';
import { t } from '../../i18n/index.ts';
import { Section } from '../shared/PageTop.tsx';

export function publicUrl(code: string): string {
  return `${window.location.origin}${paths.publicProperty.replace(':code', code)}`;
}

export function ShareSection({ propertyId }: { propertyId: string }) {
  const [code, setCode] = useState<string | null | undefined>(undefined);
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    if (!navigator.onLine) {
      setCode(null);
      return;
    }
    void supabase
      .from('qr_links')
      .select('code')
      .eq('property_id', propertyId)
      .is('revoked_at', null)
      .maybeSingle()
      .then(({ data }) => {
        if (live) setCode((data as { code: string } | null)?.code ?? null);
      });
    return () => {
      live = false;
    };
  }, [propertyId]);

  // The QR library loads only when a code is shown, outside the initial bundle
  useEffect(() => {
    setQr(null);
    if (!code) return;
    let live = true;
    void import('qrcode-generator').then(({ default: qrcode }) => {
      const image = qrcode(0, 'M');
      image.addData(publicUrl(code));
      image.make();
      if (live) setQr(image.createDataURL(6, 2));
    });
    return () => {
      live = false;
    };
  }, [code]);

  async function run(call: () => PromiseLike<{ data: unknown; error: unknown }>) {
    setError(false);
    setBusy(true);
    try {
      const { data, error: rpcError } = await call();
      if (rpcError) setError(true);
      else setCode(typeof data === 'string' ? data : null);
    } finally {
      setBusy(false);
    }
  }

  async function copy(url: string) {
    await navigator.clipboard.writeText(url);
    setCopied(true);
  }

  async function share(url: string) {
    if (navigator.share) await navigator.share({ url }).catch(() => undefined);
    else await copy(url);
  }

  if (code === undefined) return null;
  const url = code ? publicUrl(code) : null;

  return (
    <Section title={t('share.title')}>
      <div className="space-y-3">
        {error && <Notice tone="error">{t('share.failed')}</Notice>}
        {!url ? (
          <>
            <p className="text-sm text-slate-600">{t('share.hint')}</p>
            <Button
              variant="secondary"
              icon={Link2}
              className="w-full"
              disabled={busy || !navigator.onLine}
              onClick={() =>
                void run(() => supabase.rpc('share_property', { p_property_id: propertyId }))
              }
            >
              {t('share.create')}
            </Button>
          </>
        ) : (
          <>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="block truncate text-sm font-medium text-brand-800 underline"
            >
              {url}
            </a>
            <div className="flex gap-3">
              <Button
                variant="secondary"
                icon={Copy}
                className="flex-1"
                onClick={() => void copy(url)}
              >
                {copied ? t('share.copied') : t('share.copy')}
              </Button>
              <Button
                variant="secondary"
                icon={Share2}
                className="flex-1"
                onClick={() => void share(url)}
              >
                {t('share.send')}
              </Button>
            </div>
            {qr && (
              <figure className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-white p-4">
                <img
                  src={qr}
                  alt={t('share.qrAlt')}
                  className="size-48 [image-rendering:pixelated]"
                />
                <figcaption className="flex items-center gap-1.5 text-sm text-slate-600">
                  <QrCode className="size-4" aria-hidden="true" />
                  {t('share.qrHint')}
                </figcaption>
                <a
                  href={qr}
                  download="qr.gif"
                  className="text-sm font-semibold text-brand-800 underline"
                >
                  {t('share.download')}
                </a>
              </figure>
            )}
            <Button
              variant="ghost"
              className="w-full text-red-700"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(t('share.stopConfirm'))) return;
                void run(async () => {
                  const result = await supabase.rpc('unshare_property', {
                    p_property_id: propertyId,
                  });
                  return { data: null, error: result.error };
                });
              }}
            >
              {t('share.stop')}
            </Button>
          </>
        )}
      </div>
    </Section>
  );
}
