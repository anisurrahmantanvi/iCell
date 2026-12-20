-- iCell migration 0006 (block_media_live_video_0006), applied to the iCell Supabase project as version 20261219162436.
-- Saved from the project's migration history. Run in order after 0001.

-- ===== Block =====
create table public.blocks (
  blocker_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.blocks enable row level security;
create policy blocks_select on public.blocks for select using (blocker_id = (select auth.uid()));
create policy blocks_insert on public.blocks for insert with check (blocker_id = (select auth.uid()));
create policy blocks_delete on public.blocks for delete using (blocker_id = (select auth.uid()));
revoke all on public.blocks from anon, authenticated;
grant select, insert, delete on public.blocks to authenticated;

create or replace function public.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;
revoke all on function public.is_blocked_between(uuid, uuid) from public, anon;
grant execute on function public.is_blocked_between(uuid, uuid) to authenticated;

drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert with check (
  sender_id = (select auth.uid())
  and (exists (select 1 from public.contacts c where c.owner_id = (select auth.uid()) and c.contact_id = messages.recipient_id)
       or public.has_messaged(recipient_id, (select auth.uid())))
  and not public.is_blocked_between(sender_id, recipient_id)
);

create or replace function public.my_message_requests()
returns table(other_id uuid, last_body text, last_at timestamptz, unread bigint)
language sql stable security definer set search_path to 'public' as $$
  select m.sender_id,
    (array_agg(m.body order by m.created_at desc))[1],
    max(m.created_at),
    count(*) filter (where m.read_at is null)
  from public.messages m
  where auth.uid() is not null
    and m.recipient_id = auth.uid()
    and not public.is_blocked_between(auth.uid(), m.sender_id)
    and not exists (select 1 from public.contacts c where c.owner_id = auth.uid() and c.contact_id = m.sender_id)
    and not exists (select 1 from public.messages s where s.sender_id = auth.uid() and s.recipient_id = m.sender_id)
  group by m.sender_id
  having not exists (select 1 from public.dismissed_requests d where d.user_id = auth.uid() and d.other_id = m.sender_id and d.at >= max(m.created_at))
  order by max(m.created_at) desc;
$$;

create or replace function public.get_presence(p_ids uuid[])
returns table(id uuid, online boolean, last_seen timestamptz)
language sql stable security definer set search_path to 'public' as $$
  with me as (select auth.uid() as uid),
  t as (
    select p.id as pid,
      coalesce(s.last_seen,'everyone') as ls, coalesce(s.online,'everyone') as ol, s.last_seen_at as at,
      (p.id = (select uid from me)) as is_me,
      exists (select 1 from public.contacts c where c.owner_id = p.id and c.contact_id = (select uid from me)) as in_their_contacts
    from public.profiles p left join public.user_settings s on s.user_id = p.id
    where (select uid from me) is not null and p.id = any (p_ids[1:100])
      and not public.is_blocked_between((select uid from me), p.id)
  )
  select pid,
    (at is not null and at > now() - interval '90 seconds'
      and (is_me or ol = 'everyone' or (ol = 'same' and (ls = 'everyone' or (ls = 'contacts' and in_their_contacts))))),
    case when is_me or ls = 'everyone' or (ls = 'contacts' and in_their_contacts) then at end
  from t;
$$;

-- ===== Calls: voice / video, blocked people cannot call =====
alter table public.calls add column if not exists kind text not null default 'voice' check (kind in ('voice','video'));
grant insert (kind) on public.calls to authenticated;

create or replace function public.calls_validate()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_me uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    if public.is_blocked_between(new.caller_id, new.callee_id) then raise exception 'not allowed'; end if;
    if exists (select 1 from public.contacts c where c.owner_id = new.callee_id and c.contact_id = new.caller_id)
       or exists (select 1 from public.messages m where m.sender_id = new.callee_id and m.recipient_id = new.caller_id) then
      new.status := 'ringing';
    else
      new.status := 'request';
    end if;
    return new;
  end if;
  if new.status = old.status then return old; end if;
  if old.status in ('declined','cancelled','missed','ended','failed') then raise exception 'call already finished'; end if;
  if new.status = 'accepted' then
    if v_me is distinct from old.callee_id or old.status <> 'ringing' then raise exception 'only the callee can answer a ringing call'; end if;
  elsif new.status = 'declined' then
    if v_me is distinct from old.callee_id or old.status not in ('ringing','request') then raise exception 'only the callee can answer a ringing call'; end if;
  elsif new.status in ('cancelled','missed') then
    if v_me is distinct from old.caller_id or old.status not in ('ringing','request') then raise exception 'only the caller can cancel a ringing call'; end if;
  elsif new.status = 'ended' then
    if old.status <> 'accepted' then raise exception 'call was not connected'; end if;
  elsif new.status <> 'failed' then raise exception 'invalid status';
  end if;
  if old.status = 'request' and new.status = 'failed' then raise exception 'invalid status'; end if;
  new.caller_id := old.caller_id; new.callee_id := old.callee_id; new.created_at := old.created_at; new.kind := old.kind;
  if new.status = 'accepted' then new.started_at := now(); end if;
  if new.status in ('declined','cancelled','missed','ended','failed') then new.ended_at := now(); end if;
  return new;
end $$;

-- ===== Photos (private bucket, path: sender/recipient/file) =====
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-media', 'chat-media', false, 10485760, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy chat_media_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'chat-media' and (storage.foldername(name))[1] = (select auth.uid())::text
);
create policy chat_media_select on storage.objects for select to authenticated using (
  bucket_id = 'chat-media' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or ((storage.foldername(name))[2] = (select auth.uid())::text and storage.filename(name) not like 'once-%')
  )
);
create policy chat_media_delete on storage.objects for delete to authenticated using (
  bucket_id = 'chat-media' and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- ===== View once =====
create table public.view_once_opened (
  message_id uuid primary key references public.messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now()
);
alter table public.view_once_opened enable row level security;
revoke all on public.view_once_opened from anon, authenticated;

create or replace function public.view_once_state(p_message uuid) returns text
language plpgsql stable security definer set search_path to 'public' as $$
declare m record; opened boolean;
begin
  select sender_id, recipient_id into m from public.messages where id = p_message and (sender_id = auth.uid() or recipient_id = auth.uid());
  if not found then return null; end if;
  select exists (select 1 from public.view_once_opened where message_id = p_message) into opened;
  if m.sender_id = auth.uid() then return case when opened then 'opened' else 'sent' end; end if;
  return case when opened then 'opened' else 'new' end;
end $$;
revoke all on function public.view_once_state(uuid) from public, anon;
grant execute on function public.view_once_state(uuid) to authenticated;

-- ===== Live location with a timer =====
create table public.live_locations (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  accuracy real,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  stopped_at timestamptz,
  check (sender_id <> recipient_id)
);
create index on public.live_locations (recipient_id);
alter table public.live_locations enable row level security;
create policy live_select on public.live_locations for select using (
  sender_id = (select auth.uid())
  or (recipient_id = (select auth.uid()) and stopped_at is null and expires_at > now() and not public.is_blocked_between(sender_id, recipient_id))
);
create policy live_insert on public.live_locations for insert with check (
  sender_id = (select auth.uid())
  and expires_at > now() and expires_at <= now() + interval '8 hours 5 minutes'
  and (exists (select 1 from public.contacts c where c.owner_id = (select auth.uid()) and c.contact_id = live_locations.recipient_id)
       or public.has_messaged(recipient_id, (select auth.uid())))
  and not public.is_blocked_between(sender_id, recipient_id)
);
create policy live_update on public.live_locations for update using (
  sender_id = (select auth.uid()) and stopped_at is null and expires_at > now()
) with check (sender_id = (select auth.uid()));
revoke all on public.live_locations from anon, authenticated;
grant select on public.live_locations to authenticated;
grant insert (recipient_id, lat, lng, accuracy, expires_at) on public.live_locations to authenticated;
grant update (lat, lng, accuracy, stopped_at) on public.live_locations to authenticated;

create or replace function public.live_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger live_locations_touch before update on public.live_locations for each row execute function public.live_touch();
