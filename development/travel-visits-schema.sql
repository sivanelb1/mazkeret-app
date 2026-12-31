begin;
create table public.travel_visits (
 user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
 country_code text not null check(country_code ~ '^[A-Z]{2}$'),
 city_id text not null default '' check(char_length(city_id)<=200),
 city_name text not null default '' check(char_length(city_name)<=200),
 created_at timestamptz not null default now(),
 primary key(user_id,country_code,city_id),
 check ((city_id='' and city_name='') or (city_id<>'' and city_name<>''))
);
alter table public.travel_visits enable row level security;
revoke all on public.travel_visits from public,anon,authenticated;
grant select,insert,delete on public.travel_visits to authenticated;
create policy travel_read on public.travel_visits for select to authenticated using ((select auth.uid())=user_id);
create policy travel_add on public.travel_visits for insert to authenticated with check ((select auth.uid())=user_id);
create policy travel_remove on public.travel_visits for delete to authenticated using ((select auth.uid())=user_id);
commit;