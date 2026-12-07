-- =====================================================================================
-- Tibia Map - database step 35: LtSoulRipper becomes an editor (2026-11-30)
--
-- Run this once in Supabase (the house planner's project): SQL Editor -> New query -> paste everything -> Run.
-- Safe to run again. Needs database step 2 (map_is_editor()).
--
-- Adds a third Discord ID to map_is_editor(). The live function is read back from the database and the new ID is
-- put in front of the existing ones, so the two real IDs from step 2 (only in Supabase, not in the repo) stay as
-- they are. All editor rights (quests, steps, tile fixes, deleting shop reviews) follow from that one function.
--
-- BEFORE RUNNING: replace DISCORD_ID_OF_LTSOULRIPPER below with his Discord user ID (the long number).
-- Find it with Discord's "Copy User ID" (Settings -> Advanced -> Developer Mode, then right-click his name), or,
-- once he has logged in to the map or the planner, with:
--   select provider_id, identity_data->>'full_name', identity_data->>'name'
--   from auth.identities where provider = 'discord' order by created_at desc;
-- Use the ID, not his name: Discord names can be changed and copied by anyone.
-- =====================================================================================

do $do$
declare
  new_id text := 'DISCORD_ID_OF_LTSOULRIPPER';   -- LtSoulRipper
  def text;
begin
  if new_id !~ '^[0-9]{15,20}$' then
    raise exception 'Fill in LtSoulRipper''s Discord user ID first (a 15-20 digit number), not %', new_id;
  end if;

  def := pg_get_functiondef('public.map_is_editor()'::regprocedure);

  if position('''' || new_id || '''' in def) > 0 then
    raise notice 'Discord ID % is already an editor, nothing changed.', new_id;
    return;
  end if;
  if def !~ 'provider_id in \(' then
    raise exception 'map_is_editor() does not look like database step 2 (no "provider_id in ("): change it by hand.';
  end if;

  def := regexp_replace(def, 'provider_id in \(',
                        'provider_id in (' || E'\n        ''' || new_id || ''',      -- LtSoulRipper (step 35)');
  execute def;   -- CREATE OR REPLACE: the grants from step 2 stay
  raise notice 'Discord ID % added as an editor.', new_id;
end
$do$;

-- Check: the function should now list three IDs.
select pg_get_functiondef('public.map_is_editor()'::regprocedure);
