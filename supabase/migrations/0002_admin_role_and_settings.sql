-- Movie Night Migration 0002: Admin Role, Community Settings, Moderation & Audit Logs

-- ---------------------------------------------------------------------------
-- 1. Expand profiles for 'admin' role and member suspension ('is_banned')
-- ---------------------------------------------------------------------------
do $$
declare
  constraint_name text;
begin
  select c.conname into constraint_name
  from pg_constraint c
  join pg_class t on c.conrelid = t.oid
  join pg_namespace n on t.relnamespace = n.oid
  where n.nspname = 'public'
    and t.relname = 'profiles'
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) ilike '%role%';

  if constraint_name is not null then
    execute format('alter table public.profiles drop constraint %I', constraint_name);
  end if;
end $$;

alter table public.profiles
  add constraint profiles_role_check check (role in ('member', 'host', 'admin'));

alter table public.profiles
  add column if not exists is_banned boolean not null default false,
  add column if not exists banned_at timestamptz;

-- ---------------------------------------------------------------------------
-- 2. Role & Ban Helper Functions + Last-Admin Protection
-- ---------------------------------------------------------------------------
create or replace function public.is_not_banned(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = uid and is_banned = false
  );
$$;

create or replace function public.is_admin(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = uid and role = 'admin' and is_banned = false
  );
$$;

-- Admins inherit all host privileges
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
    where id = uid and role in ('host', 'admin') and is_banned = false
  );
$$;

-- Replace last-host guard with last-active-admin guard
drop trigger if exists trg_prevent_last_host_demotion on public.profiles;
drop function if exists public.prevent_last_host_demotion();

create or replace function public.prevent_last_admin_demotion()
returns trigger
language plpgsql
as $$
declare
  remaining_admins integer;
begin
  if old.role = 'admin' and (new.role <> 'admin' or new.is_banned = true) then
    select count(*) into remaining_admins
    from public.profiles
    where role = 'admin' and is_banned = false and id <> old.id;

    if remaining_admins = 0 then
      raise exception 'Cannot demote or suspend the last active admin';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_last_admin_demotion on public.profiles;
create trigger trg_prevent_last_admin_demotion
  before update of role, is_banned on public.profiles
  for each row execute function public.prevent_last_admin_demotion();

-- ---------------------------------------------------------------------------
-- 3. Community Settings Singleton Table
-- ---------------------------------------------------------------------------
create table if not exists public.community_settings (
  id integer primary key default 1 check (id = 1),
  max_active_suggestions_per_user integer check (max_active_suggestions_per_user is null or max_active_suggestions_per_user >= 1),
  exempt_staff_from_suggestion_limit boolean not null default true,
  max_active_upvotes_per_user integer check (max_active_upvotes_per_user is null or max_active_upvotes_per_user >= 1),
  resuggestion_cooldown_days integer not null default 0 check (resuggestion_cooldown_days >= 0),
  default_poll_duration_hours integer not null default 48 check (default_poll_duration_hours >= 1 and default_poll_duration_hours <= 720),
  min_poll_options integer not null default 2 check (min_poll_options >= 2 and min_poll_options <= 20),
  max_poll_options integer not null default 12 check (max_poll_options >= min_poll_options and max_poll_options <= 25),
  default_ai_threshold integer not null default 60 check (default_ai_threshold >= 0 and default_ai_threshold <= 100),
  ai_matching_enabled boolean not null default true,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_community_settings_updated_at on public.community_settings;
create trigger trg_community_settings_updated_at
  before update on public.community_settings
  for each row execute function public.set_updated_at();

insert into public.community_settings (id)
values (1)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 4. Guardrail Enforcement Triggers (Suggestion Limit, Cooldown, Upvote Cap)
-- ---------------------------------------------------------------------------
create or replace function public.enforce_suggestion_policies()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  cfg public.community_settings;
  actor_role text;
  active_count integer;
  recent_watched_at timestamptz;
begin
  if new.status <> 'active' then
    return new;
  end if;

  select * into cfg
  from public.community_settings
  where id = 1;

  if not found then
    return new;
  end if;

  select role into actor_role
  from public.profiles
  where id = new.suggested_by;

  if cfg.max_active_suggestions_per_user is not null then
    if not (cfg.exempt_staff_from_suggestion_limit and actor_role in ('host', 'admin')) then
      select count(*) into active_count
      from public.suggestions
      where suggested_by = new.suggested_by
        and status = 'active';

      if active_count >= cfg.max_active_suggestions_per_user then
        raise exception 'Active suggestion limit (%) reached', cfg.max_active_suggestions_per_user
          using errcode = 'P0001';
      end if;
    end if;
  end if;

  if cfg.resuggestion_cooldown_days > 0 then
    select max(watched_at) into recent_watched_at
    from public.suggestions
    where tmdb_id = new.tmdb_id
      and status = 'watched'
      and watched_at is not null;

    if recent_watched_at is not null
      and recent_watched_at > now() - make_interval(days => cfg.resuggestion_cooldown_days) then
      raise exception 'This movie was watched recently and is on cooldown'
        using errcode = 'P0002';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_suggestion_policies on public.suggestions;
create trigger trg_enforce_suggestion_policies
  before insert on public.suggestions
  for each row execute function public.enforce_suggestion_policies();

create or replace function public.enforce_upvote_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  max_upvotes integer;
  active_upvote_count integer;
begin
  select max_active_upvotes_per_user into max_upvotes
  from public.community_settings
  where id = 1;

  if max_upvotes is not null then
    select count(*) into active_upvote_count
    from public.suggestion_upvotes su
    join public.suggestions s on s.id = su.suggestion_id
    where su.user_id = new.user_id
      and s.status = 'active';

    if active_upvote_count >= max_upvotes then
      raise exception 'Active upvote limit (%) reached', max_upvotes
        using errcode = 'P0003';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_upvote_limit on public.suggestion_upvotes;
create trigger trg_enforce_upvote_limit
  before insert on public.suggestion_upvotes
  for each row execute function public.enforce_upvote_limit();

-- ---------------------------------------------------------------------------
-- 5. Admin Poll Reopen RPC
-- ---------------------------------------------------------------------------
create or replace function public.reopen_poll(
  target_poll_id uuid,
  next_closes_at timestamptz
)
returns public.polls
language plpgsql
security definer
set search_path = public
as $$
declare
  target_poll public.polls;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'Only admins can reopen closed polls';
  end if;

  if next_closes_at is null or next_closes_at <= now() then
    raise exception 'A future closing deadline is required to reopen a poll';
  end if;

  select * into target_poll
  from public.polls
  where id = target_poll_id
  for update;

  if not found then
    raise exception 'Poll not found';
  end if;

  if target_poll.status <> 'closed' then
    raise exception 'Only closed polls can be reopened';
  end if;

  update public.poll_options
  set is_winner = false
  where poll_id = target_poll_id;

  update public.polls
  set status = 'open',
      closes_at = next_closes_at,
      closed_at = null
  where id = target_poll_id
  returning * into target_poll;

  return target_poll;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Admin Audit Logs Table
-- ---------------------------------------------------------------------------
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  target_type text,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_audit_logs_created_at
  on public.admin_audit_logs (created_at desc);

-- ---------------------------------------------------------------------------
-- 7. Updated RLS Policies
-- ---------------------------------------------------------------------------
alter table public.community_settings enable row level security;
alter table public.admin_audit_logs enable row level security;

-- Profiles: protect role & ban columns; only admins can change roles or ban status
drop policy if exists "Users can update own profile metadata" on public.profiles;
create policy "Users can update own profile metadata"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and role = (select p.role from public.profiles p where p.id = auth.uid())
    and is_banned = (select p.is_banned from public.profiles p where p.id = auth.uid())
  );

drop policy if exists "Hosts can update member roles" on public.profiles;
drop policy if exists "Admins can update member roles" on public.profiles;
create policy "Admins can update member roles"
  on public.profiles for update
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

-- Community settings: public read, admin write
drop policy if exists "Community settings are publicly readable" on public.community_settings;
create policy "Community settings are publicly readable"
  on public.community_settings for select
  using (true);

drop policy if exists "Admins can update community settings" on public.community_settings;
create policy "Admins can update community settings"
  on public.community_settings for update
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

drop policy if exists "Admins can insert community settings" on public.community_settings;
create policy "Admins can insert community settings"
  on public.community_settings for insert
  to authenticated
  with check (public.is_admin(auth.uid()));

-- Admin audit logs: admin read & insert only
drop policy if exists "Admins can view audit logs" on public.admin_audit_logs;
create policy "Admins can view audit logs"
  on public.admin_audit_logs for select
  to authenticated
  using (public.is_admin(auth.uid()));

drop policy if exists "Admins can insert audit logs" on public.admin_audit_logs;
create policy "Admins can insert audit logs"
  on public.admin_audit_logs for insert
  to authenticated
  with check (public.is_admin(auth.uid()));

-- Ban enforcement on Suggestions, Upvotes, Polls, and Votes
drop policy if exists "Authenticated users can submit suggestions" on public.suggestions;
create policy "Authenticated users can submit suggestions"
  on public.suggestions for insert
  to authenticated
  with check (
    auth.uid() = suggested_by
    and status = 'active'
    and public.is_not_banned(auth.uid())
  );

drop policy if exists "Submitters or hosts can update suggestions" on public.suggestions;
create policy "Submitters or hosts can update suggestions"
  on public.suggestions for update
  to authenticated
  using (
    (auth.uid() = suggested_by and public.is_not_banned(auth.uid()))
    or public.is_host(auth.uid())
  )
  with check (
    (auth.uid() = suggested_by and public.is_not_banned(auth.uid()) and status = 'archived')
    or public.is_host(auth.uid())
  );

drop policy if exists "Users can upvote active suggestions" on public.suggestion_upvotes;
create policy "Users can upvote active suggestions"
  on public.suggestion_upvotes for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and public.is_not_banned(auth.uid())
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
    and public.is_not_banned(auth.uid())
    and exists (
      select 1 from public.suggestions s
      where s.id = suggestion_id and s.status = 'active'
    )
  );

drop policy if exists "Hosts can delete polls" on public.polls;
create policy "Hosts can delete drafts and admins can delete any poll"
  on public.polls for delete
  to authenticated
  using (
    (public.is_host(auth.uid()) and status = 'draft')
    or public.is_admin(auth.uid())
  );

drop policy if exists "Authenticated users can cast votes on open polls" on public.poll_votes;
create policy "Authenticated users can cast votes on open polls"
  on public.poll_votes for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and public.is_not_banned(auth.uid())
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
    and public.is_not_banned(auth.uid())
    and exists (
      select 1 from public.polls p
      where p.id = poll_id
        and p.status = 'open'
        and (p.closes_at is null or p.closes_at > now())
    )
  )
  with check (
    auth.uid() = user_id
    and public.is_not_banned(auth.uid())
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
    and public.is_not_banned(auth.uid())
    and exists (
      select 1 from public.polls p
      where p.id = poll_id
        and p.status = 'open'
        and (p.closes_at is null or p.closes_at > now())
    )
  );
