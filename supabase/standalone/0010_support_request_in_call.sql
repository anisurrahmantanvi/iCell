-- 0010: a helper may also ask for a screen-sharing session during a call the owner answered and that is still running.
-- Run after 0009. Replaces support_request only.
create or replace function public.support_request(p_owner uuid, p_view boolean, p_control boolean, p_type boolean, p_clipboard boolean, p_files boolean, p_minutes int)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); sid uuid; n int;
begin
  if me is null then raise exception 'sign in first'; end if;
  if p_owner is null or p_owner = me then raise exception 'not allowed'; end if;
  if public.is_blocked_between(me, p_owner) then raise exception 'not allowed'; end if;
  -- The owner must know the helper: saved as a contact, or in a call the owner answered that is still running.
  if not exists (select 1 from public.contacts c where c.owner_id = p_owner and c.contact_id = me)
     and not exists (select 1 from public.calls k where k.status = 'accepted' and k.ended_at is null
                     and k.started_at > now() - interval '3 hours'
                     and ((k.caller_id = me and k.callee_id = p_owner) or (k.caller_id = p_owner and k.callee_id = me))) then
    raise exception 'this person has not added you as a contact';
  end if;
  update public.support_sessions set status = 'expired', ended_at = now(), end_reason = 'timeout'
    where status in ('requested','approved','active') and (created_at < now() - interval '2 hours' or expires_at < now());
  if exists (select 1 from public.support_sessions where status in ('requested','approved','active') and ((helper_id = me and owner_id = p_owner) or (helper_id = p_owner and owner_id = me))) then
    raise exception 'a session is already open';
  end if;
  select count(*) into n from public.support_sessions where helper_id = me and created_at > now() - interval '1 hour';
  if n >= 5 then raise exception 'too many requests, slow down'; end if;
  insert into public.support_sessions (helper_id, owner_id, ask_view, ask_control, ask_type, ask_clipboard, ask_files, minutes)
    values (me, p_owner, coalesce(p_view, true), coalesce(p_control, false), coalesce(p_type, false), coalesce(p_clipboard, false), coalesce(p_files, false), least(60, greatest(5, coalesce(p_minutes, 15))))
    returning id into sid;
  insert into public.support_events (session_id, actor_id, kind) values (sid, me, 'requested');
  return sid;
end $$;
