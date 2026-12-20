-- iCell migration 0005 (call_requests_0005), applied to the iCell Supabase project as version 20261219161233.
-- Saved from the project's migration history. Run in order after 0001.

alter table public.calls drop constraint if exists calls_status_check;
alter table public.calls add constraint calls_status_check check (status in ('ringing','accepted','declined','cancelled','missed','ended','failed','request'));

create or replace function public.calls_validate()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_me uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    -- Someone the callee does not know cannot ring their phone: it becomes a call request instead.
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
  new.caller_id := old.caller_id; new.callee_id := old.callee_id; new.created_at := old.created_at;
  if new.status = 'accepted' then new.started_at := now(); end if;
  if new.status in ('declined','cancelled','missed','ended','failed') then new.ended_at := now(); end if;
  return new;
end $$;
