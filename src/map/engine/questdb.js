// The quest database (slice 13b): quests from Supabase (table map_quests, see supabase/migrations), read through
// Supabase's REST address with the public key, so reading needs no extra npm package.
//
// Settings come from the page that includes the map (<TibiaMap supabaseUrl=... supabaseKey=... />, as for the
// house planner on Ryndean's site), or else from Vite's VITE_SUPABASE_URL / _ANON_KEY (the local test server).
// Other bundlers don't have import.meta.env, so that's read defensively. Without settings: no database, and the
// map shows the quest list the converter wrote (quests.json).
import { charKey } from './chars.js';

let env = {};
try { env = import.meta.env ?? {}; } catch { /* not built with Vite */ }

export function questDbConfig({ url, key } = {}) {
  const u = url || env.VITE_SUPABASE_URL, k = key || env.VITE_SUPABASE_ANON_KEY;
  return u && k ? { url: u.replace(/\/$/, ''), key: k } : null;
}

// [{ id, name, sort, level, area, rewards, notes, status, fibula_mark, wiki_version, wiki_reward, updated_at }]
export async function fetchQuests(cfg) {
  const res = await fetch(`${cfg.url}/rest/v1/map_quests?select=*&order=sort,name`, {
    headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` },
  });
  if (!res.ok) throw new Error(`quests: ${res.status}`);
  return res.json();
}

// Quests you've done (user 2026-11-24, replaces "I'm on this quest"), kept in this browser: a list of quest keys
// (questDoneKey: the database id, else the name). Per character profile (engine/chars.js, user 2026-11-28).
const DONE_KEY = 'tm-quests-done';
export const questDoneKey = (q) => (q.db ? `id:${q.db.id}` : q.n);
export function questsDone() {
  try { localStorage.removeItem('tm-on-quest'); return new Set(JSON.parse(localStorage.getItem(charKey(DONE_KEY)) || '[]')); } catch { return new Set(); }
}
export function saveQuestsDone(set) {
  try { localStorage.setItem(charKey(DONE_KEY), JSON.stringify([...set])); } catch { /* private mode */ }
}

// Every quest's Reward steps (user 2026-12-05: the reward chests in gold rings with the quest's name, as before the
// quest guides), each with its part's map_only (as forMap: a step of a part for another map version isn't shown).
//   [{ id, quest_id, segment_id, x, y, z, object, map_only, seg_map_only }]
export async function fetchRewardSteps(cfg) {
  const get = async (table, query) => {
    const res = await fetch(`${cfg.url}/rest/v1/${table}?${query}`, { headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` } });
    if (res.status === 404) return []; // database step 3 not run yet
    if (!res.ok) throw new Error(`${table}: ${res.status}`);
    return res.json();
  };
  const [steps, segs] = await Promise.all([
    get('map_quest_steps', 'select=*&kind=eq.reward&x=not.is.null&order=sort,id'),
    get('map_quest_segments', 'select=id,map_only'),
  ]);
  const segMap = new Map(segs.map((s) => [s.id, s.map_only ?? null]));
  return steps.map((t) => ({ ...t, seg_map_only: segMap.get(t.segment_id) ?? null }));
}
