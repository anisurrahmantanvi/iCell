-- iCell standalone backend (own Supabase project). Nothing here contains a secret.
-- profiles: one per auth user, created by trigger from signup metadata.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  display_name text,
  avatar_url text,
  badge text,
  created_at timestamptz not null default now(),
  constraint profiles_username_fmt check (username ~ '^[a-z0-9_.]{3,30}$'),
  constraint profiles_display_len check (display_name is null or char_length(display_name) <= 60)
);
create unique index profiles_username_key on public.profiles (lower(username));

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  base text; cand text; n int := 0;
begin
  base := lower(regexp_replace(coalesce(new.raw_user_meta_data->>'username', split_part(new.email,'@',1), 'user'), '[^a-zA-Z0-9_.]', '', 'g'));
  if char_length(base) < 3 then base := 'user' || substr(replace(new.id::text,'-',''),1,6); end if;
  base := left(base, 24);
  cand := base;
  while exists (select 1 from public.profiles where lower(username) = cand) loop
    n := n + 1; cand := base || floor(random()*9000+1000)::int::text;
    exit when n > 20;
  end loop;
  insert into public.profiles (id, username, display_name)
  values (new.id, cand, left(nullif(btrim(coalesce(new.raw_user_meta_data->>'display_name','')),''), 60));
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant select (id, username, display_name, avatar_url, badge) on public.profiles to authenticated;
grant update (display_name, avatar_url) on public.profiles to authenticated;
create policy profiles_select on public.profiles for select to authenticated using (true);
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- generic per-user rate limit
create table public.rate_events (user_id uuid not null, bucket text not null, at timestamptz not null default now());
create index rate_events_idx on public.rate_events (user_id, bucket, at desc);
alter table public.rate_events enable row level security;
revoke all on public.rate_events from anon, authenticated;
create or replace function public.rate_limit_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare col text := tg_argv[0]; lim int := tg_argv[1]::int; win interval := tg_argv[2]::interval; uid uuid; c int;
begin
  uid := (to_jsonb(new)->>col)::uuid;
  delete from public.rate_events where at < now() - interval '1 hour' and user_id = uid;
  select count(*) into c from public.rate_events where user_id = uid and bucket = tg_table_name and at > now() - win;
  if c >= lim then raise exception 'too many requests, slow down'; end if;
  insert into public.rate_events (user_id, bucket) values (uid, tg_table_name);
  return new;
end $$;
revoke all on function public.rate_limit_guard() from public, anon, authenticated;

-- contacts
create table public.contacts (
  owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  contact_id uuid not null references public.profiles(id) on delete cascade,
  nickname text, is_favorite boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (owner_id, contact_id),
  constraint contacts_not_self check (owner_id <> contact_id),
  constraint contacts_nick_len check (nickname is null or char_length(nickname) <= 60)
);
alter table public.contacts enable row level security;
revoke all on public.contacts from anon, authenticated;
grant select, delete on public.contacts to authenticated;
grant insert (contact_id, nickname, is_favorite) on public.contacts to authenticated;
grant update (nickname, is_favorite) on public.contacts to authenticated;
create policy contacts_select on public.contacts for select to authenticated using (owner_id = (select auth.uid()));
create policy contacts_insert on public.contacts for insert to authenticated with check (owner_id = (select auth.uid()));
create policy contacts_update on public.contacts for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy contacts_delete on public.contacts for delete to authenticated using (owner_id = (select auth.uid()));

create or replace function public.search_people(p_query text)
returns table (id uuid, username text, display_name text, avatar_url text, badge text)
language sql stable security invoker set search_path = public as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.badge from public.profiles p
  where auth.uid() is not null and char_length(trim(p_query)) >= 2 and p.id <> auth.uid()
    and (strpos(lower(p.username), lower(trim(p_query))) > 0 or strpos(lower(coalesce(p.display_name,'')), lower(trim(p_query))) > 0)
  order by (lower(p.username) = lower(trim(p_query))) desc, p.username limit 20;
$$;
revoke all on function public.search_people(text) from public, anon;
grant execute on function public.search_people(text) to authenticated;

-- calls
create table public.calls (
  id uuid primary key default gen_random_uuid(),
  caller_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  callee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'ringing',
  created_at timestamptz not null default now(), started_at timestamptz, ended_at timestamptz,
  constraint calls_status_check check (status in ('ringing','accepted','declined','cancelled','missed','ended','failed')),
  constraint calls_not_self check (caller_id <> callee_id)
);
create index calls_callee_idx on public.calls (callee_id, created_at desc);
create index calls_caller_idx on public.calls (caller_id, created_at desc);

create or replace function public.calls_validate() returns trigger language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if tg_op = 'INSERT' then new.status := 'ringing'; return new; end if;
  if new.status = old.status then return old; end if;
  if old.status in ('declined','cancelled','missed','ended','failed') then raise exception 'call already finished'; end if;
  if new.status in ('accepted','declined') then
    if v_me is distinct from old.callee_id or old.status <> 'ringing' then raise exception 'only the callee can answer a ringing call'; end if;
  elsif new.status in ('cancelled','missed') then
    if v_me is distinct from old.caller_id or old.status <> 'ringing' then raise exception 'only the caller can cancel a ringing call'; end if;
  elsif new.status = 'ended' then
    if old.status <> 'accepted' then raise exception 'call was not connected'; end if;
  elsif new.status <> 'failed' then raise exception 'invalid status';
  end if;
  new.caller_id := old.caller_id; new.callee_id := old.callee_id; new.created_at := old.created_at;
  if new.status = 'accepted' then new.started_at := now(); end if;
  if new.status in ('declined','cancelled','missed','ended','failed') then new.ended_at := now(); end if;
  return new;
end $$;
revoke all on function public.calls_validate() from public, anon, authenticated;
create trigger calls_validate_trg before insert or update on public.calls for each row execute function public.calls_validate();
create trigger zz_rate_limit before insert on public.calls for each row execute function public.rate_limit_guard('caller_id','20','1 minute');

alter table public.calls enable row level security;
revoke all on public.calls from anon, authenticated;
grant select on public.calls to authenticated;
grant insert (callee_id) on public.calls to authenticated;
grant update (status) on public.calls to authenticated;
create policy calls_select on public.calls for select to authenticated using ((select auth.uid()) in (caller_id, callee_id));
create policy calls_insert on public.calls for insert to authenticated with check (caller_id = (select auth.uid()));
create policy calls_update on public.calls for update to authenticated using ((select auth.uid()) in (caller_id, callee_id)) with check ((select auth.uid()) in (caller_id, callee_id));

create table public.call_signals (
  id bigint generated always as identity primary key,
  call_id uuid not null references public.calls(id) on delete cascade,
  sender_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind text not null, payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint call_signals_kind_check check (kind in ('offer','answer','ice','hangup')),
  constraint call_signals_payload_size check (pg_column_size(payload) < 16000)
);
create index call_signals_call_idx on public.call_signals (call_id, id);
alter table public.call_signals enable row level security;
revoke all on public.call_signals from anon, authenticated;
grant select on public.call_signals to authenticated;
grant insert (call_id, kind, payload) on public.call_signals to authenticated;
create policy call_signals_select on public.call_signals for select to authenticated
  using (exists (select 1 from public.calls s where s.id = call_id and (select auth.uid()) in (s.caller_id, s.callee_id)));
create policy call_signals_insert on public.call_signals for insert to authenticated
  with check (sender_id = (select auth.uid()) and exists (select 1 from public.calls s where s.id = call_id and (select auth.uid()) in (s.caller_id, s.callee_id) and s.status in ('ringing','accepted')));

-- messages (one-to-one). Send only to someone you added as contact, or who already messaged you.
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  body text not null, created_at timestamptz not null default now(), read_at timestamptz,
  constraint messages_not_self check (sender_id <> recipient_id),
  constraint messages_body_len check (char_length(btrim(body)) between 1 and 2000)
);
create index messages_recipient_idx on public.messages (recipient_id, created_at desc);
create index messages_sender_idx on public.messages (sender_id, created_at desc);
alter table public.messages enable row level security;
revoke all on public.messages from anon, authenticated;
grant select on public.messages to authenticated;
grant insert (recipient_id, body) on public.messages to authenticated;
grant update (read_at) on public.messages to authenticated;
create or replace function public.has_messaged(p_from uuid, p_to uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.messages m where m.sender_id = p_from and m.recipient_id = p_to);
$$;
revoke all on function public.has_messaged(uuid, uuid) from public, anon;
grant execute on function public.has_messaged(uuid, uuid) to authenticated;
create policy messages_select on public.messages for select to authenticated using ((select auth.uid()) in (sender_id, recipient_id));
create policy messages_insert on public.messages for insert to authenticated with check (
  sender_id = (select auth.uid())
  and (exists (select 1 from public.contacts c where c.owner_id = (select auth.uid()) and c.contact_id = recipient_id)
       or public.has_messaged(recipient_id, (select auth.uid()))));
create policy messages_mark_read on public.messages for update to authenticated
  using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));
create trigger zz_rate_limit before insert on public.messages for each row execute function public.rate_limit_guard('sender_id','60','1 minute');

-- push tokens (registration only; sending needs Firebase, not set up yet)
create table public.push_tokens (token text primary key, user_id uuid not null references auth.users(id) on delete cascade, platform text not null default 'android', updated_at timestamptz not null default now());
create index push_tokens_user_idx on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;
revoke all on public.push_tokens from anon, authenticated;
create or replace function public.register_push_token(p_token text) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_token is null or length(p_token) < 20 or length(p_token) > 4096 then raise exception 'invalid token'; end if;
  insert into public.push_tokens (token, user_id) values (p_token, auth.uid()) on conflict (token) do update set user_id = auth.uid(), updated_at = now();
end $$;
create or replace function public.unregister_push_token(p_token text) returns void language plpgsql security definer set search_path = public as $$
begin delete from public.push_tokens where token = p_token and user_id = auth.uid(); end $$;
revoke all on function public.register_push_token(text) from public, anon;
revoke all on function public.unregister_push_token(text) from public, anon;
grant execute on function public.register_push_token(text), public.unregister_push_token(text) to authenticated;

alter publication supabase_realtime add table public.calls, public.call_signals, public.messages;

-- default Supabase helper should not be callable from the API
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
