// Loads the converted map data and draws it in chunks, cached as canvases.
import { drawTile, TILE } from './render.js';
import { questKey } from './questdata.js';
import { fetchQuests, fetchRewardSteps } from './questdb.js';
import { colourOutfit } from './outfit.js';

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  // The data can be on another domain (on a site, a storage bucket with CORS): asked for with CORS, so canvases that
  // draw it can still be read back (getImageData on the player outfits) instead of being tainted.
  img.crossOrigin = 'anonymous';
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('Could not load ' + src));
  img.src = src;
});

// An image decoded off the main thread (an ImageBitmap; a plain image where that isn't supported).
const OVERVIEW_KEEP = 48;
const loadBitmap = async (src) => {
  if (typeof createImageBitmap !== 'function') return loadImage(src);
  const res = await fetch(src);
  if (!res.ok) throw new Error(`Could not load ${src} (${res.status})`);
  return createImageBitmap(await res.blob());
};

const loadJson = async (src) => {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`Could not load ${src} (${res.status})`);
  return res.json();
};

// Big sprites (up to 2x2 tiles) and elevation reach up-left out of their tile, so a chunk also draws
// this many tiles of its right and bottom neighbours.
const OVERHANG = 2;
// How often a map file that failed to load is asked for again before it counts as missing (World.retryLoad).
const LOAD_TRIES = 6;
// Chunk canvases kept in memory, in pixels (~4 bytes each). Exported for the cinematic mode, which draws a film's
// chunks before it plays, as many as fit.
export const CACHE_PIXELS = 48 * 1024 * 1024;

// The floors drawn for a view, bottom first. "above": the surface floors seen from above, like the
// client outdoors (floors 7 up to 0); "floor": only this floor.
export function floorsFor(z, mode) {
  if (mode === 'above' && z <= 7) return [7, 6, 5, 4, 3, 2, 1, 0];
  return [z];
}

// The version a quest came in, as a number: the first one in its "came in" text (the database's wiki_version, else
// the converter's v), cut to one decimal, because sub-versions belong to their version (user 2026-11-23: Mad Mage
// Room, 7.24, was hidden on the 7.2 map): "7.24" -> 7.2, "6.61-6.97" -> 6.6. NaN when it has none.
export function questVersion(q) {
  return versionNumber(q.db?.wiki_version || q.v);
}
// A version text as a number cut to one decimal ("7.24" -> 7.2; the first one of a range); NaN when there's none.
export function versionNumber(text) {
  const m = /\d+(?:\.\d+)?/.exec(text || '');
  return m ? Math.floor(Number(m[0]) * 10 + 1e-9) / 10 : NaN;
}

export class World {
  // options.questDb: the quest database's { url, key } (questdb.js), or null.
  // options.version: the map's version as a number (7.1, 7.2; slice 15b): quests that came in later are left out of
  // this.quests (list, search, guides); null shows them all. Quests without a version always show.
  constructor(base, onChange, options = {}) {
    this.base = base;
    this.questDbCfg = options.questDb || null;
    this.version = options.version ?? null;
    this.onChange = onChange; // called when new data arrives (redraw)
    this.chunks = new Map(); // "z:cx:cy" -> tiles[] (index = row-major) | 'loading' | 'missing'
    this.canvases = new Map(); // key -> { canvas, pixels }
    this.cachedPixels = 0;
    this.overviews = new Map(); // "set:level:bx:by" -> Image | 'loading' | 'missing'
    this.minis = new Map(); // "z:mx:my" -> Image | 'loading' | 'missing'
    this.loadTries = new Map(); // "chunk|ov|mini|<key>" -> failed loads so far (see retryLoad)
  }

  async load() {
    const [items, map, npcs, npcSheet, fonts, fontImg] = await Promise.all([
      loadJson(`${this.base}/items.json`), loadJson(`${this.base}/map.json`),
      loadJson(`${this.base}/npcs.json`), loadImage(`${this.base}/npcs.png`),
      loadJson(`${this.base}/fonts.json`), loadImage(`${this.base}/font-outlined.png`),
    ]);
    // The client's outlined font, tintable: only the white glyph pixels take the colour, the outline stays black.
    const tints = new Map();
    this.font = {
      ...fonts.outlined,
      tint: (color) => {
        if (tints.has(color)) return tints.get(color);
        const c = document.createElement('canvas');
        c.width = fontImg.width; c.height = fontImg.height;
        const cx = c.getContext('2d');
        cx.drawImage(fontImg, 0, 0);
        cx.globalCompositeOperation = 'multiply';
        cx.fillStyle = color;
        cx.fillRect(0, 0, c.width, c.height);
        cx.globalCompositeOperation = 'destination-in';
        cx.drawImage(fontImg, 0, 0);
        tints.set(color, c);
        return c;
      },
    };
    this.defs = items.items;
    this.fluids = items.fluids || [];
    this.sheetCells = items.sheetCells;
    this.sheets = await Promise.all(Array.from({ length: items.sheets }, (_, i) => loadImage(`${this.base}/sprites-${i}.png`)));
    // NPCs: { n name, p [x,y,z], img [x,y,w,h] in npcSheet, d displacement, sells, buys, travel } (see the converter).
    this.npcs = npcs;
    this.npcSheet = npcSheet;
    this.npcAt = new Map(npcs.map((n) => [n.p.join(','), n]));
    // Places: { n name, k 'town' | 'place' | 'depot', p [x,y,z] } (towns at their temple).
    this.places = await loadJson(`${this.base}/places.json`);
    // Locations the user named (kind 'custom'): in development the live list from the dev server, which can also
    // add and remove them (customEditable); otherwise the ones the converter put into places.json.
    this.customEditable = false;
    try {
      const res = await fetch('/__custom-places');
      if (res.ok && (res.headers.get('content-type') || '').includes('json')) {
        const list = await res.json();
        if (Array.isArray(list)) { this.customEditable = true; this.setCustomPlaces(list, false); }
      }
    } catch { /* no dev server: the built list only */ }
    // Locked doors: { p [x,y,z], id (door), open (the open door), key (number, 0 = unknown), keyId (key item) }.
    // Older data without doors.json: no locked doors.
    const doors = await loadJson(`${this.base}/doors.json`).catch(() => []);
    // allDoors: every one the converter found; doors / doorAt: without the ones editors marked "Not locked" (14a).
    this.allDoors = doors.map(([x, y, z, id, open, key, keyId]) => ({ p: [x, y, z], id, open, key, keyId }));
    this.allDoorAt = new Map(this.allDoors.map((d) => [d.p.join(','), d]));
    // Gates of expertise: { p [x,y,z], level (0 = not in the map data) }, shown in the door window on a click.
    // Older data without leveldoors.json: none.
    const levelDoors = await loadJson(`${this.base}/leveldoors.json`).catch(() => []);
    this.levelDoorAt = new Map(levelDoors.map(([x, y, z, level]) => [`${x},${y},${z}`, { p: [x, y, z], level }]));
    this.setTileFixes(new Set());
    this.isDoorOpen = () => false; // set by the map (unlocked doors, or all opened)
    // The map file's name (editors' tile fixes are kept per map, 14a); data from before it was written is the 7.1 map.
    this.mapName = map.map || 'Tibia71';
    await this.loadMonsters();
    await this.loadQuests();
    this.buildSearch();
    this.map = map;
    this.CHUNK = map.chunk;
    this.bounds = map.bounds;
    this.exists = new Set();
    for (const [z, list] of Object.entries(map.chunks)) for (const [cx, cy] of list) this.exists.add(`${z}:${cx}:${cy}`);
    this.miniExists = new Set(); // minimap images (older map data has none: the minimap then stays black)
    for (const [z, list] of Object.entries(map.minimap?.floors || {})) for (const [mx, my] of list) this.miniExists.add(`${z}:${mx}:${my}`);
    this.ovExists = new Set();
    for (const [set, levels] of Object.entries(map.overview.sets)) {
      for (const [level, list] of Object.entries(levels)) for (const [bx, by] of list) this.ovExists.add(`${set}:${level}:${bx}:${by}`);
    }
    this.floors = Object.keys(map.chunks).map(Number).sort((a, b) => a - b);
  }

  // ---------- locations the user named ----------

  // Replaces the named locations ([{ n, p }]) and, unless told not to, rebuilds the search.
  setCustomPlaces(list, rebuild = true) {
    this.places = this.places.filter((p) => p.k !== 'custom').concat(list.map((c) => ({ n: c.n, k: 'custom', p: c.p })));
    if (rebuild) this.buildSearch();
  }

  // The names the user gave square (x, y, z).
  customAt(x, y, z) {
    return this.places.filter((p) => p.k === 'custom' && p.p[0] === x && p.p[1] === y && p.p[2] === z).map((p) => p.n);
  }

  // ---------- quests ----------

  // Loads quests.json (the user's Fibula list as converted; older data without it: none) and, when the map has the
  // database's settings, the quest database (13b), whose quests are then the list players see (each merged quest
  // gets its row as q.db). The old quest spots (slices 10/12) are now Reward steps (13i): no spots here any more.
  //   quests: [{ n, level, area, reward, v, wiki, onList, db, listed }]
  async loadQuests() {
    const db = this.questDbCfg ? fetchQuests(this.questDbCfg).catch((e) => { this.questDbError = String(e.message || e); return null; }) : null;
    const rewards = this.questDbCfg ? fetchRewardSteps(this.questDbCfg).catch(() => []) : null;
    const quests = await loadJson(`${this.base}/quests.json`).catch(() => []);
    this.questDb = db ? await db : null;
    this.rewardSteps = rewards ? await rewards : [];
    this.setQuests(quests);
  }

  // A quest's Reward steps as its guide (the raw one, every version's parts) has them now: an editor changed them,
  // or the guide was read again. True when they changed.
  setQuestRewards(guide) {
    const mine = guide.segments.flatMap((s) => s.steps.filter((t) => t.kind === 'reward' && t.x != null).map((t) => ({ ...t, seg_map_only: s.map_only ?? null })));
    const before = (this.rewardSteps || []).filter((t) => t.quest_id === guide.questId);
    const key = (l) => l.map((t) => [t.id, t.x, t.y, t.z, t.object, t.map_only, t.seg_map_only].join(':')).join('|');
    if (key(before) === key(mine)) return false;
    this.rewardSteps = [...(this.rewardSteps || []).filter((t) => t.quest_id !== guide.questId), ...mine];
    return true;
  }

  // The reward chests on this map version (user 2026-12-05): each listed quest's Reward steps (not of a part or step
  // for another version), and one label per group of a quest's chests on one floor within 3 tiles (as slice 10).
  //   { chests: [{ p, id, quest }], labels: [{ p, quest }] }
  questChests() {
    const v = this.chestsView;
    if (v && v.quests === this.quests && v.steps === this.rewardSteps && v.version === this.version) return v;
    const byId = new Map((this.quests || []).filter((q) => q.db).map((q) => [q.db.id, q]));
    const chests = [];
    for (const t of this.rewardSteps || []) {
      const quest = byId.get(t.quest_id);
      if (!quest || !this.onMap(t) || !this.onMap({ map_only: t.seg_map_only })) continue;
      chests.push({ p: [t.x, t.y, t.z], id: t.object || 2472, quest });
    }
    const labels = [];
    for (const c of chests) {
      const near = labels.some((l) => l.quest === c.quest && l.p[2] === c.p[2] && Math.abs(l.p[0] - c.p[0]) <= 3 && Math.abs(l.p[1] - c.p[1]) <= 3);
      if (!near) labels.push({ p: c.p, quest: c.quest });
    }
    this.chestsView = { quests: this.quests, steps: this.rewardSteps, version: this.version, chests, labels };
    return this.chestsView;
  }

  setQuests(quests) {
    if (this.questDb) {
      const byKey = new Map(this.questDb.map((r) => [questKey(r.name), r]));
      const seen = new Set();
      for (const q of quests) {
        const k = questKey(q.n);
        q.db = byKey.get(k) || null;
        if (q.db) seen.add(k);
      }
      for (const r of this.questDb) {
        if (seen.has(questKey(r.name))) continue;
        quests.push({ n: r.name, level: null, area: '', reward: '', onList: false, v: '', wiki: '', db: r, dbOnly: true });
      }
    }
    // Alphabetical, a leading "The" left out (user 2026-11-25: "auto sort alphabetically instead of date of
    // adding"; the database's sort column was the order they were added in).
    const abc = (q) => (q.db?.name || q.n).replace(/^the\s+/i, '');
    quests.sort((a, b) => abc(a).localeCompare(abc(b), 'en', { sensitivity: 'base' }));
    for (const q of quests) q.listed = this.questDb ? !!q.db : q.onList;
    this.allQuests = quests;
    this.filterQuests(false);
  }

  // Whether quest q was there in this map's version (15b): not when it came in later, nor when it was gone by then
  // (its "gone in", 15d: gone in 7.2 = only on maps before 7.2).
  inVersion(q) {
    if (this.version == null) return true;
    const v = questVersion(q), gone = versionNumber(q.db?.gone_in);
    return !(v > this.version + 1e-9) && !(gone <= this.version + 1e-9);
  }

  // Whether a guide's part or step is on this map (15d): map_only empty = on every version, else only on that one.
  onMap(row) {
    return this.version == null || !row?.map_only || Math.abs(versionNumber(row.map_only) - this.version) < 1e-9;
  }

  // this.quests: the quests of this map's version, from all of them (again after an editor changed a quest's
  // "came in" version).
  filterQuests(rebuild = true) {
    this.quests = (this.allQuests || []).filter((q) => this.inVersion(q));
    if (rebuild) this.buildSearch();
  }

  // An editor deleted quest q's database row: it leaves the list (a quest only in the database leaves the map).
  dropQuest(q) {
    if (this.questDb) this.questDb = this.questDb.filter((r) => r !== q.db);
    if (q.dbOnly) { this.allQuests = this.allQuests.filter((m) => m !== q); this.quests = this.quests.filter((m) => m !== q); }
    q.db = null;
    q.listed = false;
    this.buildSearch();
  }

  // ---------- monsters ----------

  // Loads monsters.json and monsters.png (older data without them: no monsters).
  //   monKinds: [{ n, hp, xp, img, d, loot: [[item id, max count]] }]
  //   spawnPoints: [{ p: [x, y, z], kind, amount, radius, group, time }] (time: the spawn time in seconds, or null
  //     in data converted before it was kept)
  //   monMarkers: what the map draws zoomed out: monsters of one kind in one spawn group within MARKER_JOIN tiles
  //     of each other (chained) are one marker { p (the point nearest their middle), kind, count, points, group,
  //     time: [shortest, longest] spawn time of its points, or null }.
  //   spawnGroups: Map(group -> { kinds: Map(kind -> count), points })
  // The spellbook's spells (slice 22, spells.json from tools/lib/spells.js), fetched once when it is first opened:
  // [{ n, w words, ml, mana, soul, v [vocations], pr, rune, icon, t: [{ npc, price, v [vocations], pr }] }].
  // Data converted before 22a has no spells.json: [] (the book says so).
  spells() {
    this.spellsP ??= loadJson(`${this.base}/spells.json`).then(
      (list) => list.map((s) => ({ ...s, t: s.t.map(([i, price, v, pr]) => ({ npc: this.npcs[i], price, v, pr: !!pr })).filter((t) => t.npc) })),
      () => { this.spellsP = null; return []; },
    );
    return this.spellsP;
  }
  // spell-icons.png (user 2026-12-02): the spell pictures that aren't items, 32x32 cells in one row; a spell's
  // fx = [first cell, frames]. Loaded once; null without it (data converted before), then the book shows the item.
  spellIcons() {
    this.spellIconsP ??= loadImage(`${this.base}/spell-icons.png`).catch(() => null);
    return this.spellIconsP;
  }

  // An NPC's conversation (talk/<npc.t>.json, see tools/lib/talk.js), fetched once per script.
  talk(name) {
    this.talks ??= new Map();
    if (!this.talks.has(name)) {
      const p = loadJson(`${this.base}/talk/${name}.json`);
      p.catch(() => this.talks.delete(name)); // try again next time
      this.talks.set(name, p);
    }
    return this.talks.get(name);
  }

  async loadMonsters() {
    let data, sheet;
    try {
      [data, sheet] = await Promise.all([loadJson(`${this.base}/monsters.json`), loadImage(`${this.base}/monsters.png`)]);
    } catch { data = { kinds: [], spawns: [] }; sheet = null; }
    this.monKinds = data.kinds;
    this.monSheet = sheet;
    this.spawnPoints = data.spawns.map(([x, y, z, kind, amount, radius, group, time]) => ({ p: [x, y, z], kind, amount, radius, group, time: time || null }));
    const MARKER_JOIN = 3;
    const groups = new Map();
    for (const sp of this.spawnPoints) {
      if (!groups.has(sp.group)) groups.set(sp.group, { kinds: new Map(), points: [] });
      const g = groups.get(sp.group);
      g.points.push(sp);
      g.kinds.set(sp.kind, (g.kinds.get(sp.kind) || 0) + sp.amount);
    }
    this.spawnGroups = groups;
    const markers = [];
    for (const g of groups.values()) {
      const byKind = new Map();
      for (const sp of g.points) { if (!byKind.has(sp.kind)) byKind.set(sp.kind, []); byKind.get(sp.kind).push(sp); }
      for (const [kind, pts] of byKind) {
        const left = new Set(pts);
        while (left.size) {
          const first = left.values().next().value, cl = [first];
          left.delete(first);
          for (let i = 0; i < cl.length; i++) {
            for (const o of [...left]) {
              if (Math.max(Math.abs(o.p[0] - cl[i].p[0]), Math.abs(o.p[1] - cl[i].p[1])) <= MARKER_JOIN) { cl.push(o); left.delete(o); }
            }
          }
          const mx = cl.reduce((a, q) => a + q.p[0], 0) / cl.length, my = cl.reduce((a, q) => a + q.p[1], 0) / cl.length;
          const mid = cl.reduce((b, q) => (Math.hypot(q.p[0] - mx, q.p[1] - my) < Math.hypot(b.p[0] - mx, b.p[1] - my) ? q : b));
          const times = cl.map((q) => q.time).filter(Boolean);
          const time = times.length ? [Math.min(...times), Math.max(...times)] : null;
          markers.push({ p: mid.p, kind, count: cl.reduce((a, q) => a + q.amount, 0), points: cl, group: first.group, time });
        }
      }
    }
    this.monMarkers = markers;
  }

  // ---------- map data ----------

  // The chunk's tiles, or null while loading (a fetch is started) / when there is none.
  chunk(z, cx, cy) {
    const k = `${z}:${cx}:${cy}`;
    const c = this.chunks.get(k);
    if (c !== undefined) return typeof c === 'string' ? null : c;
    if (!this.exists.has(k)) { this.chunks.set(k, 'missing'); return null; }
    this.chunks.set(k, 'loading');
    loadJson(`${this.base}/chunks/${z}/${cx}_${cy}.json`).then((list) => {
      const C = this.CHUNK, tiles = new Array(C * C).fill(null);
      list.forEach((e, i) => {
        if (!e) return;
        const items = (typeof e === 'number' ? [e] : e).map((v) => (Array.isArray(v) ? { id: v[0], count: v[1] } : { id: v }));
        tiles[i] = { x: cx * C + (i % C), y: cy * C + Math.floor(i / C), z, items };
      });
      this.chunks.set(k, tiles);
      this.onChange();
    }, () => this.retryLoad(this.chunks, k, 'chunk'));
    return null;
  }

  // A file the map has (it's in the index) that didn't load: a network hiccup, or too many requests at once while
  // zooming in. It stays 'loading' and is asked for again a little later, up to LOAD_TRIES times; only then 'missing'.
  // (User 2026-12-06: "often when i zoom in ... it stays fuzzy": a chunk that failed once was 'missing' for good, so
  // the sprite chunks were drawn and cached without it and the blurry overview showed through until a reload.)
  retryLoad(map, k, kind) {
    const tk = `${kind}|${k}`, n = (this.loadTries.get(tk) || 0) + 1;
    this.loadTries.set(tk, n);
    if (n >= LOAD_TRIES) { map.set(k, 'missing'); this.onChange(); return; }
    setTimeout(() => { if (map.get(k) === 'loading') { map.delete(k); this.onChange(); } }, Math.min(8000, 400 * 2 ** n));
  }

  // Is the chunk known (loaded, or there is none)? Starts loading it if not.
  chunkReady(z, cx, cy) {
    this.chunk(z, cx, cy);
    const c = this.chunks.get(`${z}:${cx}:${cy}`);
    return c !== 'loading';
  }

  tile(x, y, z) {
    const C = this.CHUNK;
    const c = this.chunks.get(`${z}:${Math.floor(x / C)}:${Math.floor(y / C)}`);
    if (!c || typeof c === 'string') return null;
    return c[(y - Math.floor(y / C) * C) * C + (x - Math.floor(x / C) * C)];
  }

  // ---------- layers ----------

  // The floors above z (lowest number first) with any map data in frame-z tile range [x1, x2] x [y1, y2]:
  // the layers that can be taken off there (roofs, upper floors). Floor zz is drawn (z - zz) tiles up-left.
  layersIn(z, x1, y1, x2, y2) {
    const C = this.CHUNK, found = [];
    if (z > 7) return found; // underground: nothing above is drawn
    for (let zz = 0; zz < z; zz++) {
      const d = z - zz;
      let any = false;
      for (let cy = Math.floor((y1 + d) / C); cy <= Math.floor((y2 + d) / C) && !any; cy++)
        for (let cx = Math.floor((x1 + d) / C); cx <= Math.floor((x2 + d) / C) && !any; cx++)
          if (this.exists.has(`${zz}:${cx}:${cy}`)) any = true;
      if (any) found.push(zz);
    }
    return found;
  }

  // Does floor z have any map data in tile range [x1, x2] x [y1, y2] (its own frame)?
  hasData(z, x1, y1, x2, y2) {
    const C = this.CHUNK;
    for (let cy = Math.floor(y1 / C); cy <= Math.floor(y2 / C); cy++)
      for (let cx = Math.floor(x1 / C); cx <= Math.floor(x2 / C); cx++)
        if (this.exists.has(`${z}:${cx}:${cy}`)) return true;
    return false;
  }

  // ---------- drawing ----------

  // A canvas with chunk (cx, cy) of floor z drawn at `ts` pixels per tile, or null if its data is not there yet.
  // `mode`: 'above' | 'floor' (see floorsFor). Floors above z are drawn one tile up-left per floor, like the client.
  // `budget.n`: how many new canvases may still be drawn this frame (keeps panning smooth); returns null when spent.
  // `cut`: the top layer drawn — floors above it (zz < cut: roofs, upper floors) are left out. 0 = everything.
  chunkCanvas(z, cx, cy, mode, ts, budget, cut = 0) {
    const C = this.CHUNK, floors = floorsFor(z, mode).filter((zz) => zz >= cut);
    const x0 = cx * C, y0 = cy * C;
    const key = `${mode}:${z}:${cx}:${cy}:${ts}:${cut}`;
    const hit = this.canvases.get(key);
    if (hit) { this.canvases.delete(key); this.canvases.set(key, hit); return hit.canvas; } // most recent last
    // Make sure every chunk this one needs is loaded.
    const { any, ready } = this.chunkInputs(z, cx, cy, mode, cut);
    if (!any || !ready) return null;
    // budget: { n: at most this many new chunks, until: and none started after this time (performance.now()) }
    if (budget.n-- <= 0 || (budget.until && performance.now() > budget.until)) { budget.over = true; return null; } // over: more next frame

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = C * ts;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = ts < TILE; // scaled down: smooth; full size: exact
    const k = ts / TILE, per = this.sheetCells * this.sheetCells;
    const drawSprite = (slot, dx, dy) => {
      const sheet = this.sheets[Math.floor(slot / per)], i = slot % per;
      ctx.drawImage(sheet, (i % this.sheetCells) * TILE, Math.floor(i / this.sheetCells) * TILE, TILE, TILE, dx * k, dy * k, ts, ts);
    };
    for (const zz of floors) {
      const d = z - zz;
      for (let sy = 0; sy < C + OVERHANG; sy++) {
        for (let sx = 0; sx < C + OVERHANG; sx++) {
          let t = this.tile(x0 + sx + d, y0 + sy + d, zz);
          if (!t || !t.items.length) continue;
          // An unlocked door is drawn open.
          const door = this.doorAt.get(`${t.x},${t.y},${t.z}`);
          if (door && this.isDoorOpen(door)) t = { ...t, items: t.items.map((it) => (it.id === door.id ? { id: door.open } : it)) };
          drawTile(this.defs, t, sx * TILE, sy * TILE, drawSprite);
        }
      }
    }
    const pixels = canvas.width * canvas.height;
    this.canvases.set(key, { canvas, pixels });
    this.cachedPixels += pixels;
    for (const [k2, v] of this.canvases) {
      if (this.cachedPixels <= CACHE_PIXELS) break;
      this.canvases.delete(k2); this.cachedPixels -= v.pixels;
    }
    return canvas;
  }

  // The map data chunkCanvas needs for chunk (cx, cy): { any: there is some, ready: all of it is loaded }. Starts
  // loading what isn't.
  chunkInputs(z, cx, cy, mode, cut = 0) {
    const C = this.CHUNK, x0 = cx * C, y0 = cy * C;
    let ready = true, any = false;
    for (const zz of floorsFor(z, mode).filter((f) => f >= cut)) {
      const d = z - zz;
      const ax = Math.floor((x0 + d) / C), bx = Math.floor((x0 + d + C + OVERHANG - 1) / C);
      const ay = Math.floor((y0 + d) / C), by = Math.floor((y0 + d + C + OVERHANG - 1) / C);
      for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) {
        if (!this.exists.has(`${zz}:${x}:${y}`)) continue;
        any = true;
        if (!this.chunkReady(zz, x, y)) ready = false;
      }
    }
    return { any, ready };
  }

  // An item drawn once as a 32x32 canvas, kept (key icons on doors).
  iconCanvas(id) {
    this.icons ||= new Map();
    let c = this.icons.get(id);
    if (!c) {
      c = document.createElement('canvas');
      c.width = c.height = TILE;
      this.drawIcon(c.getContext('2d'), id);
      this.icons.set(id, c);
    }
    return c;
  }

  // The tiles editors marked passable (14a, a Set of 'x,y,z'): locked doors there count as normal doors.
  setTileFixes(free) {
    this.tileFixes = free;
    this.doors = this.allDoors.filter((d) => !free.has(d.p.join(',')));
    this.doorAt = new Map(this.doors.map((d) => [d.p.join(','), d]));
  }

  // Doors were unlocked or locked: the chunk pictures are drawn again (rare, so all of them).
  doorsChanged() {
    this.canvases.clear();
    this.cachedPixels = 0;
  }

  // Draws an item as a 32x32 icon (bottom-right anchored, like the client's inventory slots).
  // count: stack size, or the fluid type for fluid containers.
  // An item bigger than one tile (a 2x2 tree, a big chest) is drawn whole and shrunk into the 32x32 square (user
  // 2026-11-21: a dead tree as a Reward step's object showed only its bottom-right corner).
  drawIcon(ctx, id, count = 1, dx = 0, dy = 0) {
    const per = this.sheetCells * this.sheetCells;
    const draw = (c) => (slot, x, y) => {
      const sheet = this.sheets[Math.floor(slot / per)], i = slot % per;
      c.drawImage(sheet, (i % this.sheetCells) * TILE, Math.floor(i / this.sheetCells) * TILE, TILE, TILE, x, y, TILE, TILE);
    };
    const d = this.defs[id], big = Math.max(d?.w || 1, d?.h || 1);
    if (big > 1 && !dx && !dy && typeof document !== 'undefined') {
      const tmp = document.createElement('canvas');
      tmp.width = tmp.height = TILE * big;
      drawTile(this.defs, { x: 0, y: 0, z: 0, items: [{ id, count }] }, TILE * (big - 1), TILE * (big - 1), draw(tmp.getContext('2d')));
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(tmp, 0, 0, tmp.width, tmp.height, 0, 0, TILE, TILE);
      return;
    }
    drawTile(this.defs, { x: 0, y: 0, z: 0, items: [{ id, count }] }, dx, dy, draw(ctx));
  }

  // ---------- walk data (router) ----------

  // Loads walk.bin (per tile: 0 = blocked, else ground speed / 2; chunks in map.json order) and links.json.
  // Loads links.json only (floor changes, teleports, passages; small): { kinds, links, linksAt: Map("x,y,z" ->
  // links), passages }. Used by the hover preview of floor changes and by loadWalk.
  loadLinks() {
    this.linksPromise ||= loadJson(`${this.base}/links.json`).then((links) => {
      const linksAt = new Map();
      for (const l of links.links) {
        const k = `${l[0]},${l[1]},${l[2]}`;
        if (!linksAt.has(k)) linksAt.set(k, []);
        linksAt.get(k).push(l);
      }
      // NPC passages (boats, carpets, the Oracle): [NPC, destination, price, min level, x, y, z, tx, ty, tz].
      // Climbs and drops (exani hur, 3 parcels; slice 11): "x,y,z" -> [[x, y, z, tx, ty, tz, ways]], for ?debug=walk.
      const climbsAt = new Map();
      for (const c of links.climbs || []) {
        const k = `${c[0]},${c[1]},${c[2]}`;
        if (!climbsAt.has(k)) climbsAt.set(k, []);
        climbsAt.get(k).push(c);
      }
      this.links = { kinds: links.kinds, links: links.links, linksAt, climbsAt, climbIcons: links.climbIcons || {}, passages: links.passages || [] };
      // Hidden mud holes (opened with a pick, user 2026-11-28): drawn with a pick icon, as nothing on the map shows them.
      this.links.picks = links.links.filter((l) => links.kinds[l[6]] === 'pick');
      // Pressure plates that need a second player (slice 18): [{ n, plates, helpers, walk, links }].
      this.links.plates = links.plates || [];
      // Their tiles (user 2026-11-29): "x,y,z" -> the plate entry, for the plates and what they open (a wall that
      // goes, a grate or stairs that come); plateLinks: the floor changes that only exist while someone stands on the
      // plate, so they can be hovered and clicked like any other.
      this.links.plateAt = new Map();
      this.links.plateLinks = new Map();
      for (const p of this.links.plates) {
        for (const t of [...p.plates, ...(p.lever ? [p.lever] : []), ...p.walk, ...p.links]) this.links.plateAt.set(`${t[0]},${t[1]},${t[2]}`, p);
        for (const l of p.links) this.links.plateLinks.set(`${l[0]},${l[1]},${l[2]}`, l);
      }
      return this.links;
    });
    return this.linksPromise;
  }

  // The floor change on tile (x, y, z) (stairs, hole, ladder, ...; not forcefields): [x, y, z, tx, ty, tz, kind],
  // or null. Needs loadLinks.
  floorChangeAt(x, y, z) {
    const list = this.links?.linksAt.get(`${x},${y},${z}`);
    return list?.find((l) => l[5] !== l[2] && this.links.kinds[l[6]] !== 'teleport') || this.links?.plateLinks?.get(`${x},${y},${z}`) || null;
  }

  // The pressure plate entry (slice 18) whose plate, opened tile or floor change is on (x, y, z), or null.
  plateAt(x, y, z) { return this.links?.plateAt?.get(`${x},${y},${z}`) || null; }
  // Whether this floor change only exists while someone stands on a pressure plate.
  isPlateLink(l) { return !!l && this.links?.plateLinks?.get(`${l[0]},${l[1]},${l[2]}`) === l; }

  // The magic forcefield on tile (x, y, z): [x, y, z, tx, ty, tz, kind], or null. Needs loadLinks.
  teleportAt(x, y, z) {
    const list = this.links?.linksAt.get(`${x},${y},${z}`);
    return list?.find((l) => this.isTeleport(l)) || null;
  }

  isTeleport(l) { return this.links?.kinds[l[6]] === 'teleport'; }

  async loadWalk() {
    if (this.walk) return this.walk;
    const [bin, links] = await Promise.all([
      fetch(`${this.base}/walk.bin`).then((r) => r.arrayBuffer()),
      this.loadLinks(),
    ]);
    const offset = new Map();
    let i = 0;
    for (let z = 0; z < 16; z++) for (const [cx, cy] of this.map.chunks[z] || []) offset.set(`${z}:${cx}:${cy}`, (i++) * this.CHUNK * this.CHUNK);
    this.walk = { bytes: new Uint8Array(bin), offset, ...links };
    return this.walk;
  }

  // Ground speed of a walkable tile, or 0 (needs loadWalk).
  speedAt(x, y, z) {
    const C = this.CHUNK, cx = Math.floor(x / C), cy = Math.floor(y / C);
    const o = this.walk.offset.get(`${z}:${cx}:${cy}`);
    return o === undefined ? 0 : this.walk.bytes[o + (y - cy * C) * C + (x - cx * C)] * 2;
  }

  // Can a monster stand on (x, y, z): walkable and not a protection zone (house tiles are in it)? For where a spawn's
  // monsters are drawn (TibiaMap spawnSpots). null while the walk data and protection zones load (the first call
  // starts that; onChange once they're in); true everywhere if the walk data can't be loaded.
  monsterCanStand(x, y, z) {
    if (this.standReady === undefined) {
      this.standReady = null;
      Promise.all([this.loadWalk(), this.loadProtection()])
        .then(() => { this.standReady = true; }, () => { this.standReady = false; })
        .then(() => this.onChange());
    }
    if (!this.standReady) return this.standReady === null ? null : true;
    return !!this.speedAt(x, y, z) && !this.protectionAt(x, y, z);
  }

  // ---------- houses (slice 17a) ----------
  // houses.json: [[house name, x, y, z]] (a spot inside each house), or null when this data folder has none
  // (converted without --houses).
  loadHouses() {
    this.housesPromise ||= fetch(`${this.base}/houses.json`)
      .then((r) => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : null))
      .catch(() => null);
    return this.housesPromise;
  }

  // Player outfits (slice 17b): player-outfits.json/png (plain sprite + colour mask per looktype). null without them.
  loadPlayerOutfits() {
    this.playerOutfitsPromise ||= Promise.all([loadJson(`${this.base}/player-outfits.json`), loadImage(`${this.base}/player-outfits.png`)])
      .then(([json, img]) => {
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        const cx = c.getContext('2d', { willReadFrequently: true });
        cx.drawImage(img, 0, 0);
        this.playerOutfits = { json, cx, made: new Map() };
        return this.playerOutfits;
      })
      .catch(() => (this.playerOutfits = null));
    return this.playerOutfitsPromise;
  }

  // A player's outfit, coloured (cached): { canvas, w, h, d: displacement } or null (unknown looktype, or not
  // loaded). o: [looktype, head, body, legs, feet]; dir: 0 north, 1 east, 2 south, 3 west.
  playerOutfit(o, dir = 2) {
    const po = this.playerOutfits, key = `${o.join(',')}:${dir}`;
    if (!po) return null;
    if (po.made.has(key)) return po.made.get(key);
    const t = po.json.types[o[0]];
    let r = null;
    if (t) {
      const [col, w, h, dx, dy] = t, C = po.json.cell;
      const base = po.cx.getImageData(col * C, 2 * dir * C, w, h), mask = po.cx.getImageData(col * C, (2 * dir + 1) * C, w, h);
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').putImageData(colourOutfit(base, mask, o.slice(1)), 0, 0);
      r = { canvas, w, h, d: [dx, dy] };
    }
    po.made.set(key, r);
    return r;
  }

  // ---------- refresh tiles (user 2026-11-24) ----------
  // refresh.bin: 1 bit per tile, 128 bytes per chunk in map.json order (tools/lib/refresh.js). null when the data
  // folder has none (converted before 2026-11-24).
  loadRefresh() {
    this.refreshPromise ||= fetch(`${this.base}/refresh.bin`)
      .then((r) => (r.ok && !(r.headers.get('content-type') || '').includes('html') ? r.arrayBuffer() : null))
      .then((bin) => {
        if (!bin) return (this.refresh = null);
        const offset = new Map(), per = (this.CHUNK * this.CHUNK) / 8;
        let i = 0;
        for (let z = 0; z < 16; z++) for (const [cx, cy] of this.map.chunks[z] || []) offset.set(`${z}:${cx}:${cy}`, (i++) * per);
        this.refresh = { bytes: new Uint8Array(bin), offset, canvases: new Map() };
        return this.refresh;
      })
      .catch(() => (this.refresh = null));
    return this.refreshPromise;
  }

  // ---------- protection zones ----------
  // pz.bin (tools/lib/refresh.js readProtection): as refresh.bin, the tiles where area spells hurt no one. this.pz is
  // undefined until loaded, null when the data folder has none (converted before 2026-12-01).
  loadProtection() {
    this.pzPromise ||= fetch(`${this.base}/pz.bin`)
      .then((r) => (r.ok && !(r.headers.get('content-type') || '').includes('html') ? r.arrayBuffer() : null))
      .then((bin) => {
        if (!bin) return (this.pz = null);
        const offset = new Map(), per = (this.CHUNK * this.CHUNK) / 8;
        let i = 0;
        for (let z = 0; z < 16; z++) for (const [cx, cy] of this.map.chunks[z] || []) offset.set(`${z}:${cx}:${cy}`, (i++) * per);
        this.pz = { bytes: new Uint8Array(bin), offset };
        return this.pz;
      })
      .catch(() => (this.pz = null));
    return this.pzPromise;
  }

  // Is (x, y, z) a protection zone? null while pz.bin is loading (loadProtection starts it), undefined without one.
  protectionAt(x, y, z) {
    if (this.pz === undefined) { this.loadProtection(); return null; }
    if (this.pz === null) return undefined;
    const C = this.CHUNK, cx = Math.floor(x / C), cy = Math.floor(y / C), o = this.pz.offset.get(`${z}:${cx}:${cy}`);
    if (o === undefined) return false;
    const i = (y - cy * C) * C + (x - cx * C);
    return !!(this.pz.bytes[o + (i >> 3)] & (1 << (i & 7)));
  }

  // A chunk's refresh tiles as a CHUNK x CHUNK canvas (1 px per tile, colour where the tile is a refresh tile), or
  // null when it has none. Cached; needs loadRefresh.
  refreshCanvas(z, cx, cy, colour) {
    const rf = this.refresh, key = `${z}:${cx}:${cy}`;
    if (!rf) return null;
    if (rf.canvases.has(key)) return rf.canvases.get(key);
    const o = rf.offset.get(key);
    let c = null;
    if (o !== undefined) {
      const C = this.CHUNK, img = new ImageData(C, C);
      let any = false;
      for (let i = 0; i < C * C; i++) {
        if (rf.bytes[o + (i >> 3)] & (1 << (i & 7))) { img.data.set(colour, i * 4); any = true; }
      }
      if (any) { c = document.createElement('canvas'); c.width = C; c.height = C; c.getContext('2d').putImageData(img, 0, 0); }
    }
    rf.canvases.set(key, c);
    return c;
  }

  // ---------- search ----------

  // One list of everything that can be searched: places, depots, NPCs and the items NPCs trade.
  buildSearch() {
    const entries = [];
    const label = { town: 'Town', place: 'Place', depot: 'Depot', custom: 'Location' };
    for (const p of this.places) entries.push({ kind: label[p.k], name: p.n, place: p });
    for (const n of this.npcs) entries.push({ kind: 'NPC', name: n.n, npc: n });
    // Banks (user 2026-12-11): the NPCs that change gold for platinum, one result per bank named by its town, found
    // with "bank" (or the town or NPC name) and listed by town. Picking one opens the NPC.
    for (const n of this.npcs) {
      if (!n.bank) continue;
      const town = this.npcTown(n);
      entries.push({ kind: 'Bank', name: `${town} (${n.n})`, npc: n, lower: `bank ${town} (${n.n})`.toLowerCase() });
    }
    const items = new Map();
    for (const n of this.npcs) {
      for (const [id, , fluid] of [...n.sells, ...n.buys]) {
        const key = `${id}:${fluid ?? ''}`;
        if (!items.has(key)) items.set(key, { kind: 'Item', name: this.itemName(id, fluid), item: { id, fluid: fluid ?? null } });
      }
    }
    entries.push(...items.values());
    // Monsters that spawn on the map (6d): picking one shows all of them.
    const spawning = new Set((this.spawnPoints || []).map((sp) => sp.kind));
    (this.monKinds || []).forEach((m, i) => { if (spawning.has(i)) entries.push({ kind: 'Monster', name: m.n, mon: i }); });
    // Quests (slices 10, 12): picking one goes to its first spot, or opens its window when it has none.
    for (const q of this.quests || []) entries.push({ kind: 'Quest', name: q.n, quest: q });
    for (const e of entries) e.lower ||= e.name.toLowerCase();
    this.searchEntries = entries;
  }

  // Search results for text q, best first (at most `limit`): names starting with it, then a word starting with
  // it, then containing it; shorter names first. Coordinates ("32369, 32221, 7") give a position. houseEntries:
  // the house renters while Players in houses is on (17d, set by the map), searched like the rest.
  search(q, limit = 12) {
    q = q.trim().toLowerCase();
    if (!q) return [];
    const n = q.match(/\d+/g)?.map(Number);
    if (n && n.length >= 2 && /^[\d\s,.;:/-]+$/.test(q)) {
      const z = n.length > 2 && n[2] <= 15 ? n[2] : 7;
      return [{ kind: 'Position', name: `${n[0]}, ${n[1]}, ${z}`, pos: { x: n[0], y: n[1], z } }];
    }
    const rank = (e) => (e.lower.startsWith(q) ? 0 : e.lower.includes(` ${q}`) || e.lower.includes(`'${q}`) ? 1 : e.lower.includes(q) ? 2 : -1);
    return [...this.searchEntries, ...(this.houseEntries || [])]
      .map((e) => ({ e, r: rank(e) }))
      .filter((x) => x.r >= 0)
      .sort((a, b) => a.r - b.r || (a.e.kind === 'Bank' && b.e.kind === 'Bank' ? 0 : a.e.name.length - b.e.name.length) || a.e.name.localeCompare(b.e.name))
      .slice(0, limit)
      .map((x) => x.e);
  }

  // The NPCs selling and buying an item: { sells: [{ npc, price }] cheapest first, buys: [...] best price first }.
  traders(item) {
    const match = (o) => o[0] === item.id && (o[2] ?? null) === item.fluid;
    const sells = [], buys = [];
    for (const n of this.npcs) {
      for (const o of n.sells) if (match(o)) sells.push({ npc: n, price: o[1] });
      for (const o of n.buys) if (match(o)) buys.push({ npc: n, price: o[1] });
    }
    return { sells: sells.sort((a, b) => a.price - b.price), buys: buys.sort((a, b) => b.price - a.price) };
  }

  // Best place to sell (Town window, user 2026-12-05): the loot that sells for the most in this town, i.e. no other
  // town pays more (a tie counts for each town). Loot = an item some monster drops (monKinds loot) that an NPC buys;
  // fluids are left out (no monster drops one). An NPC's town is townOf. [{ id, price, npcs }] best price first.
  // Editors' "Not loot" items (24b) are left out by the Town window, not here.
  bestSellsIn(town) {
    this.sellableLoot(0);
    return this.bestSells.get(town) || [];
  }

  // Is this item loot that an NPC buys (so it's in some town's list, and editors can mark it "Not loot")?
  sellableLoot(id) {
    if (!this.bestSells) {
      const loot = new Set();
      for (const m of this.monKinds || []) for (const [id] of m.loot || []) loot.add(id);
      const best = new Map(); // item id -> { price, towns: Map(town -> npcs) }
      for (const n of this.npcs) {
        const t = this.npcTown(n);
        for (const [id, price, fluid] of n.buys) {
          if (fluid != null || !loot.has(id) || !(price > 0)) continue;
          let b = best.get(id);
          if (!b || price > b.price) best.set(id, (b = { price, towns: new Map() }));
          if (price < b.price) continue;
          if (!b.towns.has(t)) b.towns.set(t, []);
          b.towns.get(t).push(n);
        }
      }
      this.bestSells = new Map();
      for (const [id, { price, towns }] of best) {
        for (const [t, npcs] of towns) {
          if (!this.bestSells.has(t)) this.bestSells.set(t, []);
          this.bestSells.get(t).push({ id, price, npcs });
        }
      }
      for (const rows of this.bestSells.values()) rows.sort((a, b) => b.price - a.price || this.itemName(a.id).localeCompare(this.itemName(b.id)));
      this.lootIds = new Set(best.keys());
    }
    return this.lootIds.has(id);
  }

  // An NPC's town: the converter's town when tools/data/npc-towns.json names one (Hardek: Thais), else the nearest.
  npcTown(npc) {
    return npc.town || this.townOf(npc.p);
  }

  // The nearest real town to a position (for "Al Dee, Rookgaard").
  townOf(p) {
    let best = null;
    for (const t of this.places) {
      if (t.k !== 'town') continue;
      const d = Math.hypot(t.p[0] - p[0], t.p[1] - p[1]);
      if (!best || d < best.d) best = { t, d };
    }
    return best?.t.n || '';
  }

  // Items by name for the quest editor (slice 12): names starting with q first, then containing it. [{ id, name }]
  searchItems(q, limit = 12) {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    this.itemNames ||= Object.entries(this.defs).filter(([, d]) => d.n).map(([id, d]) => ({ id: +id, name: d.n, lower: d.n.toLowerCase() }));
    const seen = new Set(), out = [];
    for (const pass of [(x) => x.lower.startsWith(t), (x) => x.lower.includes(t)]) {
      for (const x of this.itemNames) {
        if (out.length >= limit) break;
        if (pass(x) && !seen.has(x.name)) { seen.add(x.name); out.push(x); }
      }
    }
    return out;
  }

  // An item's name as an NPC offers it, e.g. "vial of oil" for a vial with fluid type 7.
  itemName(id, fluid) {
    const def = this.defs[id], name = def?.n || `item ${id}`;
    return fluid != null && (def?.f.FLUID_CONTAINER || def?.f.SPLASH) && this.fluids[fluid] ? `${name} of ${this.fluids[fluid]}` : name;
  }

  // An overview image (the map pre-drawn with sprites at `level` px per tile, map.overview.px square),
  // or null while loading / when there is none. set: "surface" or an underground floor "8".."15".
  overview(set, level, bx, by) {
    const k = `${set}:${level}:${bx}:${by}`;
    const m = this.overviews.get(k);
    if (m !== undefined) {
      if (typeof m === 'string') return null;
      this.overviews.delete(k); this.overviews.set(k, m); // most recent last
      return m;
    }
    if (!this.ovExists.has(k)) { this.overviews.set(k, 'missing'); return null; }
    this.overviews.set(k, 'loading');
    // Decoded off the main thread before it's first drawn (user 2026-11-25: flying stuttered; an <img> is decoded on
    // the main thread the first time it's drawn, ~1024x1024 px each). Decoded images take memory, so only the
    // OVERVIEW_KEEP most recently drawn are kept; the others are fetched again (from the browser's cache).
    loadBitmap(`${this.base}/overview/${set}/${level}/${bx}_${by}.webp`).then(
      (img) => {
        this.overviews.set(k, img);
        let n = 0;
        for (const [kk, v] of this.overviews) if (typeof v !== 'string') n++;
        for (const [kk, v] of this.overviews) {
          if (n <= OVERVIEW_KEEP) break;
          if (typeof v === 'string' || kk === k) continue;
          this.overviews.delete(kk); v.close?.(); n--;
        }
        this.onChange();
      },
      () => this.retryLoad(this.overviews, k, 'ov'),
    );
    return null;
  }

  // Is that overview image still loading? (The cinematic mode waits for a film's images before it plays.)
  overviewLoading(set, level, bx, by) {
    return this.overviews.get(`${set}:${level}:${bx}:${by}`) === 'loading';
  }

  // A minimap image (floor z only, in the client's automap colours, 1 px per tile, map.minimap.size square),
  // or null while loading / when there is none.
  minimap(z, mx, my) {
    const k = `${z}:${mx}:${my}`;
    const m = this.minis.get(k);
    if (m !== undefined) return typeof m === 'string' ? null : m;
    if (!this.miniExists.has(k)) { this.minis.set(k, 'missing'); return null; }
    this.minis.set(k, 'loading');
    loadImage(`${this.base}/minimap/${z}/${mx}_${my}.png`).then(
      (img) => { this.minis.set(k, img); this.onChange(); },
      () => this.retryLoad(this.minis, k, 'mini'),
    );
    return null;
  }
}
