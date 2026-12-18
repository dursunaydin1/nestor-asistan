// M10 (FR-PUB): the public page of a shared property, opened from a link or a QR code without
// signing in. Everything shown comes from public_property(), which leaves out the address,
// coordinates, office number, owners and private terms.
import { formatPhone } from '@app/shared';
import { MessageCircle, Phone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { LogoMark } from '../../brand/LogoMark.tsx';
import { Card } from '../../components/ui.tsx';
import { supabase, supabaseUrl } from '../../data/supabase.ts';
import { formatMoney, label, t } from '../../i18n/index.ts';
import { detailFields } from '../properties/detailFields.ts';

type PublicProperty = {
  title: string | null;
  description: string | null;
  kind: 'residential' | 'commercial' | 'land' | 'agricultural';
  transactions: string[];
  price_sale: number | null;
  price_rent: number | null;
  price_transfer: number | null;
  rooms: string | null;
  area_gross: number | null;
  area_net: number | null;
  floor: number | null;
  details: Record<string, unknown>;
  province: string | null;
  district: string | null;
  neighborhood: string | null;
  office: string;
  agent: string;
  agent_phone: string | null;
  photo_count: number;
};

function detailText(group: string | undefined, value: unknown): string {
  if (value === true) return t('common.yes');
  if (value === false) return t('common.no');
  if (Array.isArray(value))
    return value.map((v) => label(`options.${group}`, String(v))).join(', ');
  if (group) return label(`options.${group}`, String(value));
  return String(value).replace('.', ',');
}

export function PublicPropertyPage() {
  const { code = '' } = useParams();
  const [property, setProperty] = useState<PublicProperty | null | undefined>(undefined);
  // A failed lookup is not an unpublished listing: it gets its own state and a retry
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [photos, setPhotos] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    void supabase.rpc('public_property', { p_code: code }).then(({ data, error }) => {
      if (!live) return;
      setFailed(Boolean(error));
      if (!error) setProperty((data as PublicProperty | null) ?? null);
    });
    return () => {
      live = false;
    };
  }, [code, attempt]);

  // Photos come as one-hour links from the public-photos function, which checks the page is
  // still published each time; they are renewed before they run out while the page stays open
  const photoCount = property?.photo_count ?? 0;
  useEffect(() => {
    if (!photoCount) return;
    let live = true;
    const fetchPhotos = () =>
      void supabase.functions
        .invoke<{ photos: string[] }>('public-photos', { body: { code } })
        .then(({ data, error }) => {
          // Paths under /storage/v1, joined to the URL this browser already uses
          if (live && !error)
            setPhotos((data?.photos ?? []).map((path) => `${supabaseUrl}/storage/v1${path}`));
        });
    fetchPhotos();
    const renew = window.setInterval(fetchPhotos, 50 * 60 * 1000);
    return () => {
      live = false;
      window.clearInterval(renew);
    };
  }, [code, photoCount]);

  useEffect(() => {
    if (property?.title) document.title = `${property.title} · ${property.office}`;
  }, [property]);

  const region = property
    ? [property.neighborhood, property.district, property.province].filter(Boolean).join(', ')
    : '';
  const prices = property
    ? (
        [
          ['sale', property.price_sale],
          ['rent', property.price_rent],
          ['transfer_sale', property.price_transfer],
        ] as const
      ).filter(([, price]) => price !== null)
    : [];
  const shownDetails = property
    ? detailFields[property.kind].filter((field) => property.details[field.key] !== undefined)
    : [];
  const phone = property?.agent_phone ?? null;

  return (
    <div className="min-h-dvh bg-slate-50 pb-[calc(env(safe-area-inset-bottom)+2rem)]">
      <header className="bg-brand-800 pt-[env(safe-area-inset-top)] text-white">
        <div className="mx-auto flex h-14 max-w-2xl items-center gap-2.5 px-4">
          <LogoMark className="h-7 w-auto" />
          <span className="truncate text-lg font-bold tracking-tight">
            {property?.office ?? t('app.name')}
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-2xl space-y-3 px-4 pt-4">
        {failed && property === undefined && (
          <Card className="space-y-3">
            <p className="text-slate-700">{t('publicPage.loadFailed')}</p>
            <button
              type="button"
              onClick={() => {
                setFailed(false);
                setAttempt((n) => n + 1);
              }}
              className="min-h-12 rounded-xl bg-brand-800 px-4 font-semibold text-white"
            >
              {t('publicPage.retry')}
            </button>
          </Card>
        )}
        {!failed && property === undefined && (
          <p className="text-slate-600">{t('common.loading')}</p>
        )}
        {property === null && (
          <Card className="space-y-1">
            <h1 className="text-xl font-bold text-brand-900">{t('publicPage.goneTitle')}</h1>
            <p className="text-slate-700">{t('publicPage.goneText')}</p>
          </Card>
        )}
        {property && (
          <>
            {photos.length > 0 && (
              <div className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4">
                {photos.map((url, index) => (
                  <img
                    key={url}
                    src={url}
                    alt={`${property.title ?? label('propertyKinds', property.kind)} ${index + 1}`}
                    className="h-60 w-auto shrink-0 snap-start rounded-2xl object-cover"
                    loading={index === 0 ? 'eager' : 'lazy'}
                  />
                ))}
              </div>
            )}
            <Card className="space-y-1">
              <h1 className="text-xl font-bold text-brand-900">
                {property.title || label('propertyKinds', property.kind)}
              </h1>
              {region && <p className="text-slate-800">{region}</p>}
              {prices.map(([kind, price]) => (
                <p key={kind} className="text-2xl font-bold text-brand-900">
                  {formatMoney(price)}
                  {kind === 'rent' && ` ${t('publicPage.perMonth')}`}
                  <span className="ml-2 text-sm font-medium text-slate-600">
                    {kind === 'transfer_sale'
                      ? t('property.priceTransfer')
                      : label('transactions', kind)}
                  </span>
                </p>
              ))}
              <p className="flex flex-wrap gap-4 pt-1 text-sm text-slate-800">
                <span>{label('propertyKinds', property.kind)}</span>
                {property.rooms && <span>{property.rooms}</span>}
                {property.area_gross && (
                  <span>
                    {property.area_gross} {t('common.m2')} brüt
                  </span>
                )}
                {property.area_net && (
                  <span>
                    {property.area_net} {t('common.m2')} net
                  </span>
                )}
                {property.floor !== null && <span>{property.floor}. kat</span>}
              </p>
            </Card>
            {shownDetails.length > 0 && (
              <Card>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                  {shownDetails.map((field) => (
                    <div key={field.key}>
                      <dt className="text-slate-600">{t(`details.${field.key}` as never)}</dt>
                      <dd className="font-medium text-slate-900">
                        {detailText(
                          'group' in field ? field.group : undefined,
                          property.details[field.key],
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </Card>
            )}
            {property.description && (
              <Card className="whitespace-pre-wrap text-sm text-slate-800">
                {property.description}
              </Card>
            )}
            <Card className="space-y-3">
              <p>
                <span className="block text-sm text-slate-600">{t('publicPage.contact')}</span>
                <span className="font-semibold text-brand-900">{property.agent}</span>
                <span className="block text-sm text-slate-700">{property.office}</span>
              </p>
              {phone && (
                <div className="flex gap-3">
                  <a
                    href={`tel:${phone}`}
                    className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-brand-800 font-semibold text-white"
                  >
                    <Phone className="size-5" aria-hidden="true" />
                    {formatPhone(phone)}
                  </a>
                  <a
                    href={`https://wa.me/${phone.slice(1)}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={t('publicPage.whatsapp')}
                    className="flex min-h-12 items-center justify-center rounded-xl border border-slate-300 px-4 text-brand-800"
                  >
                    <MessageCircle className="size-5" aria-hidden="true" />
                  </a>
                </div>
              )}
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
