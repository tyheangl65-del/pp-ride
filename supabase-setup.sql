-- PP Ride secure cloud backend (run in Supabase SQL Editor)
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  display_name text not null default '',
  phone text,
  role text not null default 'customer' check (role in ('customer','driver','admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.driver_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  legal_name text not null,
  date_of_birth date not null,
  id_card_number text not null,
  id_document_path text not null,
  license_number text not null,
  license_document_path text not null,
  vehicle_make text not null,
  vehicle_model text not null,
  vehicle_year integer not null check (vehicle_year between 1980 and 2100),
  vehicle_color text not null,
  plate_number text not null,
  vehicle_type text not null check (vehicle_type in ('normal','suv','ev','alphard')),
  status text not null default 'pending' check (status in ('pending','approved','rejected','suspended')),
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.rides (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id),
  driver_id uuid references auth.users(id),
  pickup jsonb not null,
  destination jsonb not null,
  vehicle_type text not null,
  fare numeric(10,2) not null check (fare >= 0),
  status text not null default 'requested' check (status in ('requested','accepted','in_progress','completed','cancelled')),
  created_at timestamptz not null default now()
);

create index if not exists rides_customer_created_idx on public.rides(customer_id, created_at desc);
create index if not exists rides_driver_created_idx on public.rides(driver_id, created_at desc);
create index if not exists driver_apps_status_idx on public.driver_applications(status, created_at desc);

-- Create each profile from the verified Supabase Auth identity.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles(id, email, display_name, role)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data->>'full_name',''),
    case when lower(new.email) = 'tyheangl65@gmail.com' then 'admin' else 'customer' end
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_pp_ride on auth.users;
create trigger on_auth_user_created_pp_ride
after insert on auth.users for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.driver_applications enable row level security;
alter table public.rides enable row level security;

create or replace function public.is_pp_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin'); $$;

drop policy if exists "profile read self or admin" on public.profiles;
create policy "profile read self or admin" on public.profiles for select to authenticated
using (id = auth.uid() or public.is_pp_admin());
drop policy if exists "profile update self" on public.profiles;
create policy "profile update self" on public.profiles for update to authenticated
using (id = auth.uid() and role <> 'admin')
with check (id = auth.uid() and role <> 'admin');
revoke update on public.profiles from authenticated;
grant update(display_name, phone) on public.profiles to authenticated;

drop policy if exists "driver create own application" on public.driver_applications;
create policy "driver create own application" on public.driver_applications for insert to authenticated
with check (user_id = auth.uid() and status = 'pending');
drop policy if exists "driver read own application or admin" on public.driver_applications;
create policy "driver read own application or admin" on public.driver_applications for select to authenticated
using (user_id = auth.uid() or public.is_pp_admin());
drop policy if exists "admin manage driver applications" on public.driver_applications;
create policy "admin manage driver applications" on public.driver_applications for all to authenticated
using (public.is_pp_admin()) with check (public.is_pp_admin());

drop policy if exists "customer read own rides or admin" on public.rides;
create policy "customer read own rides or admin" on public.rides for select to authenticated
using (customer_id = auth.uid() or driver_id = auth.uid() or public.is_pp_admin());
drop policy if exists "customer create own ride" on public.rides;
create policy "customer create own ride" on public.rides for insert to authenticated
with check (customer_id = auth.uid());

-- Private identity-document bucket. Never make this bucket public.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('driver-private-docs','driver-private-docs',false,10485760,array['image/jpeg','image/png','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 10485760;

drop policy if exists "driver upload own private docs" on storage.objects;
create policy "driver upload own private docs" on storage.objects for insert to authenticated
with check (bucket_id = 'driver-private-docs' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "driver read own docs or admin" on storage.objects;
create policy "driver read own docs or admin" on storage.objects for select to authenticated
using (bucket_id = 'driver-private-docs' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_pp_admin()));
drop policy if exists "admin delete private docs" on storage.objects;
create policy "admin delete private docs" on storage.objects for delete to authenticated
using (bucket_id = 'driver-private-docs' and public.is_pp_admin());

-- IMPORTANT: Existing accounts created before this schema need profile rows.
-- Run this once after setup; the designated admin is promoted by this trusted SQL.
insert into public.profiles(id,email,display_name,role)
select id, lower(email), coalesce(raw_user_meta_data->>'full_name',''),
       case when lower(email) = 'tyheangl65@gmail.com' then 'admin' else 'customer' end
from auth.users
on conflict (id) do update set
  email = excluded.email,
  role = case when excluded.email = 'tyheangl65@gmail.com' then 'admin' else public.profiles.role end;


-- Admin-only review RPC keeps role changes out of browser-side profile updates.
create or replace function public.admin_review_driver(application_id uuid, new_status text, note text default null)
returns void language plpgsql security definer set search_path = public
as $$
declare target_user uuid;
begin
  if not public.is_pp_admin() then raise exception 'Admin access required'; end if;
  if new_status not in ('approved','rejected','suspended') then raise exception 'Invalid review status'; end if;
  select user_id into target_user from public.driver_applications where id = application_id;
  if target_user is null then raise exception 'Application not found'; end if;
  update public.driver_applications
     set status = new_status, admin_note = note, updated_at = now()
   where id = application_id;
  if new_status = 'approved' then
    update public.profiles set role = 'driver' where id = target_user;
  elsif new_status = 'rejected' then
    update public.profiles set role = 'customer' where id = target_user;
  end if;
end;
$$;
revoke all on function public.admin_review_driver(uuid,text,text) from public;
grant execute on function public.admin_review_driver(uuid,text,text) to authenticated;
