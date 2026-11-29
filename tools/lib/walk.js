// Walk data for the router: which tiles can be walked on, how fast, and where floors connect.
// Rules from the TVP server (src/tile.cpp queryDestination, data/lib/core/position.lua moveUpstairs,
// data/global.lua, data/scripts/actions/other/teleport.lua); see the design doc, slice 3.
import fs from 'node:fs';
import path from 'node:path';

// New kinds go at the end: the index is stored in links.json.
export const LINK_KINDS = ['step', 'ladder', 'grate', 'rope', 'dig', 'teleport', 'well', 'pick'];
// Hidden mud holes (user 2026-11-28, Devil Helmet Quest): a muddy floor with this action id opens into a hole when
// you use a pick on it (TVP functions.lua onUsePick, global.lua pickGrounds + actionIds.pickHole = 4003). The old
// converted 7.1 map marks the same spots with action id 100.
export const PICK_GROUNDS = new Set([354, 355]);
export const PICK_ACTION_IDS = new Set([4003, 100]);
const LADDERS_UP = new Set([1386, 3678]); // teleport.lua: used to go up
const GRATES_DOWN = new Set([430]); // teleport.lua: used to go down

// A Lua table of numbers by name from global.lua, e.g. "ropeSpots = { 384, 418 }".
function luaTable(text, name) {
  const m = new RegExp(`(?:^|\\n)\\s*${name}\\s*=\\s*\\{([^}]*)\\}`).exec(text);
  return m ? [...m[1].matchAll(/\d+/g)].map((x) => +x[0]) : [];
}

// Per client id: { block, moveable, height, door, change: 'down'|'north'|'south'|'east'|'west'|null, use: link kind or null }.
export function walkRules({ dataDir, itemInfo, dat }) {
  const global = fs.readFileSync(path.join(dataDir, 'global.lua'), 'latin1');
  const doors = new Set(['openDoors', 'closedDoors', 'lockedDoors', 'openExtraDoors', 'closedExtraDoors', 'openHouseDoors',
    'closedHouseDoors', 'openQuestDoors', 'closedQuestDoors', 'openLevelDoors', 'closedLevelDoors'].flatMap((t) => luaTable(global, t)));
  const ropeSpots = new Set(luaTable(global, 'ropeSpots'));
  const digSpots = new Set(luaTable(global, 'holes'));
  // Jungle grass is cut away with a machete (global.lua jungleGrass: the keys are the grass that blocks).
  const machete = new Set([...global.matchAll(/jungleGrass\s*=\s*\{([^}]*)\}/g)].flatMap((m) => [...m[1].matchAll(/\[(\d+)\]/g)].map((x) => +x[1])));
  const rules = new Map();
  for (const [cid, t] of dat.items) {
    const sid = itemInfo.toServer.get(cid);
    if (!sid) continue;
    const flags = itemInfo.otb.flags.get(sid) || 0;
    const change = itemInfo.server.get(sid)?.attrs.floorchange || null;
    let use = null;
    if (LADDERS_UP.has(sid)) use = 'ladder';
    else if (GRATES_DOWN.has(sid)) use = 'grate';
    else if (ropeSpots.has(sid)) use = 'rope';
    else if (digSpots.has(sid)) use = 'dig';
    // A draw well with a ladder straight below it is a way down (the well in Fibula; user). TVP has no script for
    // it, so only wells over a ladder count (see buildWalk).
    else if (/(^| )well$/.test(itemInfo.server.get(sid)?.name || '')) use = 'well';
    const door = doors.has(sid);
    // items.otb flag 1 = blocks movement ("block solid"). Doors count as open (user: ignore doors).
    // Wheat is cut with a scythe, so it doesn't block either (user 2026-11-22, Dragon Corpse Quest); jungle grass the
    // same with a machete (user 2026-11-28). cut: the tool the route needs there (shown with the route).
    const name = itemInfo.server.get(sid)?.name || '';
    const cut = !(flags & 1) || door ? null : name === 'wheat' ? 'scythe' : machete.has(sid) ? 'machete' : null;
    const block = !!(flags & 1) && !door && !cut;
    // For climbing (tools/lib/climb.js): items.otb flag 1<<3 = has height (parcels, boxes, ...), 1<<6 = moveable.
    const height = !!(flags & 8), moveable = !!(flags & 64);
    if (block || door || change || use || height || cut || t.flags.GROUND !== undefined) rules.set(cid, { block, moveable, height, door, change, use, cut, ground: t.flags.GROUND });
  }
  return { rules, counts: { doors: doors.size, ropeSpots: ropeSpots.size, digSpots: digSpots.size, machete: machete.size } };
}

// Builds the walk grid and floor links from the map.
// tileAt(x, y, z) -> items (client ids or [id, count]) or undefined.
// Returns { speedAt(x, y, z) -> 0 (blocked) or ground speed, links: [[x, y, z, tx, ty, tz, kind index]], skipped }.
export function buildWalk({ tileAt, rules }) {
  const ids = (items) => items.map((v) => (Array.isArray(v) ? v[0] : v));
  const speedCache = new Map();
  // Ground speed of a walkable tile, or 0.
  const speedAt = (x, y, z) => {
    const k = `${x},${y},${z}`;
    if (speedCache.has(k)) return speedCache.get(k);
    const items = tileAt(x, y, z);
    let speed = 0;
    if (items) {
      let ground = 0, blocked = false;
      for (const id of ids(items)) {
        const r = rules.get(id);
        if (!r) continue;
        if (r.ground !== undefined && !ground) ground = r.ground || 100;
        // Something you can move out of the way doesn't block (a barrel in the corridor to Deeper Fibula's key:
        // you push or throw it aside).
        if (r.block && !r.moveable) blocked = true;
      }
      speed = ground && !blocked ? ground : 0;
    }
    speedCache.set(k, speed);
    return speed;
  };
  const changeOf = (x, y, z) => {
    const items = tileAt(x, y, z);
    if (!items) return null;
    for (const id of ids(items)) { const c = rules.get(id)?.change; if (c) return c; }
    return null;
  };
  // Going down (hole, stairs down, dug hole): the tile below, shifted by its own floor-change direction.
  const down = (x, y, z) => {
    const dz = z + 1;
    if (!tileAt(x, y, dz)) return null;
    const c = changeOf(x, y, dz);
    if (c === 'north') y++;
    else if (c === 'south') y--;
    else if (c === 'east') x--;
    else if (c === 'west') x++;
    if (!tileAt(x, y, dz)) return null;
    // Landing on a wall (Carlin's crypt stairs at 32404,31790,7 land on a wall with a torch): the server puts you on
    // a free tile next to it, so the first walkable neighbour, in the order up() tries them.
    if (!speedAt(x, y, dz)) {
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0], [-1, 1], [1, 1], [-1, -1], [1, -1]]) {
        if (speedAt(x + dx, y + dy, dz)) return [x + dx, y + dy, dz];
      }
    }
    return [x, y, dz];
  };
  // Going up by ladder or rope: one floor up, the tile south of it, else the first walkable neighbour
  // (north, east, west, west, south-west, south-east, north-west, north-east, as the server tries them).
  const up = (x, y, z) => {
    const dz = z - 1;
    if (speedAt(x, y + 1, dz)) return [x, y + 1, dz];
    for (const [dx, dy] of [[0, -1], [1, 0], [-1, 0], [-1, 0], [-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      if (speedAt(x + dx, y + dy, dz)) return [x + dx, y + dy, dz];
    }
    return speedAt(x, y + 1, dz) || tileAt(x, y + 1, dz) ? [x, y + 1, dz] : null;
  };
  const links = [];
  let skipped = 0;
  const addLink = (x, y, z, to, kind) => {
    if (!to) { skipped++; return; }
    links.push([x, y, z, ...to, LINK_KINDS.indexOf(kind)]);
  };
  // Every tile with a floor change or something to use.
  const visitTile = (x, y, z, items) => {
    let change = null, use = null;
    for (const id of ids(items)) {
      const r = rules.get(id);
      if (r?.change && !change) change = r.change;
      if (r?.use && !use) use = r.use;
    }
    if (change === 'down') addLink(x, y, z, down(x, y, z), 'step');
    else if (change) {
      const [dx, dy] = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }[change] || [0, 0];
      addLink(x, y, z, tileAt(x + dx, y + dy, z - 1) ? [x + dx, y + dy, z - 1] : null, 'step');
    }
    if (use === 'ladder' || use === 'rope') addLink(x, y, z, up(x, y, z), use);
    else if (use === 'grate') addLink(x, y, z, tileAt(x, y, z + 1) ? [x, y, z + 1] : null, 'grate');
    else if (use === 'dig') addLink(x, y, z, down(x, y, z), 'dig');
    else if (use === 'well') {
      const below = tileAt(x, y, z + 1);
      if (below && ids(below).some((id) => rules.get(id)?.use === 'ladder')) addLink(x, y, z, [x, y, z + 1], 'well');
    }
  };
  // The tool to cut a way through this tile (scythe, machete), or null.
  const cutAt = (x, y, z) => {
    const items = tileAt(x, y, z);
    if (!items) return null;
    for (const id of ids(items)) { const c = rules.get(id)?.cut; if (c) return c; }
    return null;
  };
  // A pick spot (found while reading the map, it needs the item's action id): use a pick on it, step into the hole.
  const addPick = (x, y, z) => addLink(x, y, z, down(x, y, z), 'pick');
  // The ground speed of a tile whatever stands on it, or 0 without ground: for tiles a pressure plate opens (slice 18).
  const groundSpeedAt = (x, y, z) => {
    for (const id of ids(tileAt(x, y, z) || [])) { const r = rules.get(id); if (r?.ground !== undefined) return r.ground || 100; }
    return 0;
  };
  return { speedAt, cutAt, links, visitTile, addPick, down, up, groundSpeedAt, skipped: () => skipped };
}
