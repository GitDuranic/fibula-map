-- =====================================================================================
-- Tibia Map - database step 34: reviews of player shops (slice 21b, Heart's shop, 2026-11-29)
--
-- Run this once in Supabase (the house planner's project): SQL Editor -> New query -> paste everything -> Run.
-- Safe to run again. Needs database step 2 (map_is_editor).
--
-- map_shop_reviews   one row per review:
--   id          the review's number
--   shop        the shop's id in the map's src/map/engine/shops.js ('hearts-shop')
--   name        who wrote it, as they typed it (1-30 characters; nobody logs in to review)
--   stars       1 to 5
--   review      the text (1-120 characters)
--   created_at  when it was posted
--
-- Everyone may read and post (user 2026-11-29: reviews without logging in), but only these four columns: id and
-- created_at are set by the database. The limits are checked here, so a post that skips the map's own checks is
-- refused too. Only editors (map_is_editor(), logged in with Discord) may delete; nobody may change a review.
-- =====================================================================================

create table if not exists public.map_shop_reviews (
  id         bigint generated always as identity primary key,
  shop       text not null check (shop ~ '^[a-z0-9-]{1,40}$'),
  name       text not null check (length(btrim(name)) between 1 and 30 and length(name) <= 30),
  stars      smallint not null check (stars between 1 and 5),
  review     text not null check (length(btrim(review)) between 1 and 120 and length(review) <= 120),
  created_at timestamptz not null default now()
);

create index if not exists map_shop_reviews_shop on public.map_shop_reviews (shop, created_at desc);

alter table public.map_shop_reviews enable row level security;

revoke all on public.map_shop_reviews from anon, authenticated;
grant select on public.map_shop_reviews to anon, authenticated;
grant insert (shop, name, stars, review) on public.map_shop_reviews to anon, authenticated;
grant delete on public.map_shop_reviews to authenticated;

drop policy if exists "map shop reviews: everyone reads" on public.map_shop_reviews;
create policy "map shop reviews: everyone reads" on public.map_shop_reviews
  for select to anon, authenticated
  using (true);

drop policy if exists "map shop reviews: everyone posts" on public.map_shop_reviews;
create policy "map shop reviews: everyone posts" on public.map_shop_reviews
  for insert to anon, authenticated
  with check (true);

drop policy if exists "map shop reviews: editors delete" on public.map_shop_reviews;
create policy "map shop reviews: editors delete" on public.map_shop_reviews
  for delete to authenticated
  using (public.map_is_editor());
