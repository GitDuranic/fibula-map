-- =====================================================================================
-- Tibia Map - database step 37: Parchment Room Quest spots fixed (2026-12-07)
--
-- Run this once in Supabase (the house planner's project): SQL Editor -> New query -> paste everything -> Run.
-- Safe to run again.
--
-- What it does:
--   The draft (step 24) pointed at the wrong room: the forcefield 33234,31642,13 and the black marble room on
--   floor 14 belong to the Annihilator / Demon Helmet area. The real Parchment Room on the 7.2 map:
--     pick hole 33094,31626,13 -> 14, lone gravestone 33071,31619,14, teleporter (magic forcefield)
--     33070,31620,14 -> 33070,31620,15, coffin with the parchment 33063,31624,15 (wooden coffin 2474).
--   Step 778 (go) -> the teleporter, step 779 (kill) -> the room, step 780 (reward) -> the coffin.
--   Only changed while a step still has the old draft spot, so edits made in the app are kept.
-- =====================================================================================

update public.map_quest_steps set x = 33070, y = 31620, z = 14
where id = 778 and quest_id = 85 and x = 33234 and y = 31642 and z = 13;

update public.map_quest_steps set x = 33063, y = 31626, z = 15
where id = 779 and quest_id = 85 and x = 33230 and y = 31643 and z = 14;

update public.map_quest_steps set x = 33063, y = 31624, z = 15, object = 2474
where id = 780 and quest_id = 85 and x = 33230 and y = 31643 and z = 14;

select id, sort, kind, x, y, z, object from public.map_quest_steps where quest_id = 85 order by sort;
