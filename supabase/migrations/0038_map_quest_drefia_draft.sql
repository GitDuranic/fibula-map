-- =====================================================================================
-- Tibia Map - database step 38: AI drafts of quest guides from the TibiaWiki walkthroughs (slice 13j)
--
-- Run this once in Supabase (the house planner's project): SQL Editor -> New query -> paste everything -> Run.
-- Needs steps 3, 6, 7 and 9. Written by tools/drafts-to-sql.js from tools/data/quest-drafts. Every step is a draft
-- (not checked) with its wiki sentence as its source; what the checker couldn't tie to a real NPC, word, monster,
-- item or spot is a Note "Needs placing: ...". The quest's Reward steps from the old spots are moved into the draft.
-- Earlier drafts of these quests are replaced; a quest with anything made, changed or ticked in the app is skipped.
--
-- 8 steps for 1 quests (0 need placing):
--   Drefia Quest: 1 part, 8 steps + 0 Reward steps
-- =====================================================================================

-- Drefia Quest
do $$
declare seg bigint; new_segs bigint[] := '{}'; sort_now integer;
begin
  if exists (select 1 from public.map_quest_steps where quest_id = 26 and (source is null or updated_by is not null or checked)) then return; end if;
  delete from public.map_quest_steps where quest_id = 26 and source <> 'old quest spot';
  insert into public.map_quest_segments (quest_id, sort, name) values (26, 10, null) returning id into seg;
  new_segs := new_segs || seg;
  insert into public.map_quest_steps (quest_id, segment_id, sort, kind, text, x, y, z, npc, monster, items, object, dialog, checked, source) values (26, seg, 10, 'note', 'Level 60 (70 recommended). Bring a rope; antidote runes and the invisible spell help against the undead.', null, null, null, null, null, '[]'::jsonb, null, '[]'::jsonb, false, 'Required equipment: Rope. Prefered Antidote and Invisible spell. | lvl = 60 | lvlrec = 70');
  insert into public.map_quest_steps (quest_id, segment_id, sort, kind, text, x, y, z, npc, monster, items, object, dialog, checked, source) values (26, seg, 20, 'go', 'Enter the main dungeon of Drefia, west of Darashia. Going invisible helps: lots of undead here.', 32996, 32412, 7, null, null, '[]'::jsonb, null, '[]'::jsonb, false, 'Head to Drefia west of Darashia and enter the main dungeon here. It is advised to use the Invisibility spell here due to the overwhelming undead force.');
  insert into public.map_quest_steps (quest_id, segment_id, sort, kind, text, x, y, z, npc, monster, items, object, dialog, checked, source) values (26, seg, 30, 'go', 'Go down two more floors, to the third floor of the main dungeon.', 33003, 32415, 9, null, null, '[]'::jsonb, null, '[]'::jsonb, false, 'Follow the map above, or just descend to the third floor of the main dungeon.');
  insert into public.map_quest_steps (quest_id, segment_id, sort, kind, text, x, y, z, npc, monster, items, object, dialog, checked, source) values (26, seg, 40, 'go', 'Head north about 18 steps; the hole is on your left. Go down.', 32997, 32397, 10, null, null, '[]'::jsonb, null, '[]'::jsonb, false, 'On the third floor, head straight north approximately 18 steps. To your left will be a hole. Open it with a Shovel and go down.');
  insert into public.map_quest_steps (quest_id, segment_id, sort, kind, text, x, y, z, npc, monster, items, object, dialog, checked, source) values (26, seg, 50, 'go', 'Head east through the level 60 gate of expertise.', 33032, 32398, 11, null, null, '[]'::jsonb, null, '[]'::jsonb, false, 'Follow the map above, or head east and through the level 60 Gate of Expertise.');
  insert into public.map_quest_steps (quest_id, segment_id, sort, kind, text, x, y, z, npc, monster, items, object, dialog, checked, source) values (26, seg, 60, 'go', 'Use your rope right behind the gate to climb up into the star room.', 33035, 32399, 11, null, null, '[]'::jsonb, null, '[]'::jsonb, false, 'Prepare yourself as there will be an army of undead up here');
  insert into public.map_quest_steps (quest_id, segment_id, sort, kind, text, x, y, z, npc, monster, items, object, dialog, checked, source) values (26, seg, 70, 'kill', 'Clear the room: necromancers, priestesses and their summons, demon skeletons, vampires, ghosts, mummies. With luck it''s already clear; at lower levels let a mage or paladin go invisible and throw great fireballs first.', 33044, 32400, 10, null, 'Necromancer', '[]'::jsonb, null, '[]'::jsonb, false, 'Prepare yourself as there will be an army of undead up here (Demon Skeletons, Ghosts, Zombies, Vampires, several Necromancers, several Priestesses and their summons (Ghoul, Ghosts and Mummies)). Note: with luck, the room will already be clear. ... A good strategy at lower levels would be to get either a mage or paladin to go invisible and Great Fireball the entire spawn a few times');
  insert into public.map_quest_steps (quest_id, segment_id, sort, kind, text, x, y, z, npc, monster, items, object, dialog, checked, source) values (26, seg, 80, 'reward', 'The stone coffin in the east of the room: Medusa Shield, Blue Robe and Skull Staff.', 33049, 32399, 10, null, null, '[[3436,1],[3567,1],[3324,1]]'::jsonb, 1983, '[]'::jsonb, false, 'The Medusa Shield, Blue Robe and Skull Staff are located in a coffin in the easterly section of the room.');
  update public.map_quest_steps st set segment_id = seg, sort = 80 + r.n * 10 from (select id, row_number() over (order by sort, id) n from public.map_quest_steps where quest_id = 26 and source = 'old quest spot') r where st.id = r.id;
  select coalesce(max(sort), 80) into sort_now from public.map_quest_steps where segment_id = seg;
  delete from public.map_quest_segments s where s.quest_id = 26 and not (s.id = any(new_segs))
    and not exists (select 1 from public.map_quest_steps t where t.segment_id = s.id);
end $$;
