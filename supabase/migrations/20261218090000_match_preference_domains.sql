-- Matching ignores preferences the client's schema would refuse (out-of-range ages and floors,
-- unknown zoning types), and a listing that does not say whether its deed is shared scores
-- half for "no shared deed", like every other wish it does not answer.

-- An integer JSON number within [p_min, p_max], or null for anything else
create function app.json_int_in(p_value jsonb, p_min int, p_max int) returns int
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(p_value) = 'number'
     and p_value::text::numeric = trunc(p_value::text::numeric)
     and p_value::text::numeric between p_min and p_max
    then p_value::text::numeric::int
  end
$$;

create or replace function app.match_pairs(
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
      -- Only a JSON array counts; anything else (written past the client) is no preference
      case when jsonb_typeof(r.preferences -> 'required_features') = 'array'
           then r.preferences -> 'required_features' else '[]'::jsonb end as features,
      -- Out-of-range or fractional numbers (the client's schema would refuse them) are no wish
      app.json_int_in(r.preferences -> 'max_building_age', 0, 300) as max_age,
      app.json_int_in(r.preferences -> 'floor_min', -10, 200) as floor_min,
      app.json_int_in(r.preferences -> 'floor_max', -10, 200) as floor_max,
      -- Only the known zoning types count; none left means no zoning wish
      (
        select jsonb_agg(z)
        from jsonb_array_elements_text(
          case when jsonb_typeof(r.preferences -> 'zoning') = 'array'
               then r.preferences -> 'zoning' else '[]'::jsonb end
        ) as z
        where z in ('residential', 'commercial', 'mixed', 'industrial', 'tourism',
                    'agricultural', 'unzoned', 'other')
      ) as zoning,
      r.preferences -> 'shared_deed_ok' = 'false'::jsonb as no_shared_deed,
      p.kind as property_kind,
      p.floor,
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
      ) as feature_share,
      jsonb_array_length(features) as feature_count,
      -- Further wishes, each 1 when it fits, 0.5 when the listing does not say, 0 otherwise;
      -- null when the client left it open (or it does not apply to the kind)
      case
        when max_age is null or property_kind not in ('residential', 'commercial') then null
        when app.json_number(details -> 'building_age') is null then 0.5
        when app.json_number(details -> 'building_age') <= max_age then 1
        else 0
      end as age_fit,
      case
        when (floor_min is null and floor_max is null)
          or property_kind not in ('residential', 'commercial') then null
        when floor is null then 0.5
        when (floor_min is null or floor >= floor_min)
         and (floor_max is null or floor <= floor_max) then 1
        else 0
      end as floor_fit,
      case
        when zoning is null or property_kind not in ('land', 'agricultural') then null
        when details ->> 'zoning' is null then 0.5
        when zoning ? (details ->> 'zoning') then 1
        else 0
      end as zoning_fit,
      case
        when not coalesce(no_shared_deed, false)
          or property_kind not in ('land', 'agricultural') then null
        when details -> 'shared_deed' = 'true'::jsonb then 0
        when details -> 'shared_deed' = 'false'::jsonb then 1
        else 0.5
      end as deed_fit
    from pairs
  ),
  scored as (
    select
      parts.*,
      round(10 * coalesce(
        (coalesce(feature_share * feature_count, 0)
          + coalesce(age_fit, 0) + coalesce(floor_fit, 0)
          + coalesce(zoning_fit, 0) + coalesce(deed_fit, 0))
        / nullif(
            feature_count
            + (age_fit is not null)::int + (floor_fit is not null)::int
            + (zoning_fit is not null)::int + (deed_fit is not null)::int,
            0),
        1))::int as feature_points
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
      || case when age_fit = 1 then array['age'] else '{}' end
      || case when floor_fit = 1 then array['floor'] else '{}' end
      || case when zoning_fit = 1 then array['zoning'] else '{}' end
      || case when deed_fit = 1 then array['deed'] else '{}' end
      as tags,
    jsonb_build_object(
      'base', 30, 'budget', budget_points, 'area', area_points, 'rooms', room_points,
      'region', 10, 'features', feature_points
    ) as score_detail
  from scored
  where 30 + budget_points + area_points + room_points + 10 + feature_points
        >= app.match_threshold()
$$;

revoke execute on function app.json_int_in(jsonb, int, int), app.match_pairs(uuid, uuid, uuid)
  from authenticated, service_role;

-- Platform-wide defaults grant EXECUTE on new functions to anon (see 20261113140100)
revoke execute on all functions in schema app from public, anon;
