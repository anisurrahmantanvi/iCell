-- iCell migration 0008: group photo, safe account deletion, username availability check.
-- Nothing here contains a secret.

-- 1) Group photo (stored in the public "avatars" bucket, inside the uploader's own folder).
alter table public.groups add column if not exists avatar_url text;
alter table public.groups drop constraint if exists groups_avatar_url_check;
alter table public.groups add constraint groups_avatar_url_check
  check (avatar_url is null or avatar_url like 'https://igfgcrskkcsnioedsoku.supabase.co/storage/v1/object/public/avatars/%');
grant update (avatar_url) on public.groups to authenticated;  -- the existing groups_rename policy still limits this to group admins

drop function if exists public.my_groups();
create or replace function public.my_groups()
returns table (id uuid, name text, member_count bigint, last_body text, last_sender uuid, last_at timestamptz, unread bigint, avatar_url text)
language sql stable security invoker set search_path = public as $$
  select g.id, g.name,
    (select count(*) from public.group_members x where x.group_id = g.id),
    lm.body, lm.sender_id, coalesce(lm.created_at, g.created_at),
    (select count(*) from public.group_messages m where m.group_id = g.id and m.sender_id <> auth.uid() and m.created_at > gm.last_read_at),
    g.avatar_url
  from public.groups g
  join public.group_members gm on gm.group_id = g.id and gm.user_id = auth.uid()
  left join lateral (select body, sender_id, created_at from public.group_messages m where m.group_id = g.id order by created_at desc limit 1) lm on true
  order by coalesce(lm.created_at, g.created_at) desc;
$$;
revoke all on function public.my_groups() from public, anon;
grant execute on function public.my_groups() to authenticated;

-- 2) Account deletion. The Edge function "delete-account" (service role) calls this first, then deletes the login.
-- Without it, deleting the person who created a group would delete the whole group for everyone else.
create or replace function public.prepare_account_deletion(p_user uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare g record; nxt uuid;
begin
  for g in select id from public.groups where created_by = p_user loop
    select user_id into nxt from public.group_members
     where group_id = g.id and user_id <> p_user
     order by (role = 'admin') desc, joined_at limit 1;
    if nxt is not null then
      update public.groups set created_by = nxt where id = g.id;
      update public.group_members set role = 'admin' where group_id = g.id and user_id = nxt;
    end if;
  end loop;
end $$;
revoke all on function public.prepare_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;

-- 3) Is this username free in iCell? Callable before sign-up (only answers yes or no).
create or replace function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_username ~ '^[A-Za-z0-9_]{3,20}$'
     and not exists (select 1 from public.profiles where lower(username) = lower(p_username));
$$;
revoke all on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated;
