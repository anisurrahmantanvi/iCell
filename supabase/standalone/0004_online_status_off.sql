-- iCell migration 0004 (online_status_off_0004), applied to the iCell Supabase project as version 20261219104114.
-- Saved from the project's migration history. Run in order after 0001.

alter table public.user_settings drop constraint if exists user_settings_online_check;
alter table public.user_settings add constraint user_settings_online_check check (online in ('everyone','same','off'));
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
  )
  select pid,
    (at is not null and at > now() - interval '90 seconds'
      and (is_me or ol = 'everyone'
           or (ol = 'same' and (ls = 'everyone' or (ls = 'contacts' and in_their_contacts))))),
    case when is_me or ls = 'everyone' or (ls = 'contacts' and in_their_contacts) then at end
  from t;
$$;
revoke all on function public.get_presence(uuid[]) from public, anon;
grant execute on function public.get_presence(uuid[]) to authenticated;
