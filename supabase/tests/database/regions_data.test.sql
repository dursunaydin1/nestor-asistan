-- Real province / district / neighbourhood data (20261219090000_regions_data.sql)
begin;
select plan(6);

select is(
  (select count(*)::int from public.provinces where id between 1 and 81),
  81,
  'all 81 provinces, coded by plate number'
);
select is(
  (select count(*)::int from public.districts where id < 90000),
  973,
  'all 973 districts'
);
select is(
  (select count(*)::int from public.districts where province_id = 34),
  39,
  'İstanbul has its 39 districts'
);
select ok(
  exists (
    select 1 from public.neighborhoods n
    join public.districts d on d.id = n.district_id
    where d.province_id = 34 and d.name = 'Kadıköy' and n.name = 'Caferağa'
  ),
  'Caferağa sits in Kadıköy, İstanbul'
);
select is(
  (select count(*)::int from public.neighborhoods
   where id >= 1000000 and id < 9000000 and name not like '% Köyü'),
  0,
  'villages carry their own code range and the Köyü suffix'
);
select is(
  (select count(*)::int from public.neighborhoods where id < 9000000 and name like '%-İ %'),
  0,
  'Ottoman compound suffixes are lower case'
);

select * from finish();
rollback;
