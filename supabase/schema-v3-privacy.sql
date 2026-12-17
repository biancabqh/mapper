-- Mapper schema v3: privacy bubble enforcement
-- Run once in the Supabase SQL editor (whole file, top to bottom),
-- AFTER schema-v2.sql. Safe to re-run: tables/indexes use
-- IF NOT EXISTS, policies are dropped and recreated.
--
-- What this fixes: in schema-v2, privacy_bubbles was own-rows-only,
-- so a friend's app could not read your bubbles and therefore could
-- not hide your in-bubble points (hiding was best-effort and in
-- practice never happened). Points were never deleted; this patch
-- keeps it that way -- it only controls who can READ them.
--
--   1. privacy_bubble_members (bubble_id, friend_id): who may see
--      points inside a bubble. The table already exists live with
--      a friend_id column (it is not in schema-v2.sql); the app
--      reads/writes that column name.
--   2. privacy_bubbles: owner full access; friends of the owner may
--      SELECT bubbles so their app can hide in-bubble points. RLS
--      cannot restrict columns, so friends can also read the bubble
--      name -- the app only requests id/lat/lng/radius_m. Keep names
--      non-sensitive ("Home" is fine; an address would not be).
--   3. visited_locations SELECT is tightened server-side: friends
--      read your points EXCEPT those inside a bubble they are not a
--      member of, even if they query the API directly. Share links
--      keep working, but in-bubble points are hidden there too
--      (a share-link viewer is never a bubble member).
--
-- visited_locations predates this repo. Its live policies are
-- known and dropped by name below ("Friends can view each other's
-- locations", "Users can delete own locations", "Users can insert
-- own locations", "Users can read own locations", "Users can view
-- own and friends locations"), as are privacy_bubbles_all and
-- privacy_bubble_members_all. Postgres ORs permissive policies
-- together, so any other leftover permissive SELECT policy would
-- still grant access and the tightening would NOT take effect.
-- After running, check with:
--   select policyname, cmd, roles, qual
--   from pg_policies
--   where schemaname = 'public' and tablename = 'visited_locations';
-- and drop any leftover permissive SELECT policy by hand.
-- Column assumptions (from the app): visited_locations
-- (user_id, lat, lng, created_at), share_links (token,
-- shared_user_id, expires_at), friends (user_id_1, user_id_2).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Helpers (security definer so policies can check friendship /
-- membership without recursing into each other's RLS)
-- ---------------------------------------------------------------------
create or replace function public.are_friends(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.friends f
        where (f.user_id_1 = a and f.user_id_2 = b)
           or (f.user_id_1 = b and f.user_id_2 = a)
    );
$$;

-- Is (p_lat, p_lng) inside one of p_owner's bubbles that p_viewer
-- is not a member of? Owner always sees their own points; a null
-- viewer (anon share link) is a member of nothing.
create or replace function public.point_hidden_from(
    p_owner uuid, p_lat double precision, p_lng double precision,
    p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select p_viewer is distinct from p_owner and exists (
        select 1
        from public.privacy_bubbles b
        where b.user_id = p_owner
          -- haversine distance <= radius (metres)
          and 2 * 6371000 * asin(sqrt(
                power(sin(radians(p_lat - b.lat) / 2), 2)
                + cos(radians(b.lat)) * cos(radians(p_lat))
                  * power(sin(radians(p_lng - b.lng) / 2), 2)
              )) <= b.radius_m
          and not exists (
                select 1 from public.privacy_bubble_members m
                where m.bubble_id = b.id and m.friend_id = p_viewer)
    );
$$;

create or replace function public.is_bubble_owner(
    p_bubble uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.privacy_bubbles b
        where b.id = p_bubble and b.user_id = p_user);
$$;

-- ---------------------------------------------------------------------
-- Privacy bubbles (table from schema-v2; restated so this file also
-- works if only part of v2 was applied)
-- ---------------------------------------------------------------------
create table if not exists public.privacy_bubbles (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null default auth.uid()
        references public.profiles (id) on delete cascade,
    name text not null default '',
    lat double precision not null,
    lng double precision not null,
    radius_m integer not null default 500
        check (radius_m between 100 and 5000),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists privacy_bubbles_user_idx
    on public.privacy_bubbles (user_id);

-- ---------------------------------------------------------------------
-- Bubble members: friends allowed to see points inside the bubble
-- ---------------------------------------------------------------------
create table if not exists public.privacy_bubble_members (
    bubble_id uuid not null
        references public.privacy_bubbles (id) on delete cascade,
    friend_id uuid not null
        references public.profiles (id) on delete cascade,
    primary key (bubble_id, friend_id)
);

-- If an earlier draft of this file created the column as user_id,
-- rename it to the live name (no-op on the live table).
do $$
begin
    if exists (
        select 1 from pg_attribute
        where attrelid = 'public.privacy_bubble_members'::regclass
          and attname = 'user_id' and not attisdropped)
       and not exists (
        select 1 from pg_attribute
        where attrelid = 'public.privacy_bubble_members'::regclass
          and attname = 'friend_id' and not attisdropped) then
        alter table public.privacy_bubble_members
            rename column user_id to friend_id;
    end if;
end $$;

create index if not exists privacy_bubble_members_friend_idx
    on public.privacy_bubble_members (friend_id);

-- If the table already existed live without these constraints, add
-- them now (no-op when they are already there).
do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public.privacy_bubble_members'::regclass
          and contype = 'p') then
        alter table public.privacy_bubble_members
            add primary key (bubble_id, friend_id);
    end if;
    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public.privacy_bubble_members'::regclass
          and contype = 'f'
          and conkey = array[(
              select attnum from pg_attribute
              where attrelid = 'public.privacy_bubble_members'::regclass
                and attname = 'bubble_id')]::smallint[]) then
        alter table public.privacy_bubble_members
            add foreign key (bubble_id)
            references public.privacy_bubbles (id) on delete cascade;
    end if;
    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public.privacy_bubble_members'::regclass
          and contype = 'f'
          and conkey = array[(
              select attnum from pg_attribute
              where attrelid = 'public.privacy_bubble_members'::regclass
                and attname = 'friend_id')]::smallint[]) then
        alter table public.privacy_bubble_members
            add foreign key (friend_id)
            references public.profiles (id) on delete cascade;
    end if;
end $$;

-- ---------------------------------------------------------------------
-- RLS: privacy_bubbles -- owner full; friends may read (geometry)
-- ---------------------------------------------------------------------
alter table public.privacy_bubbles enable row level security;

drop policy if exists privacy_bubbles_all on public.privacy_bubbles;
drop policy if exists privacy_bubbles_select on public.privacy_bubbles;
drop policy if exists privacy_bubbles_insert on public.privacy_bubbles;
drop policy if exists privacy_bubbles_update on public.privacy_bubbles;
drop policy if exists privacy_bubbles_delete on public.privacy_bubbles;

create policy privacy_bubbles_select on public.privacy_bubbles
    for select to authenticated
    using (user_id = auth.uid()
           or public.are_friends(user_id, auth.uid()));
create policy privacy_bubbles_insert on public.privacy_bubbles
    for insert to authenticated
    with check (user_id = auth.uid());
create policy privacy_bubbles_update on public.privacy_bubbles
    for update to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());
create policy privacy_bubbles_delete on public.privacy_bubbles
    for delete to authenticated
    using (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- RLS: privacy_bubble_members -- bubble owner manages; a member may
-- read their own rows (so their app knows which bubbles they may
-- see into)
-- ---------------------------------------------------------------------
alter table public.privacy_bubble_members enable row level security;

drop policy if exists privacy_bubble_members_all
    on public.privacy_bubble_members;
drop policy if exists privacy_bubble_members_select
    on public.privacy_bubble_members;
drop policy if exists privacy_bubble_members_insert
    on public.privacy_bubble_members;
drop policy if exists privacy_bubble_members_update
    on public.privacy_bubble_members;
drop policy if exists privacy_bubble_members_delete
    on public.privacy_bubble_members;

create policy privacy_bubble_members_select
    on public.privacy_bubble_members
    for select to authenticated
    using (friend_id = auth.uid()
           or public.is_bubble_owner(bubble_id, auth.uid()));
create policy privacy_bubble_members_insert
    on public.privacy_bubble_members
    for insert to authenticated
    with check (public.is_bubble_owner(bubble_id, auth.uid()));
create policy privacy_bubble_members_update
    on public.privacy_bubble_members
    for update to authenticated
    using (public.is_bubble_owner(bubble_id, auth.uid()))
    with check (public.is_bubble_owner(bubble_id, auth.uid()));
create policy privacy_bubble_members_delete
    on public.privacy_bubble_members
    for delete to authenticated
    using (public.is_bubble_owner(bubble_id, auth.uid()));

grant select, insert, update, delete
    on public.privacy_bubbles, public.privacy_bubble_members
    to authenticated;

-- ---------------------------------------------------------------------
-- RLS: visited_locations -- own points always; friends see points
-- outside bubbles they are not members of; share links (anon or
-- signed-in) see points outside all bubbles. Writes stay own-only.
-- ---------------------------------------------------------------------
alter table public.visited_locations enable row level security;

-- Live pre-repo policy names (verified in the dashboard), plus
-- plausible variants and this file's own names for re-runs. Any
-- other permissive SELECT policy left on the table defeats this
-- (see header).
drop policy if exists "Friends can view each other's locations"
    on public.visited_locations;
drop policy if exists "Users can delete own locations"
    on public.visited_locations;
drop policy if exists "Users can insert own locations"
    on public.visited_locations;
drop policy if exists "Users can read own locations"
    on public.visited_locations;
drop policy if exists "Users can view own and friends locations"
    on public.visited_locations;
drop policy if exists visited_locations_select_anon
    on public.visited_locations;
drop policy if exists visited_locations_all on public.visited_locations;
drop policy if exists visited_locations_select on public.visited_locations;
drop policy if exists visited_locations_insert on public.visited_locations;
drop policy if exists visited_locations_update on public.visited_locations;
drop policy if exists visited_locations_delete on public.visited_locations;
drop policy if exists "Enable read access for all users"
    on public.visited_locations;
drop policy if exists "Enable insert for authenticated users only"
    on public.visited_locations;
drop policy if exists "Enable insert for users based on user_id"
    on public.visited_locations;
drop policy if exists "Enable update for users based on user_id"
    on public.visited_locations;
drop policy if exists "Enable delete for users based on user_id"
    on public.visited_locations;
drop policy if exists "Users can view their own locations"
    on public.visited_locations;
drop policy if exists "Users can view all locations"
    on public.visited_locations;
drop policy if exists "Users can insert their own locations"
    on public.visited_locations;
drop policy if exists "Users can update their own locations"
    on public.visited_locations;
drop policy if exists "Users can delete their own locations"
    on public.visited_locations;
drop policy if exists "Public read access" on public.visited_locations;
drop policy if exists "Allow public read" on public.visited_locations;
drop policy if exists "Allow authenticated read" on public.visited_locations;
drop policy if exists "Friends can view locations"
    on public.visited_locations;

create policy visited_locations_select on public.visited_locations
    for select to authenticated
    using (
        user_id = auth.uid()
        or (public.are_friends(user_id, auth.uid())
            and not public.point_hidden_from(
                user_id, lat, lng, auth.uid()))
        or (exists (
                select 1 from public.share_links s
                where s.shared_user_id = visited_locations.user_id
                  and (s.expires_at is null or s.expires_at > now()))
            and not public.point_hidden_from(
                user_id, lat, lng, auth.uid()))
    );
-- Anon = share-link viewer (share.html uses the anon key). The
-- token itself is checked by share.html against share_links; this
-- policy only requires some unexpired link for that user to exist,
-- matching how the pre-existing setup already worked.
create policy visited_locations_select_anon on public.visited_locations
    for select to anon
    using (
        exists (
            select 1 from public.share_links s
            where s.shared_user_id = visited_locations.user_id
              and (s.expires_at is null or s.expires_at > now()))
        and not public.point_hidden_from(user_id, lat, lng, null)
    );
create policy visited_locations_insert on public.visited_locations
    for insert to authenticated
    with check (user_id = auth.uid());
create policy visited_locations_update on public.visited_locations
    for update to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());
create policy visited_locations_delete on public.visited_locations
    for delete to authenticated
    using (user_id = auth.uid());

grant select on public.visited_locations to anon;
grant select, insert, update, delete
    on public.visited_locations to authenticated;
