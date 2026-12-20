-- iCell migration 0002 (icell_groups_and_avatars_0002), applied to the iCell Supabase project as version 20261218195004.
-- Saved from the project's migration history. Run in order after 0001.

-- profile photos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 1048576, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy avatars_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_select_own on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_update_own on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
alter table public.profiles add constraint profiles_avatar_url_check
  check (avatar_url is null or avatar_url like 'https://igfgcrskkcsnioedsoku.supabase.co/storage/v1/object/public/avatars/%');

-- groups
create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint groups_name_len check (char_length(btrim(name)) between 1 and 60)
);
create table public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member',
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  primary key (group_id, user_id),
  constraint group_members_role check (role in ('admin','member'))
);
create index group_members_user_idx on public.group_members (user_id);
create table public.group_messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  sender_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  constraint group_messages_body_len check (char_length(btrim(body)) between 1 and 2000)
);
create index group_messages_group_idx on public.group_messages (group_id, created_at desc);

create or replace function public.is_group_member(p_group uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members m where m.group_id = p_group and m.user_id = p_user);
$$;
create or replace function public.is_group_admin(p_group uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members m where m.group_id = p_group and m.user_id = p_user and m.role = 'admin');
$$;
revoke all on function public.is_group_member(uuid, uuid), public.is_group_admin(uuid, uuid) from public, anon;
grant execute on function public.is_group_member(uuid, uuid), public.is_group_admin(uuid, uuid) to authenticated;

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_messages enable row level security;
revoke all on public.groups, public.group_members, public.group_messages from anon, authenticated;
grant select on public.groups to authenticated;
grant update (name) on public.groups to authenticated;
grant select, delete on public.group_members to authenticated;
grant update (last_read_at) on public.group_members to authenticated;
grant select on public.group_messages to authenticated;
grant insert (group_id, body) on public.group_messages to authenticated;

create policy groups_select on public.groups for select to authenticated using (public.is_group_member(id, (select auth.uid())));
create policy groups_rename on public.groups for update to authenticated
  using (public.is_group_admin(id, (select auth.uid()))) with check (public.is_group_admin(id, (select auth.uid())));
create policy gm_select on public.group_members for select to authenticated using (public.is_group_member(group_id, (select auth.uid())));
create policy gm_leave on public.group_members for delete to authenticated using (user_id = (select auth.uid()));
create policy gm_read on public.group_members for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy gmsg_select on public.group_messages for select to authenticated using (public.is_group_member(group_id, (select auth.uid())));
create policy gmsg_insert on public.group_messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and public.is_group_member(group_id, (select auth.uid())));
create trigger zz_rate_limit before insert on public.group_messages for each row execute function public.rate_limit_guard('sender_id','60','1 minute');

create or replace function public.create_group(p_name text, p_members uuid[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gid uuid; m uuid; ids uuid[];
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 60 then raise exception 'group name must be 1 to 60 characters'; end if;
  select coalesce(array_agg(distinct x), '{}') into ids from unnest(coalesce(p_members, '{}')) x where x <> me;
  if coalesce(array_length(ids, 1), 0) < 1 then raise exception 'add at least one person'; end if;
  if array_length(ids, 1) > 49 then raise exception 'a group can have 50 people at most'; end if;
  if (select count(*) from public.groups where created_by = me and created_at > now() - interval '1 day') >= 20 then raise exception 'too many groups today'; end if;
  foreach m in array ids loop
    if not exists (select 1 from public.contacts c where c.owner_id = me and c.contact_id = m) then raise exception 'you can only add people from your contacts'; end if;
  end loop;
  insert into public.groups (name, created_by) values (btrim(p_name), me) returning id into gid;
  insert into public.group_members (group_id, user_id, role) values (gid, me, 'admin');
  insert into public.group_members (group_id, user_id) select gid, x from unnest(ids) x;
  return gid;
end $$;
create or replace function public.add_group_members(p_group uuid, p_members uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m uuid;
begin
  if not public.is_group_admin(p_group, me) then raise exception 'only a group admin can add people'; end if;
  if (select count(*) from public.group_members where group_id = p_group) + coalesce(array_length(p_members, 1), 0) > 50 then raise exception 'a group can have 50 people at most'; end if;
  foreach m in array coalesce(p_members, '{}') loop
    if not exists (select 1 from public.contacts c where c.owner_id = me and c.contact_id = m) then raise exception 'you can only add people from your contacts'; end if;
    insert into public.group_members (group_id, user_id) values (p_group, m) on conflict do nothing;
  end loop;
end $$;
revoke all on function public.create_group(text, uuid[]), public.add_group_members(uuid, uuid[]) from public, anon;
grant execute on function public.create_group(text, uuid[]), public.add_group_members(uuid, uuid[]) to authenticated;

create or replace function public.group_after_leave() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.group_members where group_id = old.group_id) then
    delete from public.groups where id = old.group_id;
  elsif not exists (select 1 from public.group_members where group_id = old.group_id and role = 'admin') then
    update public.group_members set role = 'admin'
     where (group_id, user_id) = (select group_id, user_id from public.group_members where group_id = old.group_id order by joined_at limit 1);
  end if;
  return old;
end $$;
revoke all on function public.group_after_leave() from public, anon, authenticated;
create trigger group_after_leave_trg after delete on public.group_members for each row execute function public.group_after_leave();

create or replace function public.my_groups()
returns table (id uuid, name text, member_count bigint, last_body text, last_sender uuid, last_at timestamptz, unread bigint)
language sql stable security invoker set search_path = public as $$
  select g.id, g.name,
    (select count(*) from public.group_members x where x.group_id = g.id),
    lm.body, lm.sender_id, coalesce(lm.created_at, g.created_at),
    (select count(*) from public.group_messages m where m.group_id = g.id and m.sender_id <> auth.uid() and m.created_at > gm.last_read_at)
  from public.groups g
  join public.group_members gm on gm.group_id = g.id and gm.user_id = auth.uid()
  left join lateral (select body, sender_id, created_at from public.group_messages m where m.group_id = g.id order by created_at desc limit 1) lm on true
  order by coalesce(lm.created_at, g.created_at) desc;
$$;
revoke all on function public.my_groups() from public, anon;
grant execute on function public.my_groups() to authenticated;

alter publication supabase_realtime add table public.group_messages, public.group_members;
