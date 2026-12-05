// Items that aren't loot (slice 24b, database step 36): the editors mark them "Not loot" and the Town window leaves
// them out of every town's "Best place to sell". Everyone reads the list over plain REST (as the tile fixes,
// tilefixes.js); the editors add and remove items with the logged-in client (questauth.js). Without the table
// (step 36 not run) or without database settings the list is empty and every loot item shows.

import { dbClient } from './questauth.js';

// The item ids marked "Not loot": a Set of numbers.
export async function fetchNotLoot(cfg) {
  const res = await fetch(`${cfg.url}/rest/v1/map_not_loot?select=item_id`, {
    headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` },
  });
  if (!res.ok) throw new Error(`not loot: ${res.status}`);
  return new Set((await res.json()).map((r) => r.item_id));
}

// Marks an item "Not loot" (on) or takes the mark away. Fails if you're not an editor.
export async function setNotLoot(cfg, id, on) {
  const c = await dbClient(cfg);
  const { data, error } = on
    ? await c.from('map_not_loot').insert({ item_id: id }).select()
    : await c.from('map_not_loot').delete().eq('item_id', id).select();
  if (error?.code === '23505') return; // already marked
  if (error) {
    if (/does not exist|schema cache/.test(error.message)) throw new Error('Database step 36 has not been run yet.');
    if (/row-level security/.test(error.message)) throw new Error('Not saved: this account may not edit the map.');
    throw new Error(error.message);
  }
  if (!on && !data?.length) throw new Error('Not removed: this account may not edit the map.');
}
