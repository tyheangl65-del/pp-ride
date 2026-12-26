-- PP Ride: admin-assigned drivers, driver profiles and customer ratings.
create table if not exists public.driver_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  vehicle_make text not null default '',
  vehicle_model text not null default '',
  vehicle_year integer,
  vehicle_color text not null default '',
  plate_number text not null default '',
  vehicle_type text not null default 'normal' check (vehicle_type in ('normal','suv','ev','alphard')),
  bio text not null default '',
  photo_url text,
  is_available boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.driver_ratings (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.profiles(id) on delete cascade,
  rater_id uuid not null references public.profiles(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text not null default '',
  created_at timestamptz not null default now(),
  constraint one_rating_per_customer_driver unique(driver_id,rater_id),
  constraint no_self_rating check (driver_id <> rater_id)
);
alter table public.driver_profiles enable row level security;
alter table public.driver_ratings enable row level security;
drop policy if exists "driver profiles visible to signed in" on public.driver_profiles;
create policy "driver profiles visible to signed in" on public.driver_profiles for select to authenticated using (true);
drop policy if exists "driver updates own profile" on public.driver_profiles;
create policy "driver updates own profile" on public.driver_profiles for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
drop policy if exists "driver creates own profile" on public.driver_profiles;
create policy "driver creates own profile" on public.driver_profiles for insert to authenticated with check (user_id=auth.uid() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='driver'));
drop policy if exists "ratings visible to signed in" on public.driver_ratings;
create policy "ratings visible to signed in" on public.driver_ratings for select to authenticated using (true);
drop policy if exists "customers rate drivers" on public.driver_ratings;
create policy "customers rate drivers" on public.driver_ratings for insert to authenticated with check (
  rater_id=auth.uid() and driver_id<>auth.uid()
  and exists(select 1 from public.profiles p where p.id=driver_id and p.role='driver')
);
create or replace function public.admin_set_driver_role(target_user_id uuid, make_driver boolean)
returns void language plpgsql security definer set search_path=public
as $$
begin
  if not public.is_pp_admin() then raise exception 'Admin access required'; end if;
  if target_user_id=auth.uid() then raise exception 'You cannot change your own role here'; end if;
  if make_driver then
    update public.profiles set role='driver' where id=target_user_id and role<>'admin';
    if not found then raise exception 'User not found or cannot be assigned'; end if;
    insert into public.driver_profiles(user_id) values(target_user_id) on conflict(user_id) do nothing;
  else
    update public.profiles set role='customer' where id=target_user_id and role='driver';
    delete from public.driver_profiles where user_id=target_user_id;
  end if;
end;
$$;
grant execute on function public.admin_set_driver_role(uuid,boolean) to authenticated;


-- Safe public driver directory: expose display names and vehicle details only,
-- not customer emails or private account fields.
create or replace function public.get_driver_directory()
returns table (
  user_id uuid,
  display_name text,
  vehicle_make text,
  vehicle_model text,
  vehicle_year integer,
  vehicle_color text,
  vehicle_type text,
  bio text,
  is_available boolean,
  average_rating numeric,
  rating_count bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    dp.user_id,
    coalesce(nullif(p.display_name, ''), 'Driver') as display_name,
    dp.vehicle_make,
    dp.vehicle_model,
    dp.vehicle_year,
    dp.vehicle_color,
    dp.vehicle_type,
    dp.bio,
    dp.is_available,
    coalesce(round(avg(dr.rating)::numeric, 1), 0) as average_rating,
    count(dr.id) as rating_count
  from public.driver_profiles dp
  join public.profiles p on p.id = dp.user_id and p.role = 'driver'
  left join public.driver_ratings dr on dr.driver_id = dp.user_id
  group by dp.user_id, p.display_name, dp.vehicle_make, dp.vehicle_model,
           dp.vehicle_year, dp.vehicle_color, dp.vehicle_type, dp.bio, dp.is_available
  order by p.display_name;
$$;
revoke all on function public.get_driver_directory() from public;
grant execute on function public.get_driver_directory() to authenticated;
