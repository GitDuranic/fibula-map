-- =====================================================================================
-- Tibia Map - database step 36: items that aren't loot (slice 24b)
--
-- Run this once in Supabase (the house planner's project): SQL Editor -> New query -> paste everything -> Run.
-- Safe to run again. Needs database step 2 (map_is_editor()).
--
-- The Town window lists the loot that sells best in each town: items a monster drops that an NPC buys. Some of
-- those aren't really loot (a club for 1 gp, ...). The editors mark them "Not loot" on the map and they're left out
-- of every town's list, for everyone.
--
-- map_not_loot   one row per item that isn't loot:
--   item_id   the item's id (the same on every map version: one client for all)
-- Everyone may read the list; only the editors may add and remove items.
-- =====================================================================================

create table if not exists public.map_not_loot (
  item_id    integer primary key check (item_id > 0),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

alter table public.map_not_loot enable row level security;

grant select on public.map_not_loot to anon, authenticated;
grant insert, delete on public.map_not_loot to authenticated;

drop policy if exists "map not loot: everyone reads" on public.map_not_loot;
create policy "map not loot: everyone reads" on public.map_not_loot
  for select to anon, authenticated
  using (true);

drop policy if exists "map not loot: editors add" on public.map_not_loot;
create policy "map not loot: editors add" on public.map_not_loot
  for insert to authenticated
  with check (public.map_is_editor());

drop policy if exists "map not loot: editors remove" on public.map_not_loot;
create policy "map not loot: editors remove" on public.map_not_loot
  for delete to authenticated
  using (public.map_is_editor());
