-- Movie Night Initial PostgreSQL Schema
-- Milestone 1: Foundation, profiles/roles, suggestions, upvotes, polls, options, votes, RLS & atomic RPCs

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Profiles (1:1 with auth.users via Discord OAuth)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  discord_id text not null unique,
  username text not null,
  avatar_url text,
  role text not null default 'member' check (role in ('member', 'host')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_role on public.profiles (role);

-- ---------------------------------------------------------------------------
-- 2. Suggestions
-- ---------------------------------------------------------------------------
create table if not exists public.suggestions (
  id uuid primary key default gen_random_uuid(),
  tmdb_id integer not null,
  title text not null,
  release_year integer,
  genres text[] not null default '{}',
  overview text not null default '',
  poster_path text,
  status text not null default 'active' check (status in ('active', 'watched', 'archived')),
  suggested_by uuid not null references public.profiles (id) on delete restrict,
  watched_at timestamptz,
  created_at timestamptz not null default now()
);

-- Prevent duplicate active suggestions for the same TMDB movie while allowing
-- watched or archived movies to be re-suggested in the future.
create unique index if not exists idx_suggestions_unique_active_tmdb
  on public.suggestions (tmdb_id)
  where status = 'active';

create index if not exists idx_suggestions_status_created_at
  on public.suggestions (status, created_at desc);

-- ---------------------------------------------------------------------------
-- 3. Suggestion Upvotes
-- ---------------------------------------------------------------------------
create table if not exists public.suggestion_upvotes (
  suggestion_id uuid not null references public.suggestions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (suggestion_id, user_id)
);

create index if not exists idx_suggestion_upvotes_user_id
  on public.suggestion_upvotes (user_id);

-- ---------------------------------------------------------------------------
-- 4. Polls
-- ---------------------------------------------------------------------------
create table if not exists public.polls (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  theme text,
  status text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  created_by uuid not null references public.profiles (id) on delete restrict,
  closes_at timestamptz,
  published_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint polls_open_requires_deadline check (status <> 'open' or closes_at is not null)
);

create index if not exists idx_polls_status_created_at
  on public.polls (status, created_at desc);

-- ---------------------------------------------------------------------------
-- 5. Poll Options
-- ---------------------------------------------------------------------------
create table if not exists public.poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.polls (id) on delete cascade,
  suggestion_id uuid references public.suggestions (id) on delete set null,
  tmdb_id integer not null,
  title text not null,
  release_year integer,
  genres text[] not null default '{}',
  overview text not null default '',
  poster_path text,
  position integer not null default 0,
  is_winner boolean not null default false,
  constraint poll_options_unique_movie_per_poll unique (poll_id, tmdb_id),
  constraint poll_options_poll_id_id_unique unique (poll_id, id)
);

create index if not exists idx_poll_options_poll_id_position
  on public.poll_options (poll_id, position asc);

-- ---------------------------------------------------------------------------
-- 6. Poll Votes
-- ---------------------------------------------------------------------------
create table if not exists public.poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null,
  poll_option_id uuid not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint poll_votes_one_per_user_per_poll unique (poll_id, user_id),
  constraint poll_votes_option_belongs_to_poll_fkey
    foreign key (poll_id, poll_option_id)
    references public.poll_options (poll_id, id)
    on delete cascade
);

create index if not exists idx_poll_votes_poll_option_id
  on public.poll_votes (poll_option_id);

-- ---------------------------------------------------------------------------
-- 7. Triggers & Helper Functions
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_poll_votes_updated_at on public.poll_votes;
create trigger trg_poll_votes_updated_at
  before update on public.poll_votes
  for each row execute function public.set_updated_at();

-- Prevent demoting the last remaining host in the community
create or replace function public.prevent_last_host_demotion()
returns trigger
language plpgsql
as $$
declare
  remaining_hosts integer;
begin
  if old.role = 'host' and new.role <> 'host' then
    select count(*) into remaining_hosts
    from public.profiles
    where role = 'host' and id <> old.id;

    if remaining_hosts = 0 then
      raise exception 'Cannot demote the last remaining host';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_last_host_demotion on public.profiles;
create trigger trg_prevent_last_host_demotion
  before update of role on public.profiles
  for each row execute function public.prevent_last_host_demotion();

-- Helper function for RLS authorization checks
create or replace function public.is_host(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = uid and role = 'host'
  );
$$;

-- Atomic poll finalization (supports manual host close & lazy deadline close)
create or replace function public.finalize_poll(target_poll_id uuid)
returns public.polls
language plpgsql
security definer
set search_path = public
as $$
declare
  target_poll public.polls;
  max_votes integer;
  caller_id uuid := auth.uid();
  caller_is_host boolean := public.is_host(caller_id);
begin
  select * into target_poll
  from public.polls
  where id = target_poll_id
  for update;

  if not found then
    raise exception 'Poll not found';
  end if;

  if target_poll.status = 'closed' then
    return target_poll;
  end if;

  if target_poll.status = 'draft' then
    raise exception 'Draft polls cannot be finalized before publishing';
  end if;

  -- Allow either a host to close early, or anyone/server to finalize once past deadline
  if not caller_is_host and (target_poll.closes_at is null or target_poll.closes_at > now()) then
    raise exception 'Only hosts can close a poll before its deadline';
  end if;

  select coalesce(max(vote_counts.cnt), 0) into max_votes
  from (
    select count(*) as cnt
    from public.poll_votes
    where poll_id = target_poll_id
    group by poll_option_id
  ) as vote_counts;

  -- Reset winners then mark top option(s) (allows co-winners on ties when votes > 0)
  update public.poll_options
  set is_winner = false
  where poll_id = target_poll_id;

  if max_votes > 0 then
    update public.poll_options po
    set is_winner = true
    where po.poll_id = target_poll_id
      and (
        select count(*)
        from public.poll_votes pv
        where pv.poll_option_id = po.id
      ) = max_votes;

    -- Transition winning active suggestions to watched
    update public.suggestions s
    set status = 'watched',
        watched_at = now()
    where s.status = 'active'
      and exists (
        select 1
        from public.poll_options po
        where po.poll_id = target_poll_id
          and po.is_winner = true
          and (po.suggestion_id = s.id or po.tmdb_id = s.tmdb_id)
      );
  end if;

  update public.polls
  set status = 'closed',
      closed_at = coalesce(closed_at, now())
  where id = target_poll_id
  returning * into target_poll;

  return target_poll;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Row-Level Security (RLS)
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.suggestions enable row level security;
alter table public.suggestion_upvotes enable row level security;
alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes enable row level security;

-- Profiles: public read-only; self metadata updates (role protected); hosts can update roles
drop policy if exists "Profiles are publicly readable" on public.profiles;
create policy "Profiles are publicly readable"
  on public.profiles for select
  using (true);

drop policy if exists "Users can update own profile metadata" on public.profiles;
create policy "Users can update own profile metadata"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and role = (select p.role from public.profiles p where p.id = auth.uid())
  );

drop policy if exists "Hosts can update member roles" on public.profiles;
create policy "Hosts can update member roles"
  on public.profiles for update
  to authenticated
  using (public.is_host(auth.uid()))
  with check (public.is_host(auth.uid()));

-- Suggestions: public read-only; authenticated insert; submitter or host can update
drop policy if exists "Suggestions are publicly readable" on public.suggestions;
create policy "Suggestions are publicly readable"
  on public.suggestions for select
  using (true);

drop policy if exists "Authenticated users can submit suggestions" on public.suggestions;
create policy "Authenticated users can submit suggestions"
  on public.suggestions for insert
  to authenticated
  with check (auth.uid() = suggested_by and status = 'active');

drop policy if exists "Submitters or hosts can update suggestions" on public.suggestions;
create policy "Submitters or hosts can update suggestions"
  on public.suggestions for update
  to authenticated
  using (auth.uid() = suggested_by or public.is_host(auth.uid()))
  with check (auth.uid() = suggested_by or public.is_host(auth.uid()));

-- Suggestion Upvotes: public read-only; authenticated users manage own upvotes on active suggestions
drop policy if exists "Upvotes are publicly readable" on public.suggestion_upvotes;
create policy "Upvotes are publicly readable"
  on public.suggestion_upvotes for select
  using (true);

drop policy if exists "Users can upvote active suggestions" on public.suggestion_upvotes;
create policy "Users can upvote active suggestions"
  on public.suggestion_upvotes for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.suggestions s
      where s.id = suggestion_id and s.status = 'active'
    )
  );

drop policy if exists "Users can remove own upvotes on active suggestions" on public.suggestion_upvotes;
create policy "Users can remove own upvotes on active suggestions"
  on public.suggestion_upvotes for delete
  to authenticated
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.suggestions s
      where s.id = suggestion_id and s.status = 'active'
    )
  );

-- Polls: published polls are publicly readable; drafts & mutations are host-only
drop policy if exists "Published polls are publicly readable" on public.polls;
create policy "Published polls are publicly readable"
  on public.polls for select
  using (status in ('open', 'closed') or public.is_host(auth.uid()));

drop policy if exists "Hosts can create polls" on public.polls;
create policy "Hosts can create polls"
  on public.polls for insert
  to authenticated
  with check (public.is_host(auth.uid()) and auth.uid() = created_by);

drop policy if exists "Hosts can update polls" on public.polls;
create policy "Hosts can update polls"
  on public.polls for update
  to authenticated
  using (public.is_host(auth.uid()))
  with check (public.is_host(auth.uid()));

drop policy if exists "Hosts can delete polls" on public.polls;
create policy "Hosts can delete polls"
  on public.polls for delete
  to authenticated
  using (public.is_host(auth.uid()));

-- Poll Options: readable if parent poll is readable; mutations host-only
drop policy if exists "Poll options inherit poll visibility" on public.poll_options;
create policy "Poll options inherit poll visibility"
  on public.poll_options for select
  using (
    exists (
      select 1 from public.polls p
      where p.id = poll_id
        and (p.status in ('open', 'closed') or public.is_host(auth.uid()))
    )
  );

drop policy if exists "Hosts can manage poll options" on public.poll_options;
create policy "Hosts can manage poll options"
  on public.poll_options for all
  to authenticated
  using (public.is_host(auth.uid()))
  with check (public.is_host(auth.uid()));

-- Poll Votes: public read for open/closed polls; authenticated users can vote/change before deadline
drop policy if exists "Votes on published polls are publicly readable" on public.poll_votes;
create policy "Votes on published polls are publicly readable"
  on public.poll_votes for select
  using (
    exists (
      select 1 from public.polls p
      where p.id = poll_id and p.status in ('open', 'closed')
    )
  );

drop policy if exists "Authenticated users can cast votes on open polls" on public.poll_votes;
create policy "Authenticated users can cast votes on open polls"
  on public.poll_votes for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.polls p
      where p.id = poll_id
        and p.status = 'open'
        and (p.closes_at is null or p.closes_at > now())
    )
  );

drop policy if exists "Authenticated users can change own vote before deadline" on public.poll_votes;
create policy "Authenticated users can change own vote before deadline"
  on public.poll_votes for update
  to authenticated
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.polls p
      where p.id = poll_id
        and p.status = 'open'
        and (p.closes_at is null or p.closes_at > now())
    )
  )
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.polls p
      where p.id = poll_id
        and p.status = 'open'
        and (p.closes_at is null or p.closes_at > now())
    )
  );

drop policy if exists "Authenticated users can retract own vote before deadline" on public.poll_votes;
create policy "Authenticated users can retract own vote before deadline"
  on public.poll_votes for delete
  to authenticated
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.polls p
      where p.id = poll_id
        and p.status = 'open'
        and (p.closes_at is null or p.closes_at > now())
    )
  );
