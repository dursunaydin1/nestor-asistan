// A request with its criteria and matching properties (FR-MATCH-01..07)
import { matchStatuses } from '@app/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { Pencil, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { to } from '../../app/paths.ts';
import { useMe } from '../../app/session.tsx';
import { Badge, Button, Card } from '../../components/ui.tsx';
import { db, type Match, type Request } from '../../data/db.ts';
import { deleteRow, updateRow } from '../../data/write.ts';
import { formatMoney, label, t, tf } from '../../i18n/index.ts';
import { AiDraft } from '../ai/AiDraft.tsx';
import { messageFacts } from '../ai/facts.ts';
import { PageTop, Section } from '../shared/PageTop.tsx';
import { useRegionLabel, type RegionPath } from '../shared/regions.ts';
import { PropertyCard } from '../properties/PropertyCard.tsx';

function RegionLine({ region }: { region: RegionPath }) {
  return <li>{useRegionLabel(region)}</li>;
}

function range(min: number | null, max: number | null, format: (n: number) => string) {
  if (min && max) return `${format(min)} – ${format(max)}`;
  if (max) return `≤ ${format(max)}`;
  if (min) return `≥ ${format(min)}`;
  return null;
}

export function RequestDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const request = useLiveQuery(() => db.requests.get(id), [id]);
  const person = useLiveQuery(
    () => (request ? db.persons.get(request.person_id) : undefined),
    [request?.person_id],
  );
  const regions = useLiveQuery(
    async () =>
      (await db.request_regions.where('request_id').equals(id).toArray()).filter(
        (r) => !r.deleted_at,
      ),
    [id],
  );
  const matches = useLiveQuery(
    async () =>
      (await db.matches.where('request_id').equals(id).toArray()).sort(
        (a, b) =>
          Number(Boolean(a.invalid_at)) - Number(Boolean(b.invalid_at)) || b.score - a.score,
      ),
    [id],
  );
  if (!request) return null;

  const budget = range(request.budget_min, request.budget_max, formatMoney);
  const area = range(request.area_min, request.area_max, (n) => `${n} ${t('common.m2')}`);

  async function remove() {
    if (!window.confirm(t('common.confirmDelete'))) return;
    await deleteRow('requests', id);
    void navigate(-1);
  }

  const prefs = request.preferences;
  const floors =
    prefs.floor_min !== undefined || prefs.floor_max !== undefined
      ? tf('request.floorRange', { min: prefs.floor_min ?? '…', max: prefs.floor_max ?? '…' })
      : null;
  const wishes = [
    prefs.max_building_age !== undefined
      ? tf('request.maxAgeText', { n: prefs.max_building_age })
      : null,
    floors,
    prefs.zoning?.length ? prefs.zoning.map((z) => label('options.zoning', z)).join(', ') : null,
    prefs.shared_deed_ok === false ? t('request.sharedDeedNo') : null,
  ].filter((wish): wish is string => wish !== null);
  return (
    <>
      <PageTop
        title={`${label('propertyKinds', request.kind)} · ${request.transactions.map((v) => label('transactions', v)).join(', ')}`}
        subtitle={
          person && (
            <Link to={to.person(person.id)} className="font-semibold text-brand-800 underline">
              {person.name}
            </Link>
          )
        }
        action={
          <Link
            to={to.requestEdit(id)}
            aria-label={t('common.edit')}
            className="flex size-11 items-center justify-center rounded-full text-brand-800 hover:bg-brand-50"
          >
            <Pencil className="size-5" aria-hidden="true" />
          </Link>
        }
      />
      <div className="px-4">
        <Card className="space-y-2 text-sm">
          <p>
            <Badge tone={request.status === 'active' ? 'brand' : 'neutral'}>
              {label('requestStatuses', request.status)}
            </Badge>{' '}
            <Badge tone={request.urgency === 'high' ? 'danger' : 'neutral'}>
              {label('urgencies', request.urgency)}
            </Badge>
          </p>
          {budget && <p>{budget}</p>}
          {area && <p>{area}</p>}
          {request.rooms?.length ? <p>{request.rooms.join(', ')}</p> : null}
          {regions?.length ? (
            <ul className="list-inside list-disc text-slate-700">
              {regions.map((region) => (
                <RegionLine key={region.id} region={region} />
              ))}
            </ul>
          ) : (
            <p className="text-slate-600">{t('request.noRegions')}</p>
          )}
          {request.preferences.required_features?.length ? (
            <p>
              {request.preferences.required_features
                .map((f) => label('requestFeatures', f))
                .join(', ')}
            </p>
          ) : null}
          {wishes.length > 0 && <p>{wishes.join(' · ')}</p>}
          {request.notes && <p className="whitespace-pre-wrap text-slate-700">{request.notes}</p>}
        </Card>
      </div>

      <Section title={t('request.matches')}>
        {matches?.length === 0 && (
          <p className="text-sm text-slate-600">{t('request.noMatches')}</p>
        )}
        <ul className="space-y-3">
          {(matches ?? []).map((match) => (
            <MatchItem key={match.id} match={match} request={request} customerName={person?.name} />
          ))}
        </ul>
      </Section>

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
    </>
  );
}

function MatchItem({
  match,
  request,
  customerName,
}: {
  match: Match;
  request: Request;
  customerName: string | undefined;
}) {
  const { profile, office } = useMe();
  const property = useLiveQuery(() => db.properties.get(match.property_id), [match.property_id]);
  const propertyRegion = useRegionLabel(property);
  return (
    <li className={match.invalid_at ? 'opacity-60' : undefined}>
      {property && <PropertyCard property={property} />}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Badge tone="accent">{tf('request.score', { n: match.score })}</Badge>
        {match.invalid_at && <Badge tone="danger">{t('request.invalid')}</Badge>}
        <select
          aria-label={t('person.status')}
          value={match.status}
          onChange={(event) => void updateRow('matches', match.id, { status: event.target.value })}
          className="ml-auto min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm"
        >
          {matchStatuses.map((value) => (
            <option key={value} value={value}>
              {label('matchStatuses', value)}
            </option>
          ))}
        </select>
      </div>
      {property && !match.invalid_at && (
        <div className="mt-2">
          <AiDraft
            kind="message"
            compact
            start={t('ai.message')}
            buildFacts={() =>
              messageFacts({
                property,
                propertyRegion,
                request,
                customerName,
                agentName: profile.name,
                officeName: office?.name,
              })
            }
          />
        </div>
      )}
    </li>
  );
}
