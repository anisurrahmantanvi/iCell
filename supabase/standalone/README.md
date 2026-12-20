# iCell database setup

Run these files in order in the Supabase SQL editor of a fresh project: `0001` to `0007`.
They are copies of the migrations already applied to the live project (read back from its migration history).
Edge functions live in `supabase/functions/` (`view-once`, `link-preview` use the project's own `SUPABASE_SERVICE_ROLE_KEY`, set by Supabase itself; no secret is stored here).
