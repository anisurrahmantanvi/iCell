-- iCell migration 0007 (security_hardening_0007), applied to the iCell Supabase project as version 20261219212433.
-- Saved from the project's migration history. Run in order after 0001.

-- Helper functions must not let a signed-in person probe other people's relationships.
create or replace function public.has_messaged(p_from uuid, p_to uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select (auth.uid() is null or auth.uid() in (p_from, p_to))
     and exists (select 1 from public.messages m where m.sender_id = p_from and m.recipient_id = p_to);
$$;
create or replace function public.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select (auth.uid() is null or auth.uid() in (a, b))
     and exists (select 1 from public.blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;
create or replace function public.is_group_member(p_group uuid, p_user uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select (auth.uid() is null or p_user = auth.uid())
     and exists (select 1 from public.group_members m where m.group_id = p_group and m.user_id = p_user);
$$;
create or replace function public.is_group_admin(p_group uuid, p_user uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select (auth.uid() is null or p_user = auth.uid())
     and exists (select 1 from public.group_members m where m.group_id = p_group and m.user_id = p_user and m.role = 'admin');
$$;
create or replace function public.live_touch() returns trigger language plpgsql set search_path to 'public' as $$
begin new.updated_at := now(); return new; end $$;

-- Nobody can be put into a group by someone they blocked (or who blocked them).
create or replace function public.add_group_members(p_group uuid, p_members uuid[]) returns void
language plpgsql security definer set search_path to 'public' as $$
declare me uuid := auth.uid(); m uuid;
begin
  if not public.is_group_admin(p_group, me) then raise exception 'only a group admin can add people'; end if;
  if (select count(*) from public.group_members where group_id = p_group) + coalesce(array_length(p_members, 1), 0) > 50 then raise exception 'a group can have 50 people at most'; end if;
  foreach m in array coalesce(p_members, '{}') loop
    if not exists (select 1 from public.contacts c where c.owner_id = me and c.contact_id = m) then raise exception 'you can only add people from your contacts'; end if;
    if public.is_blocked_between(me, m) then raise exception 'you can only add people from your contacts'; end if;
    insert into public.group_members (group_id, user_id) values (p_group, m) on conflict do nothing;
  end loop;
end $$;

-- Extra rate limits against spam
create trigger zz_rate_limit before insert on public.contacts for each row execute function public.rate_limit_guard('owner_id', '60', '1 hour');
create trigger zz_rate_limit before insert on public.blocks for each row execute function public.rate_limit_guard('blocker_id', '40', '1 hour');
create trigger zz_rate_limit before insert on public.live_locations for each row execute function public.rate_limit_guard('sender_id', '12', '1 hour');

revoke execute on function public.live_touch() from public, anon, authenticated;
comment on table public.rate_events is 'Server-only counters for rate limiting. No client access by design.';
comment on table public.dismissed_requests is 'Written only through dismiss_request(). No direct client access by design.';
comment on table public.push_tokens is 'Written only through register_push_token(). No direct client access by design.';
comment on table public.view_once_opened is 'Written only by the view-once edge function. No client access by design.';
