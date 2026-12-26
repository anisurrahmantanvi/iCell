-- The push function runs as service_role and only reads these tables (and removes stale push tokens).
grant select on public.calls, public.messages, public.profiles, public.blocks, public.user_settings to service_role;
grant select, delete on public.push_tokens to service_role;
