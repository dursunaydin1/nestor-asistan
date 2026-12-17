-- Local development only: a handful of sample regions so the forms have something to pick after
-- `supabase db reset`. Synthetic; the real dataset is loaded with scripts/import-regions.
-- Same rows as e2e/support.ts seedRegions(); pgTAP uses codes above 9000 to stay clear of them.
insert into public.provinces (id, name, name_normalized) values
  (34, 'İSTANBUL', 'istanbul')
on conflict (id) do nothing;
insert into public.districts (id, province_id, name, name_normalized) values
  (1001, 34, 'KADIKÖY', 'kadıköy'),
  (1002, 34, 'ÜSKÜDAR', 'üsküdar')
on conflict (id) do nothing;
insert into public.neighborhoods (id, district_id, name, name_normalized) values
  (100101, 1001, 'Caferağa', 'caferağa'),
  (100102, 1001, 'Moda', 'moda'),
  (100201, 1002, 'Kuzguncuk', 'kuzguncuk')
on conflict (id) do nothing;
