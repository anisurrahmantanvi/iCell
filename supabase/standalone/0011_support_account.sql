-- iCell Support: an official, verified account people can message from Help & support.
-- Replies are written by the people listed in support_agents (through support_reply), never by a login.

create table if not exists public.support_agents (user_id uuid primary key references public.profiles(id) on delete cascade);
alter table public.support_agents enable row level security;
revoke all on public.support_agents from anon, authenticated;

-- The support account itself. It has no usable password, so nobody can sign in as it.
do $$
declare uid uuid := gen_random_uuid();
begin
  if not exists (select 1 from public.profiles where lower(username) = 'icellsupport') then
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', 'support@icell.invalid',
            extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}'::jsonb,
            '{"username":"icellsupport","display_name":"iCell Support"}'::jsonb, now(), now());
  end if;
  update public.profiles set display_name = 'iCell Support', badge = 'verified' where lower(username) = 'icellsupport';
end $$;

insert into public.support_agents (user_id) select id from public.profiles where lower(username) = 'anisurrahman' on conflict do nothing;

create or replace function public.support_account_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.profiles where lower(username) = 'icellsupport';
$$;

create or replace function public.support_is_agent() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.support_agents where user_id = auth.uid());
$$;

-- "Contact us": makes iCell Support a contact (both ways) and sends one automatic welcome the first time.
create or replace function public.contact_support() returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); sup uuid := public.support_account_id();
begin
  if me is null then raise exception 'sign in first'; end if;
  if sup is null or me = sup then raise exception 'support is not available'; end if;
  insert into public.contacts (owner_id, contact_id) values (me, sup) on conflict do nothing;
  insert into public.contacts (owner_id, contact_id) values (sup, me) on conflict do nothing;
  if not exists (select 1 from public.messages m where (m.sender_id = sup and m.recipient_id = me) or (m.sender_id = me and m.recipient_id = sup)) then
    insert into public.messages (sender_id, recipient_id, body)
    values (sup, me, 'Hi 👋 Thanks for contacting iCell Support. Tell us what you need help with. This first message is automatic; a person from the team will read and reply.');
  end if;
  return sup;
end $$;

create or replace function public.support_inbox()
returns table (user_id uuid, username text, display_name text, last_body text, last_at timestamptz, unread bigint)
language plpgsql stable security definer set search_path = public as $$
declare sup uuid := public.support_account_id();
begin
  if not public.support_is_agent() then raise exception 'not allowed'; end if;
  return query
  select p.id, p.username, p.display_name,
    (select m.body from public.messages m where (m.sender_id = p.id and m.recipient_id = sup) or (m.sender_id = sup and m.recipient_id = p.id) order by m.created_at desc limit 1),
    (select max(m.created_at) from public.messages m where (m.sender_id = p.id and m.recipient_id = sup) or (m.sender_id = sup and m.recipient_id = p.id)),
    (select count(*) from public.messages m where m.sender_id = p.id and m.recipient_id = sup and m.read_at is null)
  from public.profiles p
  where p.id <> sup and exists (select 1 from public.messages m where m.sender_id = p.id and m.recipient_id = sup)
  order by 5 desc;
end $$;

create or replace function public.support_thread(p_user uuid)
returns table (id uuid, from_support boolean, body text, created_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare sup uuid := public.support_account_id();
begin
  if not public.support_is_agent() then raise exception 'not allowed'; end if;
  update public.messages set read_at = now() where sender_id = p_user and recipient_id = sup and read_at is null;
  return query
  select m.id, (m.sender_id = sup), m.body, m.created_at from public.messages m
  where (m.sender_id = p_user and m.recipient_id = sup) or (m.sender_id = sup and m.recipient_id = p_user)
  order by m.created_at;
end $$;

create or replace function public.support_reply(p_user uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare sup uuid := public.support_account_id();
begin
  if not public.support_is_agent() then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.messages m where m.sender_id = p_user and m.recipient_id = sup) then raise exception 'this person has not written to support'; end if;
  insert into public.messages (sender_id, recipient_id, body) values (sup, p_user, p_body);
end $$;

revoke all on function public.support_account_id(), public.support_is_agent(), public.contact_support(), public.support_inbox(), public.support_thread(uuid), public.support_reply(uuid, text) from public, anon;
grant execute on function public.support_account_id(), public.support_is_agent(), public.contact_support(), public.support_inbox(), public.support_thread(uuid), public.support_reply(uuid, text) to authenticated;
