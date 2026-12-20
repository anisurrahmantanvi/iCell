-- iCell migration 0003 (icell_privacy_presence_requests_0003), applied to the iCell Supabase project as version 20261219055405.
-- Saved from the project's migration history. Run in order after 0001.

-- per-person settings + presence heartbeat
create table public.user_settings (
  user_id uuid primary key default auth.uid() references public.profiles(id) on delete cascade,
  last_seen text not null default 'everyone',
  online text not null default 'everyone',
  last_seen_at timestamptz,
  constraint user_settings_last_seen_check check (last_seen in ('everyone','contacts','nobody')),
  constraint user_settings_online_check check (online in ('everyone','same'))
);
alter table public.user_settings enable row level security;
revoke all on public.user_settings from anon, authenticated;
grant select on public.user_settings to authenticated;
grant insert (last_seen, online) on public.user_settings to authenticated;
grant update (last_seen, online) on public.user_settings to authenticated;
create policy us_select on public.user_settings for select to authenticated using (user_id = (select auth.uid()));
create policy us_insert on public.user_settings for insert to authenticated with check (user_id = (select auth.uid()));
create policy us_update on public.user_settings for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create or replace function public.touch_presence() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.user_settings (user_id, last_seen_at) values (auth.uid(), now())
  on conflict (user_id) do update set last_seen_at = now();
end $$;

create or replace function public.get_presence(p_ids uuid[])
returns table (id uuid, online boolean, last_seen timestamptz)
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid() as uid),
  t as (
    select p.id as pid,
      coalesce(s.last_seen, 'everyone') as ls, coalesce(s.online, 'everyone') as ol, s.last_seen_at as at,
      (p.id = (select uid from me)) as is_me,
      exists (select 1 from public.contacts c where c.owner_id = p.id and c.contact_id = (select uid from me)) as in_their_contacts
    from public.profiles p left join public.user_settings s on s.user_id = p.id
    where (select uid from me) is not null and p.id = any (p_ids[1:100])
  )
  select pid,
    (at is not null and at > now() - interval '90 seconds'
      and (is_me or ol = 'everyone' or ls = 'everyone' or (ls = 'contacts' and in_their_contacts))),
    case when is_me or ls = 'everyone' or (ls = 'contacts' and in_their_contacts) then at end
  from t;
$$;
revoke all on function public.touch_presence() from public, anon;
revoke all on function public.get_presence(uuid[]) from public, anon;
grant execute on function public.touch_presence(), public.get_presence(uuid[]) to authenticated;

-- message requests: people not in my contacts who wrote to me and I never wrote back to
create table public.dismissed_requests (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  other_id uuid not null references public.profiles(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (user_id, other_id)
);
alter table public.dismissed_requests enable row level security;
revoke all on public.dismissed_requests from anon, authenticated;
create or replace function public.dismiss_request(p_other uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into public.dismissed_requests (user_id, other_id, at) values (auth.uid(), p_other, now())
  on conflict (user_id, other_id) do update set at = now();
end $$;
revoke all on function public.dismiss_request(uuid) from public, anon;
grant execute on function public.dismiss_request(uuid) to authenticated;

create or replace function public.my_message_requests()
returns table (other_id uuid, last_body text, last_at timestamptz, unread bigint)
language sql stable security definer set search_path = public as $$
  select m.sender_id,
    (array_agg(m.body order by m.created_at desc))[1],
    max(m.created_at),
    count(*) filter (where m.read_at is null)
  from public.messages m
  where auth.uid() is not null
    and m.recipient_id = auth.uid()
    and not exists (select 1 from public.contacts c where c.owner_id = auth.uid() and c.contact_id = m.sender_id)
    and not exists (select 1 from public.messages s where s.sender_id = auth.uid() and s.recipient_id = m.sender_id)
  group by m.sender_id
  having not exists (select 1 from public.dismissed_requests d where d.user_id = auth.uid() and d.other_id = m.sender_id and d.at >= max(m.created_at))
  order by max(m.created_at) desc;
$$;
revoke all on function public.my_message_requests() from public, anon;
grant execute on function public.my_message_requests() to authenticated;
