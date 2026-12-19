// One property: facts, details, private terms (agent + admin), owners, matches, change requests
import { formatPhone } from '@app/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { BadgeCheck, Lock, MessageSquarePlus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { to } from '../../app/paths.ts';
import { useMe } from '../../app/session.tsx';
import { Badge, Button, Card, Notice, TextArea } from '../../components/ui.tsx';
import { db } from '../../data/db.ts';
import { supabase } from '../../data/supabase.ts';
import { deleteRow, insertRow, updateRow } from '../../data/write.ts';
import { formatDate, formatMoney, label, t, tf } from '../../i18n/index.ts';
import { AiDraft } from '../ai/AiDraft.tsx';
import { detailText, listingFacts } from '../ai/facts.ts';
import { ReminderForm } from '../persons/PersonDetailPage.tsx';
import { PageTop, Section } from '../shared/PageTop.tsx';
import { PersonPicker } from '../shared/PersonPicker.tsx';
import { useRegionLabel } from '../shared/regions.ts';
import { useMembers } from '../shared/useMembers.ts';
import { detailFields } from './detailFields.ts';
import { mainPrice } from './PropertyCard.tsx';
import { ChangeRequestsSection } from './ChangeRequestsSection.tsx';
import { HistorySection } from './HistorySection.tsx';
import { PhotosSection } from './PhotosSection.tsx';
import { ShareSection } from './ShareSection.tsx';

const staleMs = 30 * 24 * 60 * 60 * 1000;

export function PropertyDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { profile } = useMe();
  const members = useMembers();
  const property = useLiveQuery(() => db.properties.get(id), [id]);
  const secret = useLiveQuery(() => db.property_private.get(id), [id]);
  const region = useRegionLabel(property);
  const [interest, setInterest] = useState<number | null>(null);
  const [noting, setNoting] = useState(false);
  const [reminding, setReminding] = useState(false);

  useEffect(() => {
    if (!navigator.onLine || !property?.version) return;
    void supabase.rpc('property_interest_count', { p_property_id: id }).then(({ data }) => {
      if (typeof data === 'number') setInterest(data);
    });
  }, [id, property?.version]);

  if (!property) return null;
  const canEdit = property.agent_id === profile.id || profile.role === 'admin';
  const stale =
    property.last_checked_at && Date.now() - Date.parse(property.last_checked_at) > staleMs;
  const details = property.details as Record<string, unknown>;
  const shownDetails = detailFields[property.kind].filter(
    (field) => details[field.key] !== undefined,
  );

  async function remove() {
    if (!window.confirm(t('common.confirmDelete'))) return;
    await deleteRow('properties', id);
    void navigate(-1);
  }

  // First line of the draft is the title, the rest the description
  async function applyListing(text: string) {
    if ((property?.title || property?.description) && !window.confirm(t('ai.confirmReplace'))) {
      return;
    }
    const [first = '', ...rest] = text.split('\n');
    await updateRow('properties', id, {
      title: first.trim().slice(0, 200) || null,
      description: rest.join('\n').trim().slice(0, 10000) || null,
    });
  }

  return (
    <>
      <PageTop
        title={property.title || region || label('propertyKinds', property.kind)}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span>{property.code ? `#${property.code}` : t('common.notSynced')}</span>
            <Badge tone={property.status === 'active' ? 'success' : 'accent'}>
              {label('propertyStatuses', property.status)}
            </Badge>
            {property.agent_id !== profile.id && (
              <span>
                {t('property.agent')}: {members.get(property.agent_id)?.name ?? '—'}
              </span>
            )}
          </span>
        }
        action={
          canEdit && (
            <Link
              to={to.propertyEdit(id)}
              aria-label={t('common.edit')}
              className="flex size-11 items-center justify-center rounded-full text-brand-800 hover:bg-brand-50"
            >
              <Pencil className="size-5" aria-hidden="true" />
            </Link>
          )
        }
      />

      <div className="space-y-3 px-4">
        <Card className="space-y-1">
          <p className="text-2xl font-bold text-brand-900">{mainPrice(property)}</p>
          <p className="text-sm text-slate-600">
            {label('propertyKinds', property.kind)} ·{' '}
            {property.transactions.map((v) => label('transactions', v)).join(', ')}
          </p>
          {property.transactions.length > 1 && (
            <p className="text-sm text-slate-700">
              {property.price_sale
                ? `${label('transactions', 'sale')}: ${formatMoney(property.price_sale)} `
                : ''}
              {property.price_rent
                ? `${label('transactions', 'rent')}: ${formatMoney(property.price_rent)} `
                : ''}
              {property.price_transfer
                ? `${t('property.priceTransfer')}: ${formatMoney(property.price_transfer)}`
                : ''}
            </p>
          )}
          {region && <p className="text-slate-800">{region}</p>}
          {property.address && <p className="text-sm text-slate-600">{property.address}</p>}
          <p className="flex gap-4 pt-1 text-sm text-slate-800">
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
            {property.floor !== null && property.floor !== undefined && (
              <span>{property.floor}. kat</span>
            )}
          </p>
          {interest !== null && interest > 0 && (
            <p className="pt-1">
              <Badge tone="brand">{tf('property.interest', { n: interest })}</Badge>
            </p>
          )}
        </Card>

        {stale && canEdit && (
          <Notice>
            {t('property.staleHint')}{' '}
            <button
              type="button"
              className="font-semibold underline"
              onClick={() =>
                void updateRow('properties', id, { last_checked_at: new Date().toISOString() })
              }
            >
              {t('property.checked')}
            </button>
          </Notice>
        )}
        {canEdit && !stale && (
          <Button
            variant="secondary"
            icon={BadgeCheck}
            className="w-full"
            onClick={() =>
              void updateRow('properties', id, { last_checked_at: new Date().toISOString() })
            }
          >
            {t('property.checked')} · {formatDate(property.last_checked_at)}
          </Button>
        )}

        {shownDetails.length > 0 && (
          <Card>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              {shownDetails.map((field) => (
                <div key={field.key}>
                  <dt className="text-slate-600">{t(`details.${field.key}` as never)}</dt>
                  <dd className="font-medium text-slate-900">
                    {detailText('group' in field ? field.group : undefined, details[field.key])}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
        )}
        {property.description && (
          <Card className="whitespace-pre-wrap text-sm text-slate-800">{property.description}</Card>
        )}

        {secret && (
          <Card className="space-y-1 border-accent-200 bg-accent-50 text-sm text-accent-900">
            <p className="flex items-center gap-1.5 font-semibold">
              <Lock className="size-4" aria-hidden="true" />
              {t('property.private')}
            </p>
            {secret.min_price_sale && (
              <p>
                {t('property.minPriceSale')}: {formatMoney(secret.min_price_sale)}
              </p>
            )}
            {secret.min_price_rent && (
              <p>
                {t('property.minPriceRent')}: {formatMoney(secret.min_price_rent)}
              </p>
            )}
            {secret.commission_buyer_rate !== null && (
              <p>
                {t('property.commissionBuyer')}: %{secret.commission_buyer_rate}
              </p>
            )}
            {secret.commission_seller_rate !== null && (
              <p>
                {t('property.commissionSeller')}: %{secret.commission_seller_rate}
              </p>
            )}
            {secret.negotiation_note && (
              <p className="whitespace-pre-wrap">{secret.negotiation_note}</p>
            )}
          </Card>
        )}
      </div>

      {canEdit && property.version > 0 && (
        <Section title={t('ai.title')}>
          <AiDraft
            kind="listing"
            start={t('ai.listing')}
            buildFacts={() => listingFacts(property, region)}
            apply={{ label: t('ai.applyListing'), run: applyListing }}
          />
        </Section>
      )}
      {property.version > 0 && <PhotosSection propertyId={id} canEdit={canEdit} />}
      {canEdit && property.version > 0 && <ChangeRequestsSection propertyId={id} />}
      {canEdit && <OwnersSection propertyId={id} />}
      {canEdit && property.version > 0 && <ShareSection propertyId={id} />}
      {property.version > 0 && <HistorySection propertyId={id} />}

      {canEdit ? (
        <Section
          title={t('person.reminders')}
          action={
            !reminding && (
              <Button variant="ghost" icon={Plus} onClick={() => setReminding(true)}>
                {t('person.addReminder')}
              </Button>
            )
          }
        >
          {reminding && (
            <ReminderForm target={{ property_id: id }} onDone={() => setReminding(false)} />
          )}
        </Section>
      ) : (
        <Section title={t('property.readOnly')}>
          {noting ? (
            <ChangeRequestForm propertyId={id} onDone={() => setNoting(false)} />
          ) : (
            <Button variant="secondary" icon={MessageSquarePlus} onClick={() => setNoting(true)}>
              {t('create.note')}
            </Button>
          )}
        </Section>
      )}

      {canEdit && (
        <div className="px-4 pt-8">
          <Button
            variant="secondary"
            icon={Trash2}
            className="w-full text-red-700"
            onClick={() => void remove()}
          >
            {t('common.delete')}
          </Button>
        </div>
      )}
    </>
  );
}

function OwnersSection({ propertyId }: { propertyId: string }) {
  const [picking, setPicking] = useState(false);
  const owners = useLiveQuery(async () => {
    const links = (
      await db.property_owners.where('property_id').equals(propertyId).toArray()
    ).filter((o) => !o.deleted_at);
    return Promise.all(
      links.map(async (link) => ({ link, person: await db.persons.get(link.person_id) })),
    );
  }, [propertyId]);

  async function add(personId: string) {
    setPicking(false);
    if (owners?.some((o) => o.link.person_id === personId)) return;
    await insertRow('property_owners', {
      property_id: propertyId,
      person_id: personId,
      is_contact: !owners?.length,
    });
    const person = await db.persons.get(personId);
    if (person && !person.roles.includes('owner'))
      await updateRow('persons', personId, { roles: [...person.roles, 'owner'] });
  }

  return (
    <Section
      title={t('property.owners')}
      action={
        !picking && (
          <Button variant="ghost" icon={Plus} onClick={() => setPicking(true)}>
            {t('property.addOwner')}
          </Button>
        )
      }
    >
      {picking && <PersonPicker onPick={(personId) => void add(personId)} />}
      {owners?.length === 0 && !picking && (
        <p className="text-sm text-slate-600">{t('property.noOwners')}</p>
      )}
      <ul className="space-y-2">
        {(owners ?? []).map(({ link, person }) => (
          <li
            key={link.id}
            className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3"
          >
            <Link to={to.person(link.person_id)} className="min-w-0 flex-1">
              <span className="block font-semibold text-brand-900">{person?.name ?? '—'}</span>
              {person?.phone1_e164 && (
                <span className="text-sm text-slate-600">{formatPhone(person.phone1_e164)}</span>
              )}
            </Link>
            {link.is_contact && <Badge tone="brand">{t('property.contact')}</Badge>}
            <button
              type="button"
              aria-label={t('common.delete')}
              onClick={() => void deleteRow('property_owners', link.id)}
              className="flex size-11 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

// FR-PROP-13: a colleague asks the agent to fix something instead of editing. Online only:
// change requests are not part of the offline copy.
function ChangeRequestForm({ propertyId, onDone }: { propertyId: string; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  async function send() {
    // One request per tap: a second one while the first is on its way would be a duplicate
    if (!note.trim() || state === 'sending' || state === 'sent') return;
    setState('sending');
    const { error } = await supabase
      .from('property_change_requests')
      .insert({ property_id: propertyId, note: note.trim() });
    setState(error ? 'failed' : 'sent');
    if (!error) setTimeout(onDone, 1500);
  }
  return (
    <div className="space-y-3">
      <TextArea
        label={t('person.note')}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={2000}
      />
      {state === 'sent' && <Notice>{t('common.saved')}</Notice>}
      {state === 'failed' && <Notice tone="error">{t('team.errors.generic')}</Notice>}
      <div className="flex gap-3">
        <Button variant="secondary" className="flex-1" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button
          className="flex-1"
          disabled={state === 'sending' || state === 'sent'}
          onClick={() => void send()}
        >
          {state === 'sending' ? t('common.wait') : t('common.save')}
        </Button>
      </div>
    </div>
  );
}
