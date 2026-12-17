-- Mapper schema v2
-- Run once in the Supabase SQL editor (whole file, top to bottom).
-- Safe to re-run: tables/indexes use IF NOT EXISTS, policies and
-- triggers are dropped and recreated.
--
-- Builds on the existing tables the app already uses:
--   profiles (id, username, color, avatar_url)
--   friends (id, user_id_1, user_id_2)
--   friend_requests (id, from_user_id, to_user_id, status)
--   visited_locations (user_id, lat, lng, created_at)
--   share_links (token, shared_user_id, expires_at)
-- and the existing public 'avatars' storage bucket. None of those are
-- changed here.
--
-- What this adds: notes (+ tags, select-friends visibility, media),
-- feed posts/comments/likes, messages, dot likes/reactions,
-- per-friend sharing settings, favourite/want-to-go sync, privacy
-- bubble sync, invites + perk unlocks (dot skins + games, granted by
-- accepted-invite count), the selected dot skin on profiles, and
-- games (sessions/participants/captures). Plus two private storage
-- buckets:
-- 'note-media' and 'feed-media' (upload paths: <user_id>/<file>).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Helpers (security definer so RLS policies can check friendship /
-- visibility without recursing into each other's policies)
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

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Notes
-- ---------------------------------------------------------------------
create table if not exists public.notes (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null default auth.uid()
        references public.profiles (id) on delete cascade,
    text text not null default '',
    place_name text not null default '',
    lat double precision not null,
    lng double precision not null,
    visibility text not null default 'private'
        check (visibility in ('private', 'friends', 'select')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists notes_user_idx on public.notes (user_id, created_at desc);

create table if not exists public.note_tags (
    note_id uuid not null references public.notes (id) on delete cascade,
    user_id uuid not null references public.profiles (id) on delete cascade,
    primary key (note_id, user_id)
);

-- who may see a note whose visibility = 'select'
create table if not exists public.note_visible_to (
    note_id uuid not null references public.notes (id) on delete cascade,
    user_id uuid not null references public.profiles (id) on delete cascade,
    primary key (note_id, user_id)
);

-- media files live in the private 'note-media' bucket;
-- storage_path is '<user_id>/<file>' inside that bucket
create table if not exists public.note_media (
    id uuid primary key default gen_random_uuid(),
    note_id uuid not null references public.notes (id) on delete cascade,
    user_id uuid not null default auth.uid()
        references public.profiles (id) on delete cascade,
    kind text not null check (kind in ('image', 'video')),
    storage_path text not null,
    mime_type text,
    size_bytes bigint,
    created_at timestamptz not null default now()
);
create index if not exists note_media_note_idx on public.note_media (note_id);

create or replace function public.can_view_note(p_note_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.notes n
        where n.id = p_note_id
          and (
              n.user_id = auth.uid()
              or (n.visibility = 'friends'
                  and public.are_friends(n.user_id, auth.uid()))
              or (n.visibility = 'select' and exists (
                  select 1 from public.note_visible_to v
                  where v.note_id = n.id and v.user_id = auth.uid()
              ))
          )
    );
$$;

alter table public.notes enable row level security;
alter table public.note_tags enable row level security;
alter table public.note_visible_to enable row level security;
alter table public.note_media enable row level security;

drop policy if exists notes_select on public.notes;
create policy notes_select on public.notes
    for select to authenticated
    using (public.can_view_note(id));
drop policy if exists notes_insert on public.notes;
create policy notes_insert on public.notes
    for insert to authenticated
    with check (user_id = auth.uid());
drop policy if exists notes_update on public.notes;
create policy notes_update on public.notes
    for update to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());
drop policy if exists notes_delete on public.notes;
create policy notes_delete on public.notes
    for delete to authenticated
    using (user_id = auth.uid());

drop policy if exists note_tags_select on public.note_tags;
create policy note_tags_select on public.note_tags
    for select to authenticated
    using (public.can_view_note(note_id));
drop policy if exists note_tags_insert on public.note_tags;
create policy note_tags_insert on public.note_tags
    for insert to authenticated
    with check (exists (
        select 1 from public.notes n
        where n.id = note_id and n.user_id = auth.uid()
    ));
drop policy if exists note_tags_delete on public.note_tags;
create policy note_tags_delete on public.note_tags
    for delete to authenticated
    using (exists (
        select 1 from public.notes n
        where n.id = note_id and n.user_id = auth.uid()
    ));

drop policy if exists note_visible_to_select on public.note_visible_to;
create policy note_visible_to_select on public.note_visible_to
    for select to authenticated
    using (public.can_view_note(note_id));
drop policy if exists note_visible_to_insert on public.note_visible_to;
create policy note_visible_to_insert on public.note_visible_to
    for insert to authenticated
    with check (exists (
        select 1 from public.notes n
        where n.id = note_id and n.user_id = auth.uid()
    ));
drop policy if exists note_visible_to_delete on public.note_visible_to;
create policy note_visible_to_delete on public.note_visible_to
    for delete to authenticated
    using (exists (
        select 1 from public.notes n
        where n.id = note_id and n.user_id = auth.uid()
    ));

drop policy if exists note_media_select on public.note_media;
create policy note_media_select on public.note_media
    for select to authenticated
    using (public.can_view_note(note_id));
drop policy if exists note_media_insert on public.note_media;
create policy note_media_insert on public.note_media
    for insert to authenticated
    with check (user_id = auth.uid() and exists (
        select 1 from public.notes n
        where n.id = note_id and n.user_id = auth.uid()
    ));
drop policy if exists note_media_delete on public.note_media;
create policy note_media_delete on public.note_media
    for delete to authenticated
    using (user_id = auth.uid());

drop trigger if exists notes_set_updated_at on public.notes;
create trigger notes_set_updated_at
    before update on public.notes
    for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Feed (posts are friends-visible; a post may link back to its note)
-- media files live in the private 'feed-media' bucket
-- ---------------------------------------------------------------------
create table if not exists public.feed_posts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null default auth.uid()
        references public.profiles (id) on delete cascade,
    note_id uuid references public.notes (id) on delete set null,
    caption text not null default '',
    place_name text not null default '',
    lat double precision,
    lng double precision,
    media_kind text check (media_kind in ('image', 'video')),
    storage_path text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists feed_posts_user_idx
    on public.feed_posts (user_id, created_at desc);

create table if not exists public.feed_post_tags (
    post_id uuid not null references public.feed_posts (id) on delete cascade,
    user_id uuid not null references public.profiles (id) on delete cascade,
    primary key (post_id, user_id)
);

create table if not exists public.feed_comments (
    id uuid primary key default gen_random_uuid(),
    post_id uuid not null references public.feed_posts (id) on delete cascade,
    user_id uuid not null default auth.uid()
        references public.profiles (id) on delete cascade,
    text text not null check (char_length(text) between 1 and 2000),
    created_at timestamptz not null default now()
);
create index if not exists feed_comments_post_idx
    on public.feed_comments (post_id, created_at);

create table if not exists public.feed_likes (
    post_id uuid not null references public.feed_posts (id) on delete cascade,
    user_id uuid not null default auth.uid()
        references public.profiles (id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (post_id, user_id)
);

create or replace function public.can_view_post(p_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.feed_posts p
        where p.id = p_post_id
          and (p.user_id = auth.uid()
               or public.are_friends(p.user_id, auth.uid()))
    );
$$;

alter table public.feed_posts enable row level security;
alter table public.feed_post_tags enable row level security;
alter table public.feed_comments enable row level security;
alter table public.feed_likes enable row level security;

drop policy if exists feed_posts_select on public.feed_posts;
create policy feed_posts_select on public.feed_posts
    for select to authenticated
    using (public.can_view_post(id));
drop policy if exists feed_posts_insert on public.feed_posts;
create policy feed_posts_insert on public.feed_posts
    for insert to authenticated
    with check (user_id = auth.uid() and (
        note_id is null or exists (
            select 1 from public.notes n
            where n.id = note_id and n.user_id = auth.uid()
        )
    ));
drop policy if exists feed_posts_update on public.feed_posts;
create policy feed_posts_update on public.feed_posts
    for update to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());
drop policy if exists feed_posts_delete on public.feed_posts;
create policy feed_posts_delete on public.feed_posts
    for delete to authenticated
    using (user_id = auth.uid());

drop policy if exists feed_post_tags_select on public.feed_post_tags;
create policy feed_post_tags_select on public.feed_post_tags
    for select to authenticated
    using (public.can_view_post(post_id));
drop policy if exists feed_post_tags_insert on public.feed_post_tags;
create policy feed_post_tags_insert on public.feed_post_tags
    for insert to authenticated
    with check (exists (
        select 1 from public.feed_posts p
        where p.id = post_id and p.user_id = auth.uid()
    ));
drop policy if exists feed_post_tags_delete on public.feed_post_tags;
create policy feed_post_tags_delete on public.feed_post_tags
    for delete to authenticated
    using (exists (
        select 1 from public.feed_posts p
        where p.id = post_id and p.user_id = auth.uid()
    ));

drop policy if exists feed_comments_select on public.feed_comments;
create policy feed_comments_select on public.feed_comments
    for select to authenticated
    using (public.can_view_post(post_id));
drop policy if exists feed_comments_insert on public.feed_comments;
create policy feed_comments_insert on public.feed_comments
    for insert to authenticated
    with check (user_id = auth.uid() and public.can_view_post(post_id));
drop policy if exists feed_comments_delete on public.feed_comments;
create policy feed_comments_delete on public.feed_comments
    for delete to authenticated
    using (user_id = auth.uid() or exists (
        select 1 from public.feed_posts p
        where p.id = post_id and p.user_id = auth.uid()
    ));

drop policy if exists feed_likes_select on public.feed_likes;
create policy feed_likes_select on public.feed_likes
    for select to authenticated
    using (public.can_view_post(post_id));
drop policy if exists feed_likes_insert on public.feed_likes;
create policy feed_likes_insert on public.feed_likes
    for insert to authenticated
    with check (user_id = auth.uid() and public.can_view_post(post_id));
drop policy if exists feed_likes_delete on public.feed_likes;
create policy feed_likes_delete on public.feed_likes
    for delete to authenticated
    using (user_id = auth.uid());

drop trigger if exists feed_posts_set_updated_at on public.feed_posts;
create trigger feed_posts_set_updated_at
    before update on public.feed_posts
    for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Messages (1:1 between friends; kind 'reaction' carries a dot
-- reaction with the circle's lat/lng/dot_ts)
-- ---------------------------------------------------------------------
create table if not exists public.messages (
    id uuid primary key default gen_random_uuid(),
    sender_id uuid not null default auth.uid()
        references public.profiles (id) on delete cascade,
    recipient_id uuid not null
        references public.profiles (id) on delete cascade,
    kind text not null default 'text' check (kind in ('text', 'reaction')),
    body text not null default '' check (char_length(body) <= 4000),
    reaction text check (reaction in ('like', 'fire', 'wow', 'clap')),
    lat double precision,
    lng double precision,
    dot_ts timestamptz,
    read_at timestamptz,
    created_at timestamptz not null default now(),
    check (sender_id <> recipient_id),
    check (kind <> 'reaction' or reaction is not null)
);
create index if not exists messages_pair_idx
    on public.messages (sender_id, recipient_id, created_at);
create index if not exists messages_recipient_idx
    on public.messages (recipient_id, created_at desc);

alter table public.messages enable row level security;

drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages
    for select to authenticated
    using (sender_id = auth.uid() or recipient_id = auth.uid());
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages
    for insert to authenticated
    with check (sender_id = auth.uid()
                and public.are_friends(sender_id, recipient_id));
drop policy if exists messages_update on public.messages;
create policy messages_update on public.messages
    for update to authenticated
    using (recipient_id = auth.uid())
    with check (recipient_id = auth.uid());
drop policy if exists messages_delete on public.messages;
create policy messages_delete on public.messages
    for delete to authenticated
    using (sender_id = auth.uid());

-- ---------------------------------------------------------------------
-- Dot likes / reactions (one row per reaction on a friend's circle)
-- ---------------------------------------------------------------------
create table if not exists public.dot_reactions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null default auth.uid()
        references public.profiles (id) on delete cascade,
    friend_id uuid not null
        references public.profiles (id) on delete cascade,
    lat double precision not null,
    lng double precision not null,
    dot_ts timestamptz,
    reaction text not null check (reaction in ('like', 'fire', 'wow', 'clap')),
    created_at timestamptz not null default now()
);
create unique index if not exists dot_reactions_unique_idx
    on public.dot_reactions (
        user_id, friend_id, lat, lng,
        coalesce(dot_ts, 'epoch'::timestamptz), reaction
    );
create index if not exists dot_reactions_friend_idx
    on public.dot_reactions (friend_id, created_at desc);

alter table public.dot_reactions enable row level security;

drop policy if exists dot_reactions_select on public.dot_reactions;
create policy dot_reactions_select on public.dot_reactions
    for select to authenticated
    using (user_id = auth.uid() or friend_id = auth.uid());
drop policy if exists dot_reactions_insert on public.dot_reactions;
create policy dot_reactions_insert on public.dot_reactions
    for insert to authenticated
    with check (user_id = auth.uid()
                and public.are_friends(user_id, friend_id));
drop policy if exists dot_reactions_delete on public.dot_reactions;
create policy dot_reactions_delete on public.dot_reactions
    for delete to authenticated
    using (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- Per-friend sharing settings (one row per friend; the friend named
-- in the row may read it so their client can honour it)
-- ---------------------------------------------------------------------
create table if not exists public.sharing_settings (
    user_id uuid not null default auth.uid()
        references public.profiles (id) on delete cascade,
    friend_id uuid not null
        references public.profiles (id) on delete cascade,
    show_current_location boolean not null default true,
    show_circles boolean not null default true,
    include_privacy_bubbles boolean not null default false,
    updated_at timestamptz not null default now(),
    primary key (user_id, friend_id)
);

alter table public.sharing_settings enable row level security;

drop policy if exists sharing_settings_select on public.sharing_settings;
create policy sharing_settings_select on public.sharing_settings
    for select to authenticated
    using (user_id = auth.uid() or friend_id = auth.uid());
drop policy if exists sharing_settings_insert on public.sharing_settings;
create policy sharing_settings_insert on public.sharing_settings
    for insert to authenticated
    with check (user_id = auth.uid());
drop policy if exists sharing_settings_update on public.sharing_settings;
create policy sharing_settings_update on public.sharing_settings
    for update to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());
drop policy if exists sharing_settings_delete on public.sharing_settings;
create policy sharing_settings_delete on public.sharing_settings
    for delete to authenticated
    using (user_id = auth.uid());

drop trigger if exists sharing_settings_set_updated_at on public.sharing_settings;
create trigger sharing_settings_set_updated_at
    before update on public.sharing_settings
    for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Favourite / want-to-go places (sync; own rows only)
-- ---------------------------------------------------------------------
create table if not exists public.saved_places (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null default auth.uid()
        references public.profiles (id) on delete cascade,
    kind text not null check (kind in ('favourite', 'want_to_go')),
    name text not null default '',
    lat double precision not null,
    lng double precision not null,
    created_at timestamptz not null default now()
);
create index if not exists saved_places_user_idx
    on public.saved_places (user_id, kind);

alter table public.saved_places enable row level security;

drop policy if exists saved_places_all on public.saved_places;
create policy saved_places_all on public.saved_places
    for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- Privacy bubbles (sync; strictly own rows, never visible to friends)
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

alter table public.privacy_bubbles enable row level security;

drop policy if exists privacy_bubbles_all on public.privacy_bubbles;
create policy privacy_bubbles_all on public.privacy_bubbles
    for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

drop trigger if exists privacy_bubbles_set_updated_at on public.privacy_bubbles;
create trigger privacy_bubbles_set_updated_at
    before update on public.privacy_bubbles
    for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Invites + perk unlocks
-- ---------------------------------------------------------------------
create table if not exists public.invites (
    id uuid primary key default gen_random_uuid(),
    inviter_id uuid not null default auth.uid()
        references public.profiles (id) on delete cascade,
    code text not null unique,
    invitee_id uuid references public.profiles (id) on delete set null,
    status text not null default 'pending'
        check (status in ('pending', 'accepted', 'expired')),
    created_at timestamptz not null default now(),
    accepted_at timestamptz,
    expires_at timestamptz
);
create index if not exists invites_inviter_idx
    on public.invites (inviter_id, created_at desc);

create table if not exists public.perk_unlocks (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null
        references public.profiles (id) on delete cascade,
    perk text not null,
    source_invite_id uuid references public.invites (id) on delete set null,
    unlocked_at timestamptz not null default now(),
    unique (user_id, perk)
);

alter table public.invites enable row level security;
alter table public.perk_unlocks enable row level security;

drop policy if exists invites_select on public.invites;
create policy invites_select on public.invites
    for select to authenticated
    using (inviter_id = auth.uid() or invitee_id = auth.uid());
drop policy if exists invites_insert on public.invites;
create policy invites_insert on public.invites
    for insert to authenticated
    with check (inviter_id = auth.uid());
drop policy if exists invites_update on public.invites;
create policy invites_update on public.invites
    for update to authenticated
    using (inviter_id = auth.uid())
    with check (inviter_id = auth.uid());
drop policy if exists invites_delete on public.invites;
create policy invites_delete on public.invites
    for delete to authenticated
    using (inviter_id = auth.uid());

-- perk rows are only written by redeem_invite() below (security
-- definer); clients can read their own unlocks but not grant them
drop policy if exists perk_unlocks_select on public.perk_unlocks;
create policy perk_unlocks_select on public.perk_unlocks
    for select to authenticated
    using (user_id = auth.uid());

-- Selected dot skin, so the choice syncs and friends can render it.
-- Values match the app's skin ids; unlocks live in perk_unlocks.
alter table public.profiles
    add column if not exists dot_skin text not null default 'plain'
    check (dot_skin in ('plain', 'glow', 'ring', 'sparkle', 'flaming'));

-- Claim an invite by code: marks it accepted and unlocks perks for
-- the inviter by their total accepted-invite count:
--   1 -> skin_glow, 2 -> skin_ring,
--   3 -> skin_sparkle + game_cover_area, 5 -> skin_flaming
-- (skin_plain and game_capture_dots need no perk row: always on).
-- Also grants the legacy 'invite_accepted' perk. Returns the invite
-- id, or null when the code is unknown / used / expired / your own.
create or replace function public.redeem_invite(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_invite public.invites%rowtype;
    v_accepted integer;
begin
    if auth.uid() is null then
        return null;
    end if;
    select * into v_invite
    from public.invites
    where code = p_code
      and status = 'pending'
      and invitee_id is null
      and inviter_id <> auth.uid()
      and (expires_at is null or expires_at > now())
    for update;
    if not found then
        return null;
    end if;
    update public.invites
    set invitee_id = auth.uid(), status = 'accepted', accepted_at = now()
    where id = v_invite.id;
    insert into public.perk_unlocks (user_id, perk, source_invite_id)
    values (v_invite.inviter_id, 'invite_accepted', v_invite.id)
    on conflict (user_id, perk) do nothing;
    select count(*) into v_accepted
    from public.invites
    where inviter_id = v_invite.inviter_id and status = 'accepted';
    insert into public.perk_unlocks (user_id, perk, source_invite_id)
    select v_invite.inviter_id, tier.perk, v_invite.id
    from (values (1, 'skin_glow'), (2, 'skin_ring'),
                 (3, 'skin_sparkle'), (3, 'game_cover_area'),
                 (5, 'skin_flaming')) as tier (needed, perk)
    where v_accepted >= tier.needed
    on conflict (user_id, perk) do nothing;
    return v_invite.id;
end;
$$;
revoke all on function public.redeem_invite(text) from public;
grant execute on function public.redeem_invite(text) to authenticated;

-- ---------------------------------------------------------------------
-- Games (sessions, participants, captures/scores)
-- ---------------------------------------------------------------------
create table if not exists public.game_sessions (
    id uuid primary key default gen_random_uuid(),
    host_id uuid not null default auth.uid()
        references public.profiles (id) on delete cascade,
    game_type text not null default 'capture_territory',
    status text not null default 'lobby'
        check (status in ('lobby', 'active', 'finished', 'cancelled')),
    settings jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now(),
    started_at timestamptz,
    ended_at timestamptz
);

-- game_type values the app uses: 'capture_dots' (score = dots
-- captured) and 'cover_area' (score = % of the area covered, one
-- decimal; settings holds radiusM/minutes/centre/coverCircleM, and
-- game_captures rows are the trail points / captured dots).
create table if not exists public.game_participants (
    session_id uuid not null
        references public.game_sessions (id) on delete cascade,
    user_id uuid not null
        references public.profiles (id) on delete cascade,
    score numeric not null default 0,
    joined_at timestamptz not null default now(),
    primary key (session_id, user_id)
);

alter table public.game_participants
    alter column score type numeric;

create table if not exists public.game_captures (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null
        references public.game_sessions (id) on delete cascade,
    user_id uuid not null default auth.uid()
        references public.profiles (id) on delete cascade,
    lat double precision not null,
    lng double precision not null,
    points integer not null default 1,
    metadata jsonb not null default '{}'::jsonb,
    captured_at timestamptz not null default now()
);
create index if not exists game_captures_session_idx
    on public.game_captures (session_id, captured_at);

create or replace function public.is_game_participant(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.game_participants gp
        where gp.session_id = p_session_id and gp.user_id = auth.uid()
    ) or exists (
        select 1 from public.game_sessions gs
        where gs.id = p_session_id and gs.host_id = auth.uid()
    );
$$;

alter table public.game_sessions enable row level security;
alter table public.game_participants enable row level security;
alter table public.game_captures enable row level security;

drop policy if exists game_sessions_select on public.game_sessions;
create policy game_sessions_select on public.game_sessions
    for select to authenticated
    using (host_id = auth.uid()
           or public.is_game_participant(id)
           or (status = 'lobby' and public.are_friends(host_id, auth.uid())));
drop policy if exists game_sessions_insert on public.game_sessions;
create policy game_sessions_insert on public.game_sessions
    for insert to authenticated
    with check (host_id = auth.uid());
drop policy if exists game_sessions_update on public.game_sessions;
create policy game_sessions_update on public.game_sessions
    for update to authenticated
    using (host_id = auth.uid())
    with check (host_id = auth.uid());
drop policy if exists game_sessions_delete on public.game_sessions;
create policy game_sessions_delete on public.game_sessions
    for delete to authenticated
    using (host_id = auth.uid());

drop policy if exists game_participants_select on public.game_participants;
create policy game_participants_select on public.game_participants
    for select to authenticated
    using (public.is_game_participant(session_id) or exists (
        select 1 from public.game_sessions gs
        where gs.id = session_id and gs.status = 'lobby'
          and public.are_friends(gs.host_id, auth.uid())
    ));
drop policy if exists game_participants_insert on public.game_participants;
create policy game_participants_insert on public.game_participants
    for insert to authenticated
    with check (user_id = auth.uid() and exists (
        select 1 from public.game_sessions gs
        where gs.id = session_id
          and gs.status in ('lobby', 'active')
          and (gs.host_id = auth.uid()
               or public.are_friends(gs.host_id, auth.uid()))
    ));
drop policy if exists game_participants_update on public.game_participants;
create policy game_participants_update on public.game_participants
    for update to authenticated
    using (user_id = auth.uid() or exists (
        select 1 from public.game_sessions gs
        where gs.id = session_id and gs.host_id = auth.uid()
    ))
    with check (user_id = auth.uid() or exists (
        select 1 from public.game_sessions gs
        where gs.id = session_id and gs.host_id = auth.uid()
    ));
drop policy if exists game_participants_delete on public.game_participants;
create policy game_participants_delete on public.game_participants
    for delete to authenticated
    using (user_id = auth.uid() or exists (
        select 1 from public.game_sessions gs
        where gs.id = session_id and gs.host_id = auth.uid()
    ));

drop policy if exists game_captures_select on public.game_captures;
create policy game_captures_select on public.game_captures
    for select to authenticated
    using (public.is_game_participant(session_id));
drop policy if exists game_captures_insert on public.game_captures;
create policy game_captures_insert on public.game_captures
    for insert to authenticated
    with check (user_id = auth.uid()
                and public.is_game_participant(session_id));
drop policy if exists game_captures_delete on public.game_captures;
create policy game_captures_delete on public.game_captures
    for delete to authenticated
    using (user_id = auth.uid() or exists (
        select 1 from public.game_sessions gs
        where gs.id = session_id and gs.host_id = auth.uid()
    ));

-- ---------------------------------------------------------------------
-- Storage buckets for note / feed media (private; signed URLs or
-- authenticated downloads). Upload path convention: <user_id>/<file>.
-- If this insert is blocked in your project, create the two buckets
-- by hand instead: Storage -> New bucket -> 'note-media' (private)
-- and 'feed-media' (private), then re-run this file for the policies.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('note-media', 'note-media', false),
       ('feed-media', 'feed-media', false)
on conflict (id) do nothing;

drop policy if exists note_media_objects_select on storage.objects;
create policy note_media_objects_select on storage.objects
    for select to authenticated
    using (bucket_id = 'note-media' and (
        (storage.foldername(name))[1] = auth.uid()::text
        or exists (
            select 1 from public.note_media m
            where m.storage_path = name and public.can_view_note(m.note_id)
        )
    ));
drop policy if exists note_media_objects_insert on storage.objects;
create policy note_media_objects_insert on storage.objects
    for insert to authenticated
    with check (bucket_id = 'note-media'
                and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists note_media_objects_update on storage.objects;
create policy note_media_objects_update on storage.objects
    for update to authenticated
    using (bucket_id = 'note-media'
           and (storage.foldername(name))[1] = auth.uid()::text)
    with check (bucket_id = 'note-media'
                and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists note_media_objects_delete on storage.objects;
create policy note_media_objects_delete on storage.objects
    for delete to authenticated
    using (bucket_id = 'note-media'
           and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists feed_media_objects_select on storage.objects;
create policy feed_media_objects_select on storage.objects
    for select to authenticated
    using (bucket_id = 'feed-media' and (
        (storage.foldername(name))[1] = auth.uid()::text
        or exists (
            select 1 from public.feed_posts p
            where p.storage_path = name and public.can_view_post(p.id)
        )
    ));
drop policy if exists feed_media_objects_insert on storage.objects;
create policy feed_media_objects_insert on storage.objects
    for insert to authenticated
    with check (bucket_id = 'feed-media'
                and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists feed_media_objects_update on storage.objects;
create policy feed_media_objects_update on storage.objects
    for update to authenticated
    using (bucket_id = 'feed-media'
           and (storage.foldername(name))[1] = auth.uid()::text)
    with check (bucket_id = 'feed-media'
                and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists feed_media_objects_delete on storage.objects;
create policy feed_media_objects_delete on storage.objects
    for delete to authenticated
    using (bucket_id = 'feed-media'
           and (storage.foldername(name))[1] = auth.uid()::text);
