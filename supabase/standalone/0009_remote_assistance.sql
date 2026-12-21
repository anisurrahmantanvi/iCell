-- 0009: Remote Assistance (consent-based support sessions).
-- Rules enforced here, not only in the app:
--  * only a person the owner has saved as a contact (and not blocked) can ask for a session
--  * the owner decides what is allowed (view / control / typing / clipboard / files) and for how long (5-60 min)
--  * either side can end it at any time; the owner can switch single permissions off during the session
--  * nothing can be sent after the session ends or its time is over
create table if not exists public.support_sessions (
  id uuid primary key default gen_random_uuid(),
  helper_id uuid not null references auth.users(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'requested' check (status in ('requested','approved','active','ended','declined','cancelled','revoked','expired')),
  ask_view boolean not null default true,
  ask_control boolean not null default false,
  ask_type boolean not null default false,
  ask_clipboard boolean not null default false,
  ask_files boolean not null default false,
  allow_view boolean not null default false,
  allow_control boolean not null default false,
  allow_type boolean not null default false,
  allow_clipboard boolean not null default false,
  allow_files boolean not null default false,
  minutes int not null default 15 check (minutes between 5 and 60),
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  started_at timestamptz,
  expires_at timestamptz,
  ended_at timestamptz,
  ended_by uuid,
  end_reason text check (char_length(end_reason) <= 60),
  device_info jsonb check (device_info is null or pg_column_size(device_info) < 2000),
  check (helper_id <> owner_id)
);
create index if not exists support_sessions_helper on public.support_sessions (helper_id, created_at desc);
create index if not exists support_sessions_owner on public.support_sessions (owner_id, created_at desc);

create table if not exists public.support_signals (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.support_sessions(id) on delete cascade,
  sender_id uuid not null default auth.uid(),
  kind text not null check (kind in ('offer','answer','ice','bye')),
  payload jsonb not null check (pg_column_size(payload) < 20000),
  created_at timestamptz not null default now()
);
create index if not exists support_signals_session on public.support_signals (session_id, id);

create table if not exists public.support_events (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.support_sessions(id) on delete cascade,
  actor_id uuid,
  kind text not null check (char_length(kind) <= 40),
  detail text check (char_length(detail) <= 200),
  at timestamptz not null default now()
);
create index if not exists support_events_session on public.support_events (session_id, id);

alter table public.support_sessions enable row level security;
alter table public.support_signals enable row level security;
alter table public.support_events enable row level security;

create policy support_sessions_select on public.support_sessions for select to authenticated
  using ((select auth.uid()) in (helper_id, owner_id));

create policy support_signals_select on public.support_signals for select to authenticated
  using (exists (select 1 from public.support_sessions s where s.id = session_id and (select auth.uid()) in (s.helper_id, s.owner_id)));
create policy support_signals_insert on public.support_signals for insert to authenticated
  with check (sender_id = (select auth.uid()) and exists (
    select 1 from public.support_sessions s
    where s.id = session_id and (select auth.uid()) in (s.helper_id, s.owner_id)
      and s.status in ('approved','active') and (s.expires_at is null or s.expires_at > now())));

create policy support_events_select on public.support_events for select to authenticated
  using (exists (select 1 from public.support_sessions s where s.id = session_id and (select auth.uid()) in (s.helper_id, s.owner_id)));

-- No direct writes to sessions or events: everything goes through the functions below.
revoke insert, update, delete on public.support_sessions from anon, authenticated;
revoke insert, update, delete on public.support_events from anon, authenticated;
revoke update, delete on public.support_signals from anon, authenticated;

-- The helper asks the owner for a session.
create or replace function public.support_request(p_owner uuid, p_view boolean, p_control boolean, p_type boolean, p_clipboard boolean, p_files boolean, p_minutes int)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); sid uuid; n int;
begin
  if me is null then raise exception 'sign in first'; end if;
  if p_owner is null or p_owner = me then raise exception 'not allowed'; end if;
  if public.is_blocked_between(me, p_owner) then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.contacts c where c.owner_id = p_owner and c.contact_id = me) then
    raise exception 'this person has not added you as a contact';
  end if;
  update public.support_sessions set status = 'expired', ended_at = now(), end_reason = 'timeout'
    where status in ('requested','approved','active') and (created_at < now() - interval '2 hours' or expires_at < now());
  if exists (select 1 from public.support_sessions where status in ('requested','approved','active') and ((helper_id = me and owner_id = p_owner) or (helper_id = p_owner and owner_id = me))) then
    raise exception 'a session is already open';
  end if;
  select count(*) into n from public.support_sessions where helper_id = me and created_at > now() - interval '1 hour';
  if n >= 5 then raise exception 'too many requests, slow down'; end if;
  insert into public.support_sessions (helper_id, owner_id, ask_view, ask_control, ask_type, ask_clipboard, ask_files, minutes)
    values (me, p_owner, coalesce(p_view, true), coalesce(p_control, false), coalesce(p_type, false), coalesce(p_clipboard, false), coalesce(p_files, false), least(60, greatest(5, coalesce(p_minutes, 15))))
    returning id into sid;
  insert into public.support_events (session_id, actor_id, kind) values (sid, me, 'requested');
  return sid;
end $$;

-- The owner answers. They can only grant what was asked, and may choose a shorter time.
create or replace function public.support_respond(p_id uuid, p_accept boolean, p_view boolean, p_control boolean, p_type boolean, p_clipboard boolean, p_files boolean, p_minutes int)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); s public.support_sessions;
begin
  select * into s from public.support_sessions where id = p_id for update;
  if not found or s.owner_id is distinct from me then raise exception 'not allowed'; end if;
  if s.status <> 'requested' then raise exception 'this request is no longer open'; end if;
  if s.created_at < now() - interval '10 minutes' then
    update public.support_sessions set status = 'expired', ended_at = now(), end_reason = 'timeout' where id = p_id;
    raise exception 'this request has expired';
  end if;
  if not coalesce(p_accept, false) then
    update public.support_sessions set status = 'declined', ended_at = now(), ended_by = me where id = p_id;
    insert into public.support_events (session_id, actor_id, kind) values (p_id, me, 'declined');
    return;
  end if;
  update public.support_sessions set
    status = 'approved', approved_at = now(),
    allow_view = s.ask_view and coalesce(p_view, false),
    allow_control = s.ask_control and coalesce(p_control, false),
    allow_type = s.ask_type and coalesce(p_type, false),
    allow_clipboard = s.ask_clipboard and coalesce(p_clipboard, false),
    allow_files = s.ask_files and coalesce(p_files, false),
    minutes = least(s.minutes, greatest(5, coalesce(p_minutes, s.minutes))),
    expires_at = now() + interval '5 minutes'   -- time to connect; reset when the session really starts
  where id = p_id;
  insert into public.support_events (session_id, actor_id, kind) values (p_id, me, 'approved');
end $$;

-- The owner's phone starts the session once connected: the timer begins now.
create or replace function public.support_start(p_id uuid, p_device jsonb)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); s public.support_sessions; until timestamptz;
begin
  select * into s from public.support_sessions where id = p_id for update;
  if not found or s.owner_id is distinct from me then raise exception 'not allowed'; end if;
  if s.status = 'active' then return s.expires_at; end if;
  if s.status <> 'approved' or s.expires_at < now() then raise exception 'session is not open'; end if;
  until := now() + make_interval(mins => s.minutes);
  update public.support_sessions set status = 'active', started_at = now(), expires_at = until, device_info = p_device where id = p_id;
  insert into public.support_events (session_id, actor_id, kind, detail) values (p_id, me, 'started', s.minutes || ' min');
  return until;
end $$;

-- Either side ends it. The owner ending it counts as "revoked" once it was active.
create or replace function public.support_end(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); s public.support_sessions; st text;
begin
  select * into s from public.support_sessions where id = p_id for update;
  if not found or me not in (s.helper_id, s.owner_id) then raise exception 'not allowed'; end if;
  if s.status in ('ended','declined','cancelled','revoked','expired') then return; end if;
  st := case when s.status = 'requested' and me = s.helper_id then 'cancelled'
             when s.expires_at is not null and s.expires_at < now() then 'expired'
             when me = s.owner_id then 'revoked'
             else 'ended' end;
  update public.support_sessions set status = st, ended_at = now(), ended_by = me, end_reason = left(coalesce(p_reason, ''), 60) where id = p_id;
  insert into public.support_events (session_id, actor_id, kind, detail) values (p_id, me, st, left(coalesce(p_reason, ''), 200));
  insert into public.support_signals (session_id, sender_id, kind, payload) values (p_id, me, 'bye', '{}'::jsonb);
end $$;

-- The owner switches single permissions off (never on) while the session runs.
create or replace function public.support_revoke(p_id uuid, p_what text)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); s public.support_sessions;
begin
  select * into s from public.support_sessions where id = p_id for update;
  if not found or s.owner_id is distinct from me then raise exception 'not allowed'; end if;
  if s.status not in ('approved','active') then raise exception 'session is not open'; end if;
  if p_what = 'control' then update public.support_sessions set allow_control = false, allow_type = false where id = p_id;
  elsif p_what = 'type' then update public.support_sessions set allow_type = false where id = p_id;
  elsif p_what = 'clipboard' then update public.support_sessions set allow_clipboard = false where id = p_id;
  elsif p_what = 'files' then update public.support_sessions set allow_files = false where id = p_id;
  elsif p_what = 'view' then update public.support_sessions set allow_view = false, allow_control = false, allow_type = false where id = p_id;
  else raise exception 'unknown permission'; end if;
  insert into public.support_events (session_id, actor_id, kind, detail) values (p_id, me, 'revoked_permission', p_what);
end $$;

-- A short line in the session log (what happened, never the content).
create or replace function public.support_log(p_id uuid, p_kind text, p_detail text)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); s public.support_sessions;
begin
  select * into s from public.support_sessions where id = p_id;
  if not found or me not in (s.helper_id, s.owner_id) then raise exception 'not allowed'; end if;
  if s.status not in ('approved','active') then return; end if;
  if p_kind not in ('screen_view','touch','text','back','home','recents','clipboard','file','call','zoom','note') then raise exception 'unknown event'; end if;
  if (select count(*) from public.support_events where session_id = p_id and at > now() - interval '1 minute') > 120 then return; end if;
  insert into public.support_events (session_id, actor_id, kind, detail) values (p_id, me, p_kind, left(coalesce(p_detail, ''), 200));
end $$;

revoke all on function public.support_request(uuid, boolean, boolean, boolean, boolean, boolean, int) from public, anon;
revoke all on function public.support_respond(uuid, boolean, boolean, boolean, boolean, boolean, boolean, int) from public, anon;
revoke all on function public.support_start(uuid, jsonb) from public, anon;
revoke all on function public.support_end(uuid, text) from public, anon;
revoke all on function public.support_revoke(uuid, text) from public, anon;
revoke all on function public.support_log(uuid, text, text) from public, anon;
grant execute on function public.support_request(uuid, boolean, boolean, boolean, boolean, boolean, int) to authenticated;
grant execute on function public.support_respond(uuid, boolean, boolean, boolean, boolean, boolean, boolean, int) to authenticated;
grant execute on function public.support_start(uuid, jsonb) to authenticated;
grant execute on function public.support_end(uuid, text) to authenticated;
grant execute on function public.support_revoke(uuid, text) to authenticated;
grant execute on function public.support_log(uuid, text, text) to authenticated;

alter publication supabase_realtime add table public.support_sessions;
alter publication supabase_realtime add table public.support_signals;

-- Table privileges (RLS above still decides which rows).
grant select on public.support_sessions, public.support_events, public.support_signals to authenticated;
grant insert (session_id, kind, payload) on public.support_signals to authenticated;
grant usage on sequence public.support_signals_id_seq to authenticated;
