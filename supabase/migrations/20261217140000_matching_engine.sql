-- M5: matching engine (FR-MATCH-01..08). Runs in the database instead of an Edge Function so the
-- same rules are covered by pgTAP and nothing leaves the database.
--
-- Flow: a change to a property, request or request region queues one match_job per target
-- (de-duplicated by match_jobs_pending_idx); pg_cron drains the queue every minute.
-- A pair qualifies when the hard criteria hold (same office, same kind, a shared transaction,
-- active and not deleted, price within budget + 10 %, inside one of the requested regions) and the
-- score reaches app.match_threshold(). A match that stops qualifying keeps its row and workflow
-- status and only gets invalid_at (§9.4); it comes back if it qualifies again.
-- Notifications: the request owner gets the match; the property's agent, when it is someone
-- else, only learns that the property has a match, never whose client (FR-MATCH-08).

-- ---------------------------------------------------------------------------------------------
-- Scoring
-- ---------------------------------------------------------------------------------------------

create function app.match_threshold() returns smallint
language sql
immutable
set search_path = ''
as $$ select 50::smallint $$;

-- Price of the property for the transactions the request shares with it: the cheapest priced
-- one; null when only unpriced transactions (swap) are shared
create function app.match_price(p public.properties, p_transactions text[]) returns numeric
language sql
immutable
set search_path = ''
as $$
  select min(case t
               when 'sale' then p.price_sale
               when 'rent' then p.price_rent
               when 'transfer_sale' then p.price_transfer
               when 'transfer_rent' then p.price_transfer
             end)
  from unnest(p.transactions) as t
  where t = any (p_transactions)
$$;

-- Whether a requested feature is present in the property's details
create function app.has_feature(p_details jsonb, p_feature text) returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_feature
           when 'parking' then coalesce(p_details ->> 'parking', 'none') <> 'none'
           else coalesce(p_details -> p_feature = 'true'::jsonb, false)
         end
$$;

-- Every qualifying pair of the office, optionally narrowed to one property or one request.
-- Weights: kind + transaction 30, budget 25, area 15, rooms 10, region 10, features 10.
-- A tag means "the client asked for this and it fits"; criteria the client left open score full
-- points without a tag, so tags stay meaningful to show.
create function app.match_pairs(
  p_org_id uuid,
  p_property_id uuid default null,
  p_request_id uuid default null
) returns table (
  request_id uuid,
  property_id uuid,
  score smallint,
  tags text[],
  score_detail jsonb
)
language sql
stable
set search_path = ''
as $$
  with pairs as (
    select
      r.id as request_id,
      p.id as property_id,
      app.match_price(p, r.transactions) as price,
      coalesce(p.area_net, p.area_gross) as area,
      r.budget_min, r.budget_max, r.area_min, r.area_max,
      r.rooms as wanted_rooms, p.rooms,
      exists (
        select 1 from public.request_regions rr
        where rr.request_id = r.id and rr.deleted_at is null
      ) as has_regions,
      coalesce(r.preferences -> 'required_features', '[]'::jsonb) as features,
      p.details
    from public.requests r
    join public.properties p
      on p.org_id = r.org_id
     and p.kind = r.kind
     and p.transactions && r.transactions
    where r.org_id = p_org_id
      and (p_property_id is null or p.id = p_property_id)
      and (p_request_id is null or r.id = p_request_id)
      and r.status = 'active' and r.deleted_at is null
      and p.status = 'active' and p.deleted_at is null
      -- Region: inside one of the requested areas, at the level the client gave
      and (
        not exists (
          select 1 from public.request_regions rr
          where rr.request_id = r.id and rr.deleted_at is null
        )
        or exists (
          select 1 from public.request_regions rr
          where rr.request_id = r.id and rr.deleted_at is null
            and rr.province_id = p.province_id
            and (rr.district_id is null or rr.district_id = p.district_id)
            and (rr.neighborhood_id is null or rr.neighborhood_id = p.neighborhood_id)
        )
      )
  ),
  parts as (
    select
      pairs.*,
      -- Hard: more than 10 % over budget never qualifies
      (budget_max is null or price is null or price <= budget_max * 1.10) as within_budget,
      case
        when budget_min is null and budget_max is null then 25
        when price is null then 15
        when (budget_min is null or price >= budget_min)
         and (budget_max is null or price <= budget_max) then 25
        when budget_max is not null and price > budget_max then 10
        else 15
      end as budget_points,
      case
        when area_min is null and area_max is null then 15
        when area is null then 7
        when (area_min is null or area >= area_min) and (area_max is null or area <= area_max)
          then 15
        when (area_min is null or area >= area_min * 0.9)
         and (area_max is null or area <= area_max * 1.1) then 7
        else 0
      end as area_points,
      case
        when wanted_rooms is null or cardinality(wanted_rooms) = 0 then 10
        when rooms is null then 5
        when rooms = any (wanted_rooms) then 10
        else 0
      end as room_points,
      (
        select count(*) filter (where app.has_feature(details, f))::numeric
               / nullif(count(*), 0)
        from jsonb_array_elements_text(features) as f
      ) as feature_share
    from pairs
  ),
  scored as (
    select
      parts.*,
      round(10 * coalesce(feature_share, 1))::int as feature_points
    from parts
    where within_budget
  )
  select
    request_id,
    property_id,
    (30 + budget_points + area_points + room_points + 10 + feature_points)::smallint as score,
    array['kind', 'transaction']
      || case when (budget_min is not null or budget_max is not null) and budget_points = 25
              then array['budget'] else '{}' end
      || case when (area_min is not null or area_max is not null) and area_points = 15
              then array['area'] else '{}' end
      || case when cardinality(wanted_rooms) > 0 and room_points = 10
              then array['rooms'] else '{}' end
      || case when has_regions then array['region'] else '{}' end
      || case when feature_share = 1 then array['features'] else '{}' end
      as tags,
    jsonb_build_object(
      'base', 30, 'budget', budget_points, 'area', area_points, 'rooms', room_points,
      'region', 10, 'features', feature_points
    ) as score_detail
  from scored
  where 30 + budget_points + area_points + room_points + 10 + feature_points
        >= app.match_threshold()
$$;

-- ---------------------------------------------------------------------------------------------
-- Applying a job
-- ---------------------------------------------------------------------------------------------

-- Recomputes the matches of one property, one request or the whole office (target 'org').
-- Returns the number of new matches.
create function app.run_match_job(p_org_id uuid, p_target_type text, p_target_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_property uuid := case when p_target_type = 'property' then p_target_id end;
  v_request uuid := case when p_target_type = 'request' then p_target_id end;
  v_new integer;
begin
  if to_regclass('pg_temp.match_result') is null then
    create temp table match_result (
      request_id uuid, property_id uuid, score smallint, tags text[], score_detail jsonb
    ) on commit drop;
  end if;
  truncate pg_temp.match_result;
  insert into pg_temp.match_result
    select * from app.match_pairs(p_org_id, v_property, v_request);

  -- Pairs that stopped qualifying keep their status; only invalid_at is set
  update public.matches m
  set invalid_at = now()
  where m.org_id = p_org_id
    and m.invalid_at is null
    and (v_property is null or m.property_id = v_property)
    and (v_request is null or m.request_id = v_request)
    and not exists (
      select 1 from pg_temp.match_result x
      where x.request_id = m.request_id and x.property_id = m.property_id
    );

  -- Existing pairs: refresh the score and clear invalid_at, only when something changed
  update public.matches m
  set score = x.score, tags = x.tags, score_detail = x.score_detail, invalid_at = null
  from pg_temp.match_result x
  where m.request_id = x.request_id and m.property_id = x.property_id
    and (m.score, m.tags, m.score_detail, m.invalid_at)
        is distinct from (x.score, x.tags, x.score_detail, null::timestamptz);

  -- New pairs, with their notifications
  with inserted as (
    insert into public.matches (org_id, request_id, property_id, score, tags, score_detail)
    select p_org_id, x.request_id, x.property_id, x.score, x.tags, x.score_detail
    from pg_temp.match_result x
    on conflict (request_id, property_id) do nothing
    returning id, request_id, property_id, owner_id, score
  ),
  to_owner as (
    insert into public.notifications (org_id, user_id, kind, payload)
    select p_org_id, i.owner_id, 'match',
           jsonb_build_object(
             'match_id', i.id, 'request_id', i.request_id, 'property_id', i.property_id,
             'score', i.score
           )
    from inserted i
    join public.profiles pr on pr.id = i.owner_id and pr.is_active
    returning 1
  ),
  to_agent as (
    -- FR-MATCH-08: the property only, never the request, the client or its owner
    insert into public.notifications (org_id, user_id, kind, payload)
    select p_org_id, p.agent_id, 'property_match', jsonb_build_object('property_id', p.id)
    from inserted i
    join public.properties p on p.id = i.property_id
    join public.profiles pr on pr.id = p.agent_id and pr.is_active
    where p.agent_id <> i.owner_id
    returning 1
  )
  select count(*) into v_new from inserted;

  update public.matches m
  set notified_at = now()
  where m.org_id = p_org_id and m.notified_at is null
    and (v_property is null or m.property_id = v_property)
    and (v_request is null or m.request_id = v_request);

  return v_new;
end;
$$;

-- Drains the queue; one job's failure never blocks the others. Three attempts per job.
create function app.process_match_jobs(p_limit integer default 200) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  job public.match_jobs;
  done integer := 0;
begin
  for job in
    update public.match_jobs j
    set status = 'running', attempts = j.attempts + 1, updated_at = now()
    where j.id in (
      select id from public.match_jobs
      where status = 'pending'
      order by created_at
      limit p_limit
      for update skip locked
    )
    returning j.*
  loop
    begin
      perform app.run_match_job(job.org_id, job.target_type, job.target_id);
      update public.match_jobs set status = 'done', error = null, updated_at = now()
      where id = job.id;
      done := done + 1;
    exception when others then
      update public.match_jobs
      set status = case
                     when job.attempts >= 3
                       or exists (
                         select 1 from public.match_jobs o
                         where o.target_type = job.target_type
                           and o.target_id = job.target_id
                           and o.status = 'pending'
                       )
                     then 'failed' else 'pending'
                   end,
          error = left(sqlerrm, 4000),
          updated_at = now()
      where id = job.id;
    end;
  end loop;

  -- Finished jobs are only an audit trail; keep a week
  delete from public.match_jobs
  where status = 'done' and updated_at < now() - interval '7 days';

  return done;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Queueing
-- ---------------------------------------------------------------------------------------------

create function app.enqueue_match_job() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text := case tg_table_name when 'properties' then 'property' else 'request' end;
  -- to_jsonb: plpgsql would resolve new.request_id even on tables without it
  v_target uuid := (to_jsonb(new) ->> case tg_table_name
                                        when 'request_regions' then 'request_id'
                                        else 'id'
                                      end)::uuid;
begin
  insert into public.match_jobs (org_id, target_type, target_id, reason)
  values (new.org_id, v_type, v_target, tg_table_name || ':' || lower(tg_op))
  on conflict (target_type, target_id) where status = 'pending' do nothing;
  return null;
end;
$$;

create trigger queue_match after insert or update of
  kind, transactions, price_sale, price_rent, price_transfer, status, rooms, area_gross,
  area_net, details, province_id, district_id, neighborhood_id, deleted_at
  on public.properties
  for each row execute function app.enqueue_match_job();

create trigger queue_match after insert or update of
  kind, transactions, budget_min, budget_max, area_min, area_max, rooms, preferences, status,
  deleted_at, owner_id
  on public.requests
  for each row execute function app.enqueue_match_job();

create trigger queue_match after insert or update on public.request_regions
  for each row execute function app.enqueue_match_job();

select cron.schedule('match-jobs', '* * * * *', $$select app.process_match_jobs()$$);

-- Server only: neither clients nor the service role call the engine directly
revoke execute on function
  app.match_threshold(), app.match_price(public.properties, text[]),
  app.has_feature(jsonb, text), app.match_pairs(uuid, uuid, uuid),
  app.run_match_job(uuid, text, uuid), app.process_match_jobs(integer)
  from authenticated, service_role;

-- Platform-wide defaults grant EXECUTE on new functions to anon (see 20261113140100)
revoke execute on all functions in schema app from public, anon;
