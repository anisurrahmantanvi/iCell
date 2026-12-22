-- Call privacy: who may start a call to me ('everyone' | 'contacts' | 'nobody').
alter table public.user_settings add column if not exists calls_from text not null default 'everyone';
alter table public.user_settings drop constraint if exists user_settings_calls_from_chk;
alter table public.user_settings add constraint user_settings_calls_from_chk check (calls_from in ('everyone','contacts','nobody'));
grant insert (calls_from), update (calls_from) on public.user_settings to authenticated;

create or replace function public.calls_validate()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare v_me uuid := auth.uid(); v_pref text;
begin
  if tg_op = 'INSERT' then
    if public.is_blocked_between(new.caller_id, new.callee_id) then raise exception 'not allowed'; end if;
    select calls_from into v_pref from public.user_settings where user_id = new.callee_id;
    if v_pref = 'nobody' then raise exception 'This person does not take calls.'; end if;
    if v_pref = 'contacts' and not exists (select 1 from public.contacts c where c.owner_id = new.callee_id and c.contact_id = new.caller_id) then
      raise exception 'This person only takes calls from their contacts.';
    end if;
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
end $function$;
