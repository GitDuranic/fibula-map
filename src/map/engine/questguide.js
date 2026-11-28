// Quest guides (slice 13d): a quest's segments and steps (tables map_quest_segments / map_quest_steps, database
// step 3), the editors' changes to them, and each player's place in a guide (kept in the browser).
//
// guide: { questId, segments: [{ id, sort, name, steps: [step] }], steps: [step] (all, in order) }
// step:  { id, segment_id, sort, kind, text, x, y, z, npc, monster, items: [[id, count]], any_group, checked, source }
import { dbClient } from './questauth.js';
import { charKey } from './chars.js';

export const KINDS = { talk: 'Talk', go: 'Go', get: 'Get', kill: 'Kill', key: 'Key', reward: 'Reward', note: 'Note' };
// The key icon for a door whose key isn't known (as the bring list).
export const KEY_ICON = 2970;

// A Key step's door (13l, database step 16): the locked door on its spot, also one editors marked "Not locked".
// The door keeps its key on the map; only the quest's route counts it open from this step on.
export function keyDoor(world, step) {
  return step.kind === 'key' && step.x != null ? world.allDoorAt?.get(`${step.x},${step.y},${step.z}`) || null : null;
}
// What unlocking works on (as the map's doorUnit): a key opens every door with its number, else the door itself.
export const doorUnit = (d) => (d.key ? `k${d.key}` : `p${d.p.join(',')}`);
// A Reward step's object on the map when it has none of its own (database step 6: map_quest_steps.object).
export const CHEST_ICON = 2472;
const GAP = 10; // sort numbers leave gaps

// Reads a quest's guide (REST with the public key, like the quest list: no npm package for players).
export async function fetchGuide(cfg, questId) {
  const get = async (table) => {
    const res = await fetch(`${cfg.url}/rest/v1/${table}?select=*&quest_id=eq.${questId}&order=sort,id`, {
      headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` },
    });
    if (res.status === 404) return null; // database step 3 not run yet
    if (!res.ok) throw new Error(`${table}: ${res.status}`);
    return res.json();
  };
  const [segs, steps] = await Promise.all([get('map_quest_segments'), get('map_quest_steps')]);
  return makeGuide(questId, segs || [], steps || [], !segs || !steps);
}

function makeGuide(questId, segs, steps, missing = false) {
  const segments = segs.map((s) => ({ ...s, steps: steps.filter((t) => t.segment_id === s.id) }));
  return { questId, segments, steps: segments.flatMap((s) => s.steps), missing };
}

// A step's place on the map: its own spot, or for a Talk step without one, the NPC's.
export function stepPos(world, step) {
  if (step.x != null) return [step.x, step.y, step.z];
  if (step.kind === 'talk' && step.npc) {
    const n = world.npcs?.find((m) => m.n.toLowerCase() === step.npc.toLowerCase());
    if (n) return n.p;
  }
  return null;
}

// What a step says when it has no text of its own.
export function stepTitle(world, step) {
  if (step.text) return step.text;
  switch (step.kind) {
    case 'talk': return step.npc ? `Talk to ${step.npc}` : 'Talk';
    case 'kill': return step.monster ? `Kill ${step.monster}` : 'Kill';
    case 'get': return step.items.length ? `Get ${step.items.map(([id, n]) => `${n > 1 ? `${n} ` : ''}${world.itemName(id)}`).join(', ')}` : 'Get';
    case 'go': return 'Go here';
    case 'key': { const d = keyDoor(world, step); return d?.key ? `Use key ${d.key} on the door` : d ? 'Use the key on the door (number not known)' : 'Use a key on a door'; }
    case 'reward': return 'Reward';
    default: return 'Note';
  }
}

// ---------- the editors' changes (each one throws on failure; reload the guide afterwards) ----------
async function run(q) {
  const { data, error } = await q;
  if (error) throw new Error(/map_quest_steps_kind_check/.test(error.message) ? 'Run database step 16 (0016_map_quest_key_steps.sql) first for Key steps.' : error.message);
  return data;
}

export async function addSegment(cfg, guide, name = null) {
  const sort = (guide.segments.at(-1)?.sort ?? 0) + GAP;
  return run((await dbClient(cfg)).from('map_quest_segments').insert({ quest_id: guide.questId, sort, name }).select().single());
}

// Adds a step at the end of segment segId (default: the last segment; a quest without one gets its first).
export async function addStep(cfg, guide, fields, segId) {
  let seg = guide.segments.find((s) => s.id === segId) || guide.segments.at(-1);
  if (!seg) seg = { ...(await addSegment(cfg, guide)), steps: [] };
  const sort = (seg.steps.at(-1)?.sort ?? 0) + GAP;
  return run((await dbClient(cfg)).from('map_quest_steps').insert({ quest_id: guide.questId, segment_id: seg.id, sort, ...fields }).select().single());
}

// Adds a step right below step afterId, in the same segment (the step form's "Add next step"). It takes the sort
// number halfway to the next step; without room there the segment is renumbered first.
export async function addStepAfter(cfg, guide, afterId, fields) {
  const seg = guide.segments.find((s) => s.steps.some((t) => t.id === afterId));
  if (!seg) return addStep(cfg, guide, fields);
  const c = await dbClient(cfg);
  let list = seg.steps.map((t) => ({ id: t.id, sort: t.sort }));
  let i = list.findIndex((t) => t.id === afterId);
  if (list[i + 1] && list[i + 1].sort - list[i].sort < 2) {
    const changes = list.map((t, j) => ({ t, sort: (j + 1) * GAP })).filter(({ t, sort }) => t.sort !== sort);
    await Promise.all(changes.map(({ t, sort }) => run(c.from('map_quest_steps').update({ sort }).eq('id', t.id))));
    list = list.map((t, j) => ({ ...t, sort: (j + 1) * GAP }));
  }
  const next = list[i + 1];
  const sort = next ? Math.floor((list[i].sort + next.sort) / 2) : list[i].sort + GAP;
  return run(c.from('map_quest_steps').insert({ quest_id: guide.questId, segment_id: seg.id, sort, ...fields }).select().single());
}

export async function updateStep(cfg, id, changes) {
  return run((await dbClient(cfg)).from('map_quest_steps').update(changes).eq('id', id).select().single());
}
export async function deleteStep(cfg, id) {
  return run((await dbClient(cfg)).from('map_quest_steps').delete().eq('id', id));
}
export async function renameSegment(cfg, id, name) {
  return run((await dbClient(cfg)).from('map_quest_segments').update({ name: name || null }).eq('id', id).select().single());
}
// Only empty segments can be deleted (the panel offers it only then).
export async function deleteSegment(cfg, id) {
  return run((await dbClient(cfg)).from('map_quest_segments').delete().eq('id', id));
}

// Moves step id into segment segId before step beforeId (null: at the end), renumbering that segment.
export async function moveStep(cfg, guide, id, segId, beforeId) {
  const seg = guide.segments.find((s) => s.id === segId);
  const step = guide.steps.find((t) => t.id === id);
  if (!seg || !step || id === beforeId) return;
  const list = seg.steps.filter((t) => t.id !== id);
  const at = beforeId == null ? list.length : list.findIndex((t) => t.id === beforeId);
  list.splice(at < 0 ? list.length : at, 0, step);
  const c = await dbClient(cfg);
  const changes = list.map((t, i) => ({ t, sort: (i + 1) * GAP })).filter(({ t, sort }) => t.sort !== sort || t.id === id);
  await Promise.all(changes.map(({ t, sort }) => run(c.from('map_quest_steps').update(t.id === id ? { sort, segment_id: segId } : { sort }).eq('id', t.id))));
}

// ---------- where each player is (kept in this browser) ----------
// { [quest id]: id of the step you're on (null/missing: the first; 'done': all done) }, per character profile.
const PROGRESS_KEY = 'tm-quest-progress';
function readProgress() {
  try { return JSON.parse(localStorage.getItem(charKey(PROGRESS_KEY))) || {}; } catch { return {}; }
}
export function progressOf(questId) {
  return readProgress()[questId] ?? null;
}
export function setProgress(questId, stepId) {
  const all = readProgress();
  if (stepId == null) delete all[questId]; else all[questId] = stepId;
  try { localStorage.setItem(charKey(PROGRESS_KEY), JSON.stringify(all)); } catch { /* private mode */ }
}
// The index (in guide.steps) of the step you're on: steps before it are done; steps.length = all done.
export function currentIndex(guide, at) {
  if (at === 'done') return guide.steps.length;
  const i = guide.steps.findIndex((t) => t.id === at);
  if (i >= 0 || !guide.raw) return i < 0 ? 0 : i;
  // A version view (forMap) and the step you're on is the other map's (15d): the first step of this map after it.
  const j = guide.raw.steps.findIndex((t) => t.id === at);
  if (j < 0) return 0;
  const next = guide.raw.steps.slice(j).find((t) => guide.steps.includes(t));
  return next ? guide.steps.indexOf(next) : guide.steps.length;
}

// ---------- map versions (slice 15d) ----------
// A guide as it is on this map: parts and steps marked for another map version (map_only) left out. Players see
// this; the markers, the route, the step numbers and your progress use it. Editors also get allSegments (every part,
// each with allSteps and onMap) to show the other version's steps greyed out. The same guide gives the same view
// (kept per guide and version), so the map's effects don't run again for nothing. raw: the whole guide.
const views = new WeakMap();
export function forMap(world, guide) {
  if (!guide || !world?.onMap) return guide;
  const kept = views.get(guide);
  if (kept && kept.version === world.version) return kept.view;
  const on = (r) => world.onMap(r);
  let view = guide;
  if (!guide.segments.every(on) || !guide.steps.every(on)) {
    const allSegments = guide.segments.map((s) => ({ ...s, onMap: on(s), allSteps: s.steps, steps: on(s) ? s.steps.filter(on) : [] }));
    const segments = allSegments.filter((s) => s.onMap);
    view = { ...guide, segments, steps: segments.flatMap((s) => s.steps), allSegments, raw: guide };
  }
  views.set(guide, { version: world.version, view });
  return view;
}
// A part's map version (null: every version).
export async function setSegmentMap(cfg, id, mapOnly) {
  return run((await dbClient(cfg)).from('map_quest_segments').update({ map_only: mapOnly || null }).eq('id', id).select().single());
}
// "Different on this map" (15d): step id becomes `other` only, and a copy of it for `here` goes right below it.
// Returns the copy (its form opens, so only the copy needs changing).
export async function splitStep(cfg, guide, id, here, other) {
  const t = guide.steps.find((s) => s.id === id);
  if (!t) return null;
  const { id: _id, segment_id: _seg, sort: _sort, quest_id: _q, updated_at: _ua, updated_by: _ub, created_at: _ca, ...fields } = t;
  await updateStep(cfg, id, { map_only: other });
  return addStepAfter(cfg, guide, id, { ...fields, map_only: here, checked: false });
}

// ---------- the bring list (slice 13h) ----------
export async function saveBring(cfg, segId, bring) {
  return run((await dbClient(cfg)).from('map_quest_segments').update({ bring }).eq('id', segId).select().single());
}

const ROPE = 3003, SHOVEL = 3457, GOLD = 3031;
// Item names (lower case) -> id, the first id per name (kept on the world).
function itemByName(world, name) {
  if (!world.bringNames) {
    world.bringNames = new Map();
    for (const [id, d] of Object.entries(world.defs || {})) if (d?.n && !world.bringNames.has(d.n.toLowerCase())) world.bringNames.set(d.n.toLowerCase(), +id);
  }
  const n = name.toLowerCase().trim().replace(/^(a|an|the) /, '');
  for (const c of [n, n.replace(/s$/, ''), n.replace(/es$/, ''), n.replace(/ies$/, 'y')]) if (world.bringNames.has(c)) return world.bringNames.get(c);
  return null;
}

// A segment's bring list: [{ key, id, count, label?, why, auto }]. Worked out (auto): items the NPCs take or check in
// the segment's dialogs ("takes 7 red apples", "if you have 1 X"; items a Get or Reward step gave earlier in the
// segment left out), and from its route (paths: the legs found, only for the guide on the map): keys for the
// locked doors it goes through, rope and shovel, gold coins for passages. Then the editors' changes (segment.bring:
// add [[id, count]], hide [key]); hidden entries come back with hidden: true when showHidden.
export function bringList(world, guide, segId, paths = [], showHidden = false) {
  const seg = guide.segments.find((s) => s.id === segId);
  if (!seg) return [];
  const out = new Map();
  const put = (key, e) => { const o = out.get(key); if (o) o.count = Math.max(o.count, e.count); else out.set(key, { key, auto: true, ...e }); };
  // Dialog items: per item, what's taken added up, at least the most any line checks for.
  const got = new Set(), taken = new Map(), checked = new Map();
  for (const t of seg.steps) {
    if (t.kind === 'get' || t.kind === 'reward') for (const [id] of t.items || []) got.add(id);
    const kd = keyDoor(world, t); // a Key step's key (the same entry as a locked door on the route)
    if (kd) put(kd.key ? `k${kd.key}` : `d${kd.p.join(',')}`, { id: kd.keyId || KEY_ICON, count: 1, label: kd.key ? `key ${kd.key}` : 'key (number not known)', why: 'a door to unlock' });
    if (t.kind !== 'talk') continue;
    for (const l of t.dialog || []) {
      for (const fx of l.fx || []) {
        const m = /^takes (?:(\d+) )?(.+)$/.exec(fx), id = m && itemByName(world, m[2]);
        if (id && !got.has(id)) taken.set(id, (taken.get(id) || 0) + (+m[1] || 1));
      }
      for (const c of l.cond || []) {
        const m = /^if you have (\d+) (.+)$/.exec(c), id = m && itemByName(world, m[2]);
        if (id && !got.has(id)) checked.set(id, Math.max(checked.get(id) || 0, +m[1]));
      }
    }
  }
  for (const id of new Set([...taken.keys(), ...checked.keys()])) put(`i${id}`, { id, count: Math.max(taken.get(id) || 0, checked.get(id) || 0), why: 'an NPC asks for it' });
  // From the route.
  let gold = 0;
  for (const p of paths) {
    for (const e of p) {
      if (e[3] === 'rope') put(`i${ROPE}`, { id: ROPE, count: 1, why: 'a rope spot on the way' });
      if (e[3] === 'dig') put(`i${SHOVEL}`, { id: SHOVEL, count: 1, why: 'a hole to dig on the way' });
      if (e[3] === 'pick') { const id = itemByName(world, 'pick'); if (id) put(`i${id}`, { id, count: 1, why: 'a hidden mud hole to open on the way' }); }
      // Wheat and jungle grass in the way (cut by the converter, router path entry 7).
      const cutId = e[7] && itemByName(world, e[7]);
      if (cutId) put(`i${cutId}`, { id: cutId, count: 1, why: e[7] === 'scythe' ? 'wheat to cut on the way' : 'jungle grass to cut on the way' });
      if (e[3] === 'npc' && e[6]) gold += e[6][2] || 0;
      const d = world.doorAt?.get(`${e[0]},${e[1]},${e[2]}`);
      if (d) put(d.key ? `k${d.key}` : `d${d.p.join(',')}`, { id: d.keyId || 2970, count: 1, label: d.key ? `key ${d.key}` : 'key (number not known)', why: 'a locked door on the way' });
    }
  }
  if (gold) put('gold', { id: GOLD, count: gold, why: 'boat or carpet fares' });
  // The editors' changes.
  const hide = new Set(seg.bring?.hide || []);
  const list = [...out.values()].map((e) => (hide.has(e.key) ? { ...e, hidden: true } : e)).filter((e) => showHidden || !e.hidden);
  (seg.bring?.add || []).forEach(([id, count], j) => list.push({ key: `a${j}`, id, count, why: 'added by an editor', auto: false, j }));
  return list;
}
