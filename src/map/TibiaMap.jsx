// Tibia Map: a Google Maps-style viewer of the Tibia 7.1 world, drawn with the real game sprites.
// Props: maps (the versions to switch between, default MAPS) and defaultMap, or dataUrl (one data folder, no switch);
// height (CSS height of the map), syncUrl (keep the view in the URL hash and the version in ?map=).
// For a page that draws its own layer over the map (Ryndean's overlay): onView and api, see MapView below.
import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { World, floorsFor, CACHE_PIXELS } from './engine/world.js';
import NpcWindow from './NpcWindow.jsx';
import NpcTalk from './NpcTalk.jsx';
import DoorWindow from './DoorWindow.jsx';
import MonsterWindow from './MonsterWindow.jsx';
import QuestWindow from './QuestWindow.jsx';
import QuestList from './QuestList.jsx';
import SpellBook from './SpellBook.jsx';
import CinemaPanel from './CinemaPanel.jsx';
import { buildTimeline, sampleCamera, loadCinema, saveCinema, frameAspect, frameBox, frameShift, gameCut, gameCutTiles, GAME_H } from './engine/cinema.js';
import ItemWindow from './ItemWindow.jsx';
import TownWindow from './TownWindow.jsx';
import HelpWindow from './HelpWindow.jsx';
import ShopWindow from './ShopWindow.jsx';
import RoutePanel, { speedOf, climbOf, MAX_STOPS, plateText } from './RoutePanel.jsx';
import { routeLink, readRouteLink, clearRouteLink } from './engine/routelink.js';
import { createRouter, routeTime, joinLegs, joinRoutes, CLIMB_SPELL, CLIMB_PARCELS } from './engine/router.js';
import { fetchTileFixes, setTileFix } from './engine/tilefixes.js';
import { fetchNotLoot, setNotLoot } from './engine/notloot.js';
import { fetchHouseRenters } from './engine/houserenters.js';
import { shopsOn, isShopOwner } from './engine/shops.js';
import { fetchReviews, rating } from './engine/shopreviews.js';
import { drawText, textWidth } from './engine/text.js';
import { exivaAnswer, exivaOverlap, exivaStops, exivaSuggest, exivaGrid, exivaLand, exivaRides, EXIVA_DIRS, EXIVA_DISTANCES } from './engine/exiva.js';
import { questDbConfig, questsDone, saveQuestsDone, questDoneKey } from './engine/questdb.js';
import * as chars from './engine/chars.js';
import { restoreLoginHash, watchLogin, isEditor, logIn, logOut, saveQuest, deleteQuest } from './engine/questauth.js';
import * as qg from './engine/questguide.js';
import './tibia-map.css';

// Zoom steps in screen (device) pixels per tile. Whole pixels per game pixel (32, 64, 96...) keep sprites sharp;
// the in-between steps (x1.5 / x1.33, user 2026-11-27 via Slow Vapo: doubling per wheel notch was too big a jump)
// are drawn smoothed.
const ZOOMS = [0.25, 0.375, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 160];
// Zoom animation: the shown scale closes in on the target with this time constant (ms), so it takes ~1/3 s
// whatever the screen's refresh rate (was 35% a frame: ~0.15 s at 60 Hz, faster still at 144 Hz).
const ZOOM_TAU = 90;
const WHEEL_FAST_MS = 200; // wheel notches closer together than this speed the zoom up
// Draws a square map piece (chunk, overview image) at (x, y), size n, with whole-pixel edges: at in-between
// scales the pieces would otherwise show hairline seams.
const drawCell = (ctx, img, x, y, n) => {
  const x0 = Math.round(x), y0 = Math.round(y);
  ctx.drawImage(img, x0, y0, Math.round(x + n) - x0, Math.round(y + n) - y0);
};
const REFRESH_RGBA = [230, 0, 255, 85]; // the refresh tiles' tint (Settings): magenta (orange hid among the roofs), a third opaque
// About this many tiles: two significant digits (12,345 -> 12,000).
const roundTiles = (n) => { const p = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, n))) - 1); return (Math.round(n / p) * p).toLocaleString('en'); };
// Pressure plates (slice 18): the way with other players on the plates is offered when it saves at least this much.
const OFFER_MS = 5000;
const SPRITES_FROM = 16; // below this: only the pre-drawn overview images (live drawing is too slow that far out)
// A sprite chunk canvas fades in over this long the first time it's drawn (WeakMap: canvas -> first shown).
const CHUNK_FADE_MS = 250;
const chunkShown = new WeakMap();
// ?debug=walk: show the router's walk data (red = can't walk, arrows = floor changes) to check it against the game.
const DEBUG_WALK = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === 'walk';
const START = { x: 32369, y: 32221, z: 7, zoom: 32 }; // Thais
// The map versions you can switch between (slice 15a, user 2026-11-23: for everyone, 7.2 by default for now).
// id: in the link (?map=72) and the browser's memory; url: the data folder (convert-map.js --out).
export const MAPS = [{ id: '71', label: '7.1', url: '/map-data' }, { id: '72', label: '7.2', url: '/map-data-72' }];
export const DEFAULT_MAP = '72';
// The version to open: ?map= in the link, else the one chosen last in this browser, else the default. A shared
// route's ?map= counts without syncUrl too (slice 25: the route is on that version).
function startMap(maps, def, syncUrl) {
  const ok = (id) => (maps.some((m) => m.id === id) ? id : null);
  let saved = null;
  try { saved = window.localStorage.getItem('tm-map'); } catch { /* storage blocked: fine */ }
  const q = new URLSearchParams(window.location.search);
  return ((syncUrl || q.has('route')) && ok(q.get('map'))) || ok(saved) || ok(def) || maps[0].id;
}

const nearestZoom = (s) => ZOOMS.reduce((b, z) => (Math.abs(Math.log(z / s)) < Math.abs(Math.log(b / s)) ? z : b), ZOOMS[0]);

function readHash() {
  const m = /^#(\d+),(\d+),(\d+)(?:,([\d.]+))?/.exec(window.location.hash);
  if (!m) return null;
  return { x: +m[1] + 0.5, y: +m[2] + 0.5, z: +m[3], zoom: m[4] ? nearestZoom(+m[4]) : START.zoom };
}

// Where NPC n shows in the view of floor z (frame position, see World): on the surface the floors 0-7 are drawn
// together, each one tile up-left per floor higher; underground only that floor. Null if it isn't shown
// (another underground floor, or its floor is taken off with the layers).
function npcFrame(n, z, cut) {
  const [x, y, nz] = n.p;
  if (z > 7 || nz > 7) return nz === z ? [x, y] : null;
  if (nz < cut) return null;
  return [x - (z - nz), y - (z - nz)];
}
// Where NPC n shows in view v, with the NPCs of other floors that are drawn faded (npcElsewhere), user 2026-11-22:
// - zoomed in to one surface floor ("This floor only"), the NPCs of every surface floor, above it too (npcFrame
//   with no cut), so you can see an NPC is above or below your floor;
// - one floor up or down across the underground (8 and below, and between 7 and 8), at their own tile, as
//   underground floors aren't shifted.
function npcViewFrame(n, v) {
  const oneFloor = v.z > 7 || v.cut >= v.z;
  const f = npcFrame(n, v.z, oneFloor ? 0 : v.cut);
  if (f || !oneFloor || Math.abs(n.p[2] - v.z) !== 1) return f;
  return [n.p[0], n.p[1]];
}
// Is NPC n on another floor than the one you're looking at, in a view that shows one floor? (Drawn faded.)
const npcElsewhere = (n, v) => n.p[2] !== v.z && (v.z > 7 || v.cut >= v.z);
// Where NPC n is drawn in view v: with popOut as above (npcViewFrame). Without it ("Creatures pop out" off in
// Settings, Ryndean 2026-12-03, for recordings "of the world as it would be seen above") only where the game would
// show it: on a floor that's drawn, and not under a roof or a floor above (covered); no faded NPCs from other floors.
// (Monsters: see visibleMonsters.)
function npcShownFrame(world, n, v, popOut) {
  if (popOut) return npcViewFrame(n, v);
  const f = npcFrame(n, v.z, v.cut);
  return f && !covered(world, f, n.p[2], v) ? f : null;
}

// Is something on surface floor nz, drawn at frame tile f, under a floor drawn above it (a roof, an upper floor)?
// Keys and monsters there are hidden, as the client hides what's under a roof; NPCs stay over everything.
// Floor zz is drawn (v.z - zz) tiles up-left, so its tile at frame f is (f + v.z - zz). User 2026-11-22: zoomed out
// with all layers, keys on floors 7 to 1 and floor-7 monsters showed on top of the roofs.
function covered(world, f, nz, v) {
  if (v.z > 7 || nz > 7) return false;
  for (let zz = v.cut; zz < nz; zz++) if (world.tile(f[0] + v.z - zz, f[1] + v.z - zz, zz)) return true;
  return false;
}

// Places the conversation window el (NpcTalk) next to NPC n on the map: right of its tile, or left when there's no
// room, its top level with the NPC's tile, kept inside the map. Hidden while the NPC is out of view or on a floor that
// isn't shown. v, ox, oy, s, W, H: the view as draw() has it (canvas pixels); el is in CSS pixels.
function placeTalk(el, n, v, ox, oy, s, W, H) {
  if (!el || !n) return;
  const f = npcViewFrame(n, v);
  const d = window.devicePixelRatio || 1;
  const x1 = (ox + f?.[0] * s) / d, x2 = x1 + s / d, y1 = (oy + f?.[1] * s) / d;
  const cw = W / d, ch = H / d;
  if (!f || x2 < 0 || x1 > cw || y1 + s / d < 0 || y1 > ch) { el.style.visibility = 'hidden'; return; }
  const win = el.firstChild, z = parseFloat(win.style.zoom) || 1;
  win.style.maxHeight = `${Math.max(120, Math.min(380, (ch - 8) / z))}px`; // at most the map's height
  const r = el.getBoundingClientRect(), gap = 8;
  let left = x2 + gap;
  if (left + r.width > cw - 4) left = x1 - gap - r.width;
  left = Math.max(4, Math.min(cw - r.width - 4, left));
  const top = Math.max(4, Math.min(ch - r.height - 4, y1)); // level with the tile: the name above stays clear
  el.style.visibility = 'visible';
  el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
}

// NPCs are drawn over everything (roofs too) from NPCS_FROM, with their names from NAMES_FROM. Zoomed out, their
// outfit keeps at least OUTFIT_MIN of its client size (in client pixels), so they stay findable like map pins.
// With "Creatures pop out" off (npcShownFrame): from SPRITES_FROM, as the monsters, at their real size.
const NPCS_FROM = 4, NAMES_FROM = 16, OUTFIT_MIN = 0.75;
// How visible an NPC on another floor is when zoomed in to one floor (see the NPC drawing).
const NPC_ELSEWHERE_ALPHA = 0.45;

// Where a house's renter stands (slice 17, user 2026-11-24: 'randomly also face them east or west, or put them in
// front of their front door facing away from the door ... maybe just 25% each'): in the house facing south, east or
// west on one of its free squares, or on the square outside its front door facing away from it (houses.json row:
// [name, [[x, y, z], ...] free squares, [x, y, z, direction] front door or null]). Random on every page load (user: 'On ctrl+f5 refresh shouldn't they move to a
// new random spot?'), then kept while the page is open.
// renter: { renter, outfit } from fetchHouseRenters.
// go: where a route to the renter ends, the square outside the front door. Routes never go into houses (walk.bin),
// and a spot deep inside one is too far from a walkable tile for the router (Ryndean 2026-12-09).
function housePose(row, { renter, outfit }) {
  const [house, spots, door] = row, pick = Math.floor(Math.random() * 4), go = door ? door.slice(0, 3) : null;
  if (pick === 3 && door) return { n: renter, o: outfit, house, p: door.slice(0, 3), dir: door[3], go };
  return { n: renter, o: outfit, house, p: spots[Math.floor(Math.random() * spots.length)], dir: [2, 1, 3, 2][pick], go };
}

// Zooming in to MAIN_FROM shows the floor you have set, "this floor only". Ctrl + wheel goes up or down from there;
// zooming back out brings the roofs back. (User 2026-11-22: it used to switch to the area's main level, Venore's
// streets on floor 6 in 7.1, but zooming in should keep the floor you chose.)
const MAIN_FROM = 32; // was 64; user 2026-11-13: one step earlier, to see into buildings sooner
// How close Go to, search results and "Show" route fly in (at least), and the closest zoom a route is fitted at.
const FLY_ZOOM = 64;

// The fly-to path (user 2026-11-25: "a frog jump", zoom out, across, zoom in, instead of panning at full zoom, which
// flickered and went black where the map wasn't loaded yet): van Wijk & Nuij's smooth zoom and pan (as d3's
// interpolateZoom), from centre (x0, y0) showing w0 tiles across to (x1, y1) showing w1. path(t), t 0..1, gives
// [x, y, w, u] (u: how far across, 0..1); path.S: the path's length (the duration scales with it).
const FLY_RHO = Math.SQRT2, FLY_MS = 900; // per unit of S; clamped in goTo
function flyPath(x0, y0, w0, x1, y1, w1) {
  const dx = x1 - x0, dy = y1 - y0, d2 = dx * dx + dy * dy, r2 = FLY_RHO * FLY_RHO;
  let path;
  if (d2 < 1e-6) {
    const S = Math.log(w1 / w0) / FLY_RHO;
    path = (t) => [x0 + t * dx, y0 + t * dy, w0 * Math.exp(FLY_RHO * t * S), t];
    path.S = Math.abs(S);
  } else {
    const d1 = Math.sqrt(d2);
    const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * d2) / (2 * w0 * r2 * d1), b1 = (w1 * w1 - w0 * w0 - r2 * r2 * d2) / (2 * w1 * r2 * d1);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
    const S = (r1 - r0) / FLY_RHO, ch = Math.cosh(r0);
    path = (t) => {
      const s = t * S, u = (w0 / (r2 * d1)) * (ch * Math.tanh(FLY_RHO * s + r0) - Math.sinh(r0));
      return [x0 + u * dx, y0 + u * dy, (w0 * ch) / Math.cosh(FLY_RHO * s + r0), u];
    };
    path.S = S;
  }
  return path;
}

// ---------- cinematic mode (engine/cinema.js) ----------
// A shot's scale on a canvas H pixels tall: screen pixels per tile.
const cineScale = (th, H) => Math.max(ZOOMS[0], Math.min(ZOOMS[ZOOMS.length - 1], H / th));
// The layer cut drawn: the shot's, but the roofs back while moving zoomed out (as the fly-to does).
const cineCut = (cam, s) => (cam.moving && s < MAIN_FROM ? 0 : cam.cut);
// The leap: the fly-to's frog jump, sized by the frame's height (flyPath takes widths).
function cineFly(aspect) {
  return (x0, y0, h0, x1, y1, h1) => {
    const p = flyPath(x0, y0, h0 * aspect, x1, y1, h1 * aspect);
    const f = (t) => { const [x, y, w, u] = p(t); return [x, y, w / aspect, u]; };
    f.S = p.S;
    return f;
  };
}
// The view the camera gives at time t on a W x H canvas: { cam, s, zoom, z, cut, x, y (floor z's frame), hw, hh
// (half the width and height in tiles) }.
function cineView(tl, t, W, H) {
  const cam = sampleCamera(tl, t), s = cineScale(cam.th, H), sh = frameShift(cam.z);
  return { cam, s, zoom: nearestZoom(s), z: cam.z, cut: cineCut(cam, s), x: cam.x + sh, y: cam.y + sh, hw: W / s / 2, hh: H / s / 2 };
}
// The sprite chunks that view draws, as [z, cx, cy, ts, cut] (none zoomed out, where only overview images show).
function cineChunks(world, cv) {
  if (cv.zoom < SPRITES_FROM) return [];
  const C = world.CHUNK, ts = cv.zoom > 16 ? 32 : 16, m = 1 / cv.s, out = [];
  for (let cy = Math.floor((cv.y - cv.hh - m) / C); cy <= Math.floor((cv.y + cv.hh + m) / C); cy++)
    for (let cx = Math.floor((cv.x - cv.hw - m) / C); cx <= Math.floor((cv.x + cv.hw + m) / C); cx++) out.push([cv.z, cx, cy, ts, cv.cut]);
  return out;
}
// The overview images that view draws, as [set, level, bx, by] (as draw() picks them).
function cineOverviews(world, cv) {
  const ov = world.map.overview, level = ov.levels.find((l) => l >= cv.zoom) ?? ov.levels[ov.levels.length - 1];
  const set = cv.z <= 7 ? 'surface' : String(cv.z), shift = cv.z <= 7 ? 7 - cv.z : 0, B = ov.px / level, out = [];
  for (let by = Math.floor((cv.y - cv.hh - shift) / B); by <= Math.floor((cv.y + cv.hh - shift) / B); by++)
    for (let bx = Math.floor((cv.x - cv.hw - shift) / B); bx <= Math.floor((cv.x + cv.hw - shift) / B); bx++) out.push([set, level, bx, by]);
  return out;
}
// The frame on the map while the cinematic panel is open: the largest box of the frame's shape in the part of the
// map you can see (right of the left panel), with a margin, in canvas pixels.
function guideRect(W, H, cover, aspect) {
  const m = Math.round(Math.min(W - cover, H) * 0.04), b = frameBox(W - cover - 2 * m, H - 2 * m, aspect);
  return { x: cover + m + b.x, y: m + b.y, w: b.w, h: b.h };
}
// How far ahead the playing film builds sprite chunks (seconds), and the step it looks at.
const CINE_AHEAD = 2.5, CINE_STEP = 0.1;
// Default seconds a floor change dissolves when the timeline doesn't say (roofs and sprites coming and going).
const CINE_FADE = 0.4;
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
// A shot's Blur at its strongest: the blur's radius (standard deviation) as a part of the frame's height.
const CINE_BLUR = 0.006;
// A floor a film's move passes is left out when less of the frame than this is mapped (see cineCover): a few
// patches of dark cave on black still read as a black frame.
const CINE_MIN_COVER = 0.08;
// How much of floor z is mapped in a frame th tiles tall, `aspect` wide, centred on (x, y) in floor 7's frame: 0..1,
// from the minimap images (1 px a tile, clear where nothing is), on a grid of at most 48 x 48 points; null while one
// of those images is still loading. Without minimap images (older map data), or when they can't be read: 1.
const miniAlpha = new WeakMap(); // minimap image -> its alpha channel
function cineCover(world, z, x, y, th, aspect) {
  if (!world.miniExists?.size) return 1;
  const S = world.map.minimap?.size || 256, sh = frameShift(z), w = th * aspect;
  const x0 = x + sh - w / 2, y0 = y + sh - th / 2, nx = Math.min(48, Math.ceil(w)), ny = Math.min(48, Math.ceil(th));
  let hit = 0;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const tx = Math.floor(x0 + ((i + 0.5) * w) / nx), ty = Math.floor(y0 + ((j + 0.5) * th) / ny);
      const mx = Math.floor(tx / S), my = Math.floor(ty / S);
      if (!world.miniExists.has(`${z}:${mx}:${my}`)) continue; // no image: nothing mapped there
      const img = world.minimap(z, mx, my);
      if (!img) return null;
      let a = miniAlpha.get(img);
      if (!a) {
        try {
          const c = document.createElement('canvas');
          c.width = c.height = S;
          const cx = c.getContext('2d', { willReadFrequently: true });
          cx.drawImage(img, 0, 0);
          const d = cx.getImageData(0, 0, S, S).data;
          a = new Uint8Array(S * S);
          for (let k = 0; k < a.length; k++) a[k] = d[k * 4 + 3];
        } catch { return 1; } // (an image from another site without CORS can't be read)
        miniAlpha.set(img, a);
      }
      if (a[(ty - my * S) * S + (tx - mx * S)]) hit++;
    }
  }
  return hit / (nx * ny);
}

// Where NPC n is drawn on the canvas: its outfit picture (x, y, w, h, scale) and its tile's centre.
// ox, oy: canvas position of tile (0, 0); s: screen pixels per tile; k: screen pixels per client pixel (0: the real
// size, without the OUTFIT_MIN floor).
function npcRect(n, f, ox, oy, s, k) {
  const sc = Math.max(s / 32, OUTFIT_MIN * k);
  const [w, h] = n.img ? [n.img[2], n.img[3]] : [32, 32];
  const cx = ox + (f[0] + 0.5) * s, cy = oy + (f[1] + 0.5) * s;
  // The outfit's own tile (its bottom-right 32x32 cell, shifted by the displacement) centred on the NPC's tile.
  return { x: Math.round(cx + (16 - w - n.d[0]) * sc), y: Math.round(cy + (16 - h - n.d[1]) * sc), w: Math.round(w * sc), h: Math.round(h * sc), sc, cx, cy };
}

// Where a player outfit po (World.playerOutfit) stands on tile f: as npcRect, but always one square per 32 sprite
// pixels (house renters, slice 17b; shop owners).
function playerRect(po, f, ox, oy, s) {
  const sc = s / 32, cx = ox + (f[0] + 0.5) * s, cy = oy + (f[1] + 0.5) * s;
  return { x: Math.round(cx + (16 - po.w - po.d[0]) * sc), y: Math.round(cy + (16 - po.h - po.d[1]) * sc), w: Math.round(po.w * sc), h: Math.round(po.h * sc), sc, cx, cy };
}

// Shops (user 2026-11-29): the owners to draw for view v, as the house renters (from NAMES_FROM, only on the floor
// you're on, not under a drawn roof), with their outfit's rect and the label's box above them: the shop's name and,
// with reviews (21b), a gold star and the average ("Heart's shop * 4.5"; the client font has no star, so it's drawn).
// [{ sh, f, po, r, label: { x, y, w, h, avg (text or null), starX, avgX } }] (x positions in font pixels from
// label.x); fs: the font scale.
function visibleShops(world, shops, v, left, top, right, bottom, ox, oy, s, fs) {
  if (!shops.length || !world.playerOutfits || v.zoom < NAMES_FROM) return [];
  const pz = monsterFloor(world, v, left, top, right, bottom), out = [];
  for (const sh of shops) {
    const f = monFrame(sh, v, pz, world);
    if (!f || f[0] < left - 2 || f[0] > right + 2 || f[1] < top - 2 || f[1] > bottom + 2) continue;
    const po = world.playerOutfit(sh.outfit, sh.dir);
    if (!po) continue;
    const avg = sh.rating?.n ? sh.rating.avg.toFixed(1) : null, nw = textWidth(world.font, sh.name);
    const starX = nw + 7, avgX = starX + SHOP_STAR + 3;
    const w = (avg ? avgX + textWidth(world.font, avg) : nw) * fs, r = playerRect(po, f, ox, oy, s);
    out.push({ sh, f, po, r, label: { x: Math.round(r.cx - w / 2), y: Math.round(Math.min(r.y, r.cy - 16 * r.sc) - 14 * fs), w, h: 14 * fs, avg, starX, avgX } });
  }
  return out;
}
const SHOP_LABEL_COLOR = '#f0c850'; // gold, so a shop stands out from the players' green names
const SHOP_STAR = 9; // the label's star, in font pixels
// A five-pointed star with its top-left corner at (x, y), d across, filled with the current fillStyle; a dark edge
// as the outlined font has.
function drawShopStar(ctx, x, y, d) {
  const cx = x + d / 2, cy = y + d / 2 + d * 0.05, ro = d / 2, ri = ro * 0.45;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? ri : ro;
    ctx.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a));
  }
  ctx.closePath();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#000000';
  ctx.stroke();
  ctx.fill();
}

// The NPCs to draw for view v (tile area left..bottom), back to front: [{ n, f: frame position }]. popOut: see
// npcShownFrame.
function visibleNpcs(world, v, left, top, right, bottom, popOut = true) {
  if (v.zoom < (popOut ? NPCS_FROM : SPRITES_FROM)) return [];
  const out = [];
  for (const n of world.npcs) {
    const f = npcShownFrame(world, n, v, popOut);
    if (f && f[0] >= left - 3 && f[0] <= right + 3 && f[1] >= top - 3 && f[1] <= bottom + 3) out.push({ n, f });
  }
  return out.sort((a, b) => a.f[1] - b.f[1] || a.f[0] - b.f[0]);
}

// Locked doors: what unlocking works on. A key opens every door with its number; a door without a known number
// is unlocked on its own. The state: { all: open every locked door (the tick), open: [unit, ...] }.
const doorUnit = (d) => (d.key ? `k${d.key}` : `p${d.p.join(',')}`);
const doorOpen = (st, d) => st.all || st.open.includes(doorUnit(d));
// Key icons on locked doors from this zoom.
const KEYS_FROM = 16;
// The locked doors to draw for view v: [{ d, f: frame position }] (placed like NPCs, see npcFrame).
function visibleDoors(world, v, left, top, right, bottom) {
  if (v.zoom < KEYS_FROM || !world.doors) return [];
  const out = [];
  for (const d of world.doors) {
    const f = npcFrame(d, v.z, v.cut);
    if (f && f[0] >= left - 1 && f[0] <= right + 1 && f[1] >= top - 1 && f[1] <= bottom + 1 && !covered(world, f, d.p[2], v)) out.push({ d, f });
  }
  return out;
}

// How visible the route is on floor z when looking at floor vz (5b): 1 on this floor. Seen from the surface, the
// other surface floors (0-7) at 0.55, as before. Underground floors, and everything seen from underground: up to
// 2 floors away, 0.55 and 0.3; further away not drawn.
const ROUTE_FADE = [1, 0.55, 0.3];
// User 2026-11-15: better without ("maybe that feature is just not worth it"): false = the route only on the floor you're
// looking at, no see-through band (5c) and no lines/dots on other floors (5b). true brings both back.
const ROUTE_OTHER_FLOORS = false;
// User 2026-11-21: the quest route (a guide's segment, 13e) does show on other floors, dashed (the Route panel's route not).
// User 2026-11-15: on the surface or above it, the route on every surface floor (0-7) always shows, the parts on
// other floors than yours dashed, at this alpha (also behind you; underground parts don't show).
// User 2026-11-23 (Steel Helmet quest): overlapping dashes on other floors read as solid lines. Other floors are now
// sparse short dots, thinner, in a paler gold than this floor's line, at 0.55 instead of 0.8.
const ROUTE_SURFACE_ALPHA = 0.55;
const ROUTE_OTHER_COLOR = '#e8dca0';
const ROUTE_OTHER_DASH = [1.5, 6]; // times k (client pixels)
const ROUTE_OTHER_WIDTH = 1.5; // times k
function routeAlpha(z, vz) {
  if (z === vz) return 1;
  if (z <= 7 && vz <= 7) return ROUTE_FADE[1];
  return ROUTE_FADE[Math.abs(z - vz)] || 0;
}

// See-through along the route (5c): where the route is on another floor (up to 2 floors away), that floor is drawn
// over this one in a band along the path, so the floor you're on looks see-through there. The band is full for
// SEE_BAND tiles from the path and then fades out to SEE_EDGE (very faint, user: "a bit more but very faded").
// Floors further away are fainter (SEE_FLOOR_ALPHA by distance).
const SEE_BAND = 3, SEE_EDGE = 7, SEE_FADE = 0.4;
// Around the route on the floor you're looking at, nothing shows through (user: the main path on the main floor must
// always be the most visible): clear within SEE_CLEAR tiles, back to full at SEE_CLEAR_EDGE.
const SEE_CLEAR = 1, SEE_CLEAR_EDGE = 3;
const clearAlpha = (d) => (d <= SEE_CLEAR ? 1 : d >= SEE_CLEAR_EDGE ? 0 : 1 - (d - SEE_CLEAR) / (SEE_CLEAR_EDGE - SEE_CLEAR));
const SEE_FLOOR_ALPHA = [0, 0.8, 0.5];
const SEE_CHANGES = 2; // floor changes ahead that show through
const seeAlpha = (d) => (d <= SEE_BAND ? 1 : d >= SEE_EDGE ? 0 : SEE_FADE * (1 - (d - SEE_BAND) / (SEE_EDGE - SEE_BAND)));

// The mask grid of a draw: one cell per tile of the view (plus a margin).
function seeGrid({ left, top, right, bottom }) {
  const x0 = Math.floor(left) - 1, y0 = Math.floor(top) - 1;
  return { x0, y0, w: Math.ceil(right) + 2 - x0, h: Math.ceil(bottom) + 2 - y0 };
}

// Adds alpha(distance) around tile (x, y) to cells (keeping the highest value), up to distance r.
function spread(cells, gr, x, y, r, alpha) {
  if (x < gr.x0 - r || x >= gr.x0 + gr.w + r || y < gr.y0 - r || y >= gr.y0 + gr.h + r) return false;
  let any = false;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const cx = x + dx - gr.x0, cy = y + dy - gr.y0;
    if (cx < 0 || cy < 0 || cx >= gr.w || cy >= gr.h) continue;
    const a = alpha(Math.hypot(dx, dy));
    if (a > cells[cy * gr.w + cx]) { cells[cy * gr.w + cx] = a; any = true; }
  }
  return any;
}

// Draws floor z over the map in a band around `tiles` ([[x, y, ...]] on floor z), see-through as SEE_BAND /
// SEE_EDGE say, at SEE_FLOOR_ALPHA for its distance; `keep` (cells, or null): where this floor stays clear.
// g: { ox, oy, s, W, H, left, top, right, bottom, C, ts } of the current draw; offRef: a ref for the scratch canvases.
function seeBand(ctx, world, v, z, tiles, keep, g, budget, offRef) {
  const { ox, oy, s, W, H, left, top, right, bottom, C, ts } = g;
  offRef.current ||= { off: document.createElement('canvas'), mask: document.createElement('canvas') };
  const { off, mask } = offRef.current;
  if (off.width !== W || off.height !== H) { off.width = W; off.height = H; }
  const octx = off.getContext('2d'), mctx = mask.getContext('2d');
  const gr = seeGrid(g);
  // Floors 0-7 seen from the surface sit one tile up-left per floor higher (as the client draws them).
  const d = v.z <= 7 && z <= 7 ? v.z - z : 0;
  const cells = new Float32Array(gr.w * gr.h);
  let any = false;
  const seen = new Set();
  for (const [x0, y0] of tiles) {
    const x = x0 - d, y = y0 - d, k = `${x},${y}`;
    if (seen.has(k)) continue;
    seen.add(k);
    if (spread(cells, gr, x, y, SEE_EDGE, seeAlpha)) any = true;
  }
  if (!any) return;
  mask.width = gr.w; mask.height = gr.h;
  const img = mctx.createImageData(gr.w, gr.h);
  for (let i = 0; i < cells.length; i++) img.data[i * 4 + 3] = Math.round(cells[i] * (keep ? 1 - keep[i] : 1) * 255);
  mctx.putImageData(img, 0, 0);
  // That floor on its own, then cut to the band.
  octx.globalCompositeOperation = 'source-over';
  octx.clearRect(0, 0, W, H);
  octx.imageSmoothingEnabled = s < ts || s % ts !== 0;
  for (let cy = Math.floor((top + d) / C); cy <= Math.floor((bottom + d) / C); cy++) {
    for (let cx = Math.floor((left + d) / C); cx <= Math.floor((right + d) / C); cx++) {
      const c = world.chunkCanvas(z, cx, cy, 'floor', ts, budget);
      if (c) drawCell(octx, c, ox + (cx * C - d) * s, oy + (cy * C - d) * s, C * s);
    }
  }
  octx.globalCompositeOperation = 'destination-in';
  octx.imageSmoothingEnabled = true; // a soft edge between tile cells
  octx.drawImage(mask, ox + gr.x0 * s, oy + gr.y0 * s, gr.w * s, gr.h * s); // cell centres on tile centres
  octx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = SEE_FLOOR_ALPHA[Math.min(2, Math.abs(z - v.z))];
  ctx.drawImage(off, 0, 0);
  ctx.globalAlpha = 1;
}

// Only the way ahead (user): a stretch on another floor shows (see-through and its route line) only when the route
// has already been on floor vz before it, so you see where you're going, not where you came from; and only up to
// SEE_CHANGES floor changes after leaving this floor (down, down again: shown; back up after that: not yet). Back on
// this floor, the count starts again. { ahead: per path entry 1 = this floor or ahead, onRoute: the route is on vz }
function routeAhead(rp, vz) {
  const ahead = new Uint8Array(rp.length);
  let been = false, changes = 0;
  for (let i = 0; i < rp.length; i++) {
    const z = rp[i][2];
    if (z === vz) { been = true; changes = 0; ahead[i] = 1; continue; }
    if (i > 0 && z !== rp[i - 1][2]) changes++;
    ahead[i] = been && changes <= SEE_CHANGES ? 1 : 0;
  }
  return { ahead, onRoute: been };
}

// See-through along the route (5c): the floors ahead on the route, in a band along it.
function seeThrough(ctx, world, v, rp, g, budget, offRef) {
  const floors = new Map(); // floor -> route tiles on it
  const { ahead } = routeAhead(rp, v.z);
  for (let i = 0; i < rp.length; i++) {
    const e = rp[i], z = e[2], dz = Math.abs(z - v.z);
    if (!dz || !ahead[i] || dz > 2) continue;
    // A floor above that is already drawn (the surface with its upper floors, below the layer cut) needs nothing.
    if (z < v.z && v.z <= 7 && z >= v.cut) continue;
    if (!floors.has(z)) floors.set(z, []);
    floors.get(z).push(e);
  }
  if (!floors.size) return;
  // How much to keep this floor clear, per cell: near its own part of the route (see SEE_CLEAR).
  const gr = seeGrid(g), keep = new Float32Array(gr.w * gr.h);
  for (const [x, y, z] of rp) if (z === v.z) spread(keep, gr, x, y, SEE_CLEAR_EDGE, clearAlpha);
  // Farthest floor first, so the nearer one lies on top where both show.
  for (const [z, tiles] of [...floors].sort((a, b) => Math.abs(b[0] - v.z) - Math.abs(a[0] - v.z))) {
    seeBand(ctx, world, v, z, tiles, keep, g, budget, offRef);
  }
}

// Hover preview (5d): the floor a hole, stairs, ladder or other floor change leads to, around where you land, in the
// same see-through way. The hovered tile itself stays clear, so you still see what you point at.
// link: [x, y, z, tx, ty, tz, kind].
function seePreview(ctx, world, v, link, g, budget, offRef) {
  const gr = seeGrid(g), keep = new Float32Array(gr.w * gr.h);
  spread(keep, gr, link[0], link[1], 1, (d) => (d < 0.5 ? 1 : d >= 1 ? 0 : 1 - (d - 0.5) / 0.5));
  seeBand(ctx, world, v, link[5], [[link[3], link[4]]], keep, g, budget, offRef);
}

// A small arrow on a floor change, up or down (user: so you see whether you're going up or down), centred on
// (x, y), `size` screen pixels high, in `color` with a black outline (k: screen pixels per client pixel).
const FLOOR_UP = '#ffa000', FLOOR_DOWN = '#3080ff';
function drawArrow(ctx, x, y, size, up, k) {
  const h = size / 2, w = size * 0.42, sy = up ? 1 : -1;
  const pts = [[0, -h], [w, -h * 0.05], [w * 0.42, -h * 0.05], [w * 0.42, h], [-w * 0.42, h], [-w * 0.42, -h * 0.05], [-w, -h * 0.05]];
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i ? ctx.lineTo(x + px, y + py * sy) : ctx.moveTo(x + px, y + py * sy)));
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#000'; ctx.lineWidth = 2 * k; ctx.stroke();
  ctx.fillStyle = up ? FLOOR_UP : FLOOR_DOWN; ctx.fill();
}

// The asterisk on a floor change that only exists while someone stands on a pressure plate (user 2026-11-29).
function drawStar(ctx, x, y, size, k) {
  ctx.save();
  ctx.font = `bold ${Math.round(size * 0.9)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.strokeStyle = '#000'; ctx.lineWidth = 3 * k; ctx.strokeText('*', x, y + size * 0.15);
  ctx.fillStyle = '#e8c040'; ctx.fillText('*', x, y + size * 0.15);
  ctx.restore();
}

// Monsters (6b): from MONSTERS_FROM, only the ones on the floor you are on, on the surface too (unlike NPCs, which
// show from every surface floor drawn). User 2026-11-15: at Darashia's minotaurs you couldn't tell which floor a
// monster was on; this replaces the earlier "dragons on floor 6 above Edron must show": go up a floor, or search for
// them (searchedMonsters shows every floor). Zoomed out, the monsters of one kind spawning
// close together are one marker with a count ("3x"); from MONSTERS_SPLIT each one stands on its own tile, spread
// over its spawn's radius from the centre outwards (the server picks random tiles in the radius; this is a stand-in).
// "The floor you are on" is the top floor drawn: on the surface Ctrl + wheel puts layers back (floors above, drawn
// shifted up-left) without changing v.z, and then the monsters of that top layer show (user 2026-11-15: stairs
// worked, the wheel didn't). With all layers (cut 0, the zoomed-out overview) it stays the view's own floor.
const MONSTERS_FROM = 16, MONSTERS_SPLIT = 64;
function monsterFloor(world, v, left, top, right, bottom) {
  if (v.z > 7 || !v.cut || v.cut >= v.z) return v.z;
  const above = world.layersIn(v.z, Math.floor(left), Math.floor(top), Math.floor(right), Math.floor(bottom));
  return above.find((zz) => zz >= v.cut) ?? v.z;
}
const monFrame = (m, v, mz, world) => {
  const f = m.p[2] === mz ? npcFrame(m, v.z, v.cut) : null;
  return f && !covered(world, f, mz, v) ? f : null;
};
// Where a spawn's monsters stand, in order: the first on its home tile, the others in a formation running
// anti-clockwise around it, starting on its east side (east, north-east, north, ...), ring by ring, as the
// game places them (user 2026-11-25).
const SPIRAL = (() => {
  const out = [];
  for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) out.push([dx, dy]);
  const ring = ([dx, dy]) => Math.max(Math.abs(dx), Math.abs(dy));
  const turn = ([dx, dy]) => (Math.atan2(-dy, dx) + 2 * Math.PI) % (2 * Math.PI); // 0 east, anti-clockwise (y grows south)
  return out.sort((a, b) => ring(a) - ring(b) || turn(a) - turn(b));
})();
// A spawn point's spots: the SPIRAL offsets within its radius where a monster can stand (world.monsterCanStand:
// walkable, not a protection zone), so the formation goes around walls, water and temples (Ryndean 2026-12-03:
// spread out, monsters stood in walls and in the Plains of Havoc temple). The whole formation if none of them is;
// null while the walk data loads. Kept per spawn point once known.
const spotsOf = new WeakMap();
function spawnSpots(world, sp) {
  if (spotsOf.has(sp)) return spotsOf.get(sp);
  const all = SPIRAL.filter(([dx, dy]) => Math.max(Math.abs(dx), Math.abs(dy)) <= sp.radius);
  const [x, y, z] = sp.p, can = all.map(([dx, dy]) => world.monsterCanStand(x + dx, y + dy, z));
  if (can.includes(null)) return null;
  const ok = all.filter((_, i) => can[i]), spots = ok.length ? ok : all;
  spotsOf.set(sp, spots);
  return spots;
}

// Spawn timers (Settings, Ryndean, 2026-11-29): the spawn time from the map's spawn file, how long a killed monster
// takes to come back, drawn above the monsters in seconds, as in the file ("600s"; Ryndean prefers seconds). One
// label per marker zoomed out (a marker joining spawn points with different times shows both: "500-750s"), and
// zoomed in one per spawn point, above its formation (so it doesn't cover the spawn's own monsters).
const SPAWN_TIME_COLOR = '#9fd3ff';
const spawnTimeText = (time) => (!time ? '' : time[0] === time[1] ? `${time[0]}s` : `${time[0]}-${time[1]}s`);
// Labels and markers (Settings, asked for by a player through Ryndean, 2026-12-03, for recordings of the map): one
// switch for what the map draws over the game world, with town names, NPC names, creatures popping out (npcShownFrame,
// visibleMonsters), shops, spawn amounts ("3x") and spawn timers under it. Each is on unless turned off, kept in the
// browser ('0' when off). Turning the switch off hides them all and keeps the choices under it for when it's back on.
const keptOn = (key) => { try { return localStorage.getItem(key) !== '0'; } catch { return true; } };
const keepOn = (key, on) => { try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* private mode */ } };
// Where the label goes: centred above the outfit, as an NPC's name.
const labelTop = (r, fs) => Math.round(Math.min(r.y, r.cy - 16 * r.sc) - 14 * fs);
// Zoomed in, the tile (offset from the spawn's home tile) whose monster the label goes over: the formation's top row,
// centred on it.
function labelSpot(spots, amount) {
  const used = spots.slice(0, Math.max(1, Math.min(amount, spots.length)));
  const top = Math.min(...used.map(([, dy]) => dy)), row = used.filter(([, dy]) => dy === top).map(([dx]) => dx);
  return [(Math.min(...row) + Math.max(...row)) / 2, top];
}

// Monsters on the surface floors below the one you're on, down to the ground floor (7): drawn faded, unless a floor
// drawn above them covers them (user 2026-11-25: going up a floor, the ground floor's monsters disappeared).
const monBelow = (m, v, world) => {
  const nz = m.p[2];
  if (v.z >= 7 || nz <= v.z || nz > 7) return null;
  const f = npcFrame(m, v.z, 0);
  return f && !covered(world, f, nz, v) ? f : null;
};

// The monsters to draw for view v, back to front: [{ kind, f: [x, y], count, group, below, time, lf }] (below: on a
// floor under yours, drawn faded, behind the others; time: [shortest, longest] spawn time for its label, or null;
// lf: where the label goes, if not over f). Without popOut ("Creatures pop out" off, see npcShownFrame) each monster
// stands on its own tile at every zoom, as from MONSTERS_SPLIT, instead of one marker for several; the drawing then
// gives them their real size and doesn't fade the ones below (they're seen where no floor covers them).
function visibleMonsters(world, v, left, top, right, bottom, popOut = true) {
  if (v.zoom < MONSTERS_FROM || !world.monMarkers) return [];
  const out = [], inView = (x, y, m) => x >= left - m && x <= right + m && y >= top - m && y <= bottom + m;
  const mz = monsterFloor(world, v, left, top, right, bottom);
  const place = (m) => {
    const f = monFrame(m, v, mz, world);
    if (f) return { f, below: false };
    const fb = monBelow(m, v, world);
    return fb ? { f: fb, below: true } : null;
  };
  if (v.zoom < MONSTERS_SPLIT && popOut) {
    for (const mk of world.monMarkers) {
      const at = place(mk);
      if (at && inView(at.f[0], at.f[1], 3)) out.push({ kind: mk.kind, f: at.f, count: mk.count, group: mk.group, below: at.below, time: mk.time });
    }
  } else {
    for (const sp of world.spawnPoints) {
      const d = v.z <= 7 && sp.p[2] <= 7 ? sp.p[2] - v.z : 0; // surface floors are drawn shifted (npcFrame)
      if (!inView(sp.p[0] + d, sp.p[1] + d, sp.radius + 3)) continue;
      const spots = spawnSpots(world, sp);
      if (!spots) continue;
      const [lx, ly] = labelSpot(spots, sp.amount);
      // Each monster placed on its own: one under a roof or a floor drawn above it is hidden, as a marker there
      // (Ryndean 2026-12-03: a ghoul at 32813,32264,7 stood on top of the temple's upper floor). The spawn time
      // goes with the first one that shows.
      let time = sp.time ? [sp.time, sp.time] : null;
      for (let i = 0; i < sp.amount; i++) {
        const [dx, dy] = spots[i % spots.length], at = place({ p: [sp.p[0] + dx, sp.p[1] + dy, sp.p[2]] });
        if (!at) continue;
        out.push({ kind: sp.kind, f: at.f, count: 1, group: sp.group, below: at.below, time, lf: [at.f[0] - dx + lx, at.f[1] - dy + ly] });
        time = null;
      }
    }
  }
  return out.sort((a, b) => b.below - a.below || a.f[1] - b.f[1] || a.f[0] - b.f[0]);
}

// Monster search (6d): every monster of the searched kind, on every floor and at every zoom, drawn bigger with a
// gold ring, so they stand out; the ones on other floors fainter. Markers as at zoom 16-32 (with "3x"), split per
// tile from MONSTERS_SPLIT as usual. [{ kind, p: [x, y, z], f: frame position, count, group, here, time, lf }]
const SEARCH_SCALE = 1.5, SEARCH_OTHER_FLOOR = 0.55;
function searchedMonsters(world, v, kind, left, top, right, bottom) {
  if (kind == null || !world.monMarkers) return [];
  const fr = (x, y, z) => (v.z <= 7 && z <= 7 ? [x - (v.z - z), y - (v.z - z)] : [x, y]);
  const out = [], m = 4;
  const add = (x, y, z, count, group, time, lp) => {
    const f = fr(x, y, z), lf = lp ? fr(...lp, z) : null;
    if (f[0] >= left - m && f[0] <= right + m && f[1] >= top - m && f[1] <= bottom + m) out.push({ kind, p: [x, y, z], f, count, group, here: z === v.z, time, lf });
  };
  if (v.zoom < MONSTERS_SPLIT) {
    for (const mk of world.monMarkers) if (mk.kind === kind) add(mk.p[0], mk.p[1], mk.p[2], mk.count, mk.group, mk.time);
  } else {
    for (const sp of world.spawnPoints) {
      if (sp.kind !== kind) continue;
      const spots = spawnSpots(world, sp);
      if (!spots) continue;
      const [lx, ly] = labelSpot(spots, sp.amount);
      for (let i = 0; i < sp.amount; i++) {
        const [dx, dy] = spots[i % spots.length];
        add(sp.p[0] + dx, sp.p[1] + dy, sp.p[2], 1, sp.group, i === 0 && sp.time ? [sp.time, sp.time] : null, [sp.p[0] + lx, sp.p[1] + ly]);
      }
    }
  }
  // Other floors first, this floor on top; back to front.
  return out.sort((a, b) => a.here - b.here || a.f[1] - b.f[1] || a.f[0] - b.f[0]);
}
// Where a searched monster is drawn: its outfit (x, y, w, h) at SEARCH_SCALE (at least 60 % of its game size), and
// its ring.
function searchedRect(kd, f, ox, oy, s, k) {
  const sc = Math.max((s / 32) * SEARCH_SCALE, 0.6 * k); // zoomed far out: 60 % of the game size, so they don't crowd
  const [w0, h0] = [kd.img[2], kd.img[3]];
  const cx = ox + (f[0] + 0.5) * s, cy = oy + (f[1] + 0.5) * s;
  return { x: Math.round(cx + (16 - w0 - kd.d[0]) * sc), y: Math.round(cy + (16 - h0 - kd.d[1]) * sc), w: Math.round(w0 * sc), h: Math.round(h0 * sc), sc, cx, cy, r: Math.max(10 * k, 18 * sc) };
}

// A Reward step's ring (13i; it was the old quest chests' ring): centre and radius on the canvas.
const questRing = (f, ox, oy, s, k) => ({ cx: ox + (f[0] + 0.5) * s, cy: oy + (f[1] + 0.5) * s, r: Math.max(9 * k, s * 0.55) });
// Reward chests (user 2026-12-05, back from slice 10): every quest's Reward steps as a chest in a gold ring, the
// quest's name above, from CHESTS_FROM, where their floor is shown (as NPCs, npcFrame). A click opens the quest.
// A chest the open quest's step markers already draw (same spot) is left to them.
const CHESTS_FROM = 16;
function visibleQuestChests(world, v, left, top, right, bottom, marks) {
  if (v.zoom < CHESTS_FROM || !world.questChests) return [];
  const taken = new Set((marks || []).map((m) => m.pos.join(',')));
  const out = [];
  for (const c of world.questChests().chests) {
    if (taken.has(c.p.join(','))) continue;
    const f = npcFrame(c, v.z, v.cut);
    if (f && f[0] >= left - 2 && f[0] <= right + 2 && f[1] >= top - 2 && f[1] <= bottom + 2) out.push({ c, f });
  }
  return out;
}

// The guide's step markers (13d-2), from zoom STEPS_FROM: a circle over the step's tile; the step you're on larger.
const STEPS_FROM = 4;
const stepRing = (f, ox, oy, s, k, state) => ({
  cx: ox + (f[0] + 0.5) * s, cy: oy + (f[1] + 0.5) * s, r: Math.max((state === 'cur' ? 10 : 8) * k, s * (state === 'cur' ? 0.6 : 0.45)),
});

// The character's settings before the user changes them (user, 2026-11-13).
// levitate / parcels: may routes climb and drop with exani hur up/down or 3 parcels (slice 11; off by default).

const CHAR_DEFAULT = { level: 8, haste: 'none', boh: false, levitate: false, parcels: false };

// The layer cut for a view opened at a zoom: zoomed in on the surface, that floor only (see MAIN_FROM).
const withCut = (v) => ({ ...v, cut: v.zoom >= MAIN_FROM && v.z <= 7 ? v.z : 0 });

// Minimap: at the top of the side panel, where the client has it, in place of the compass rose. Size in client
// pixels (inside its 1px border). Like the client's, it shows the map's floor only, one automap colour per tile
// (minimap/ in the map data), and follows the map's zoom: at zoom 32 it has 1 client pixel per tile (the client's
// own minimap scale), and further out it stops once the whole world fits.
const MINI_W = 158, MINI_H = 158;
const MINI_PER_TILE = 32; // map zoom (screen pixels per tile) for 1 client pixel per tile on the minimap

// Draws the minimap: the floor shown on the map, centred on the map's centre (but not past the world's edge), and
// the map's view as a white frame. Returns where it drew the world ({ ox, oy, sm }: canvas origin and canvas
// pixels per tile), for clicks and drags on it.
function drawMini(mc, world, v, s, box) {
  const k = Math.max(1, Math.round(window.devicePixelRatio || 1));
  const ctx = mc.getContext('2d'), W = mc.width, H = mc.height, b = world.bounds;
  const bw = b.x2 + 1 - b.x1, bh = b.y2 + 1 - b.y1;
  const sm = Math.max((s * k) / MINI_PER_TILE, Math.min(W / bw, H / bh));
  const centre = (len, lo, hi, c) => (hi - lo <= len ? (lo + hi) / 2 : Math.max(lo + len / 2, Math.min(hi - len / 2, c)));
  const cx = centre(W / sm, b.x1, b.x2 + 1, v.x), cy = centre(H / sm, b.y1, b.y2 + 1, v.y);
  const ox = Math.round(W / 2 - cx * sm), oy = Math.round(H / 2 - cy * sm);
  const left = -ox / sm, top = -oy / sm, right = left + W / sm, bottom = top + H / sm;

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  // The floor's automap colours, 1 px per tile in each image: sharp squares when zoomed in, smoothed when shrunk.
  const S = world.map.minimap?.size || 256; // tiles per image
  ctx.imageSmoothingEnabled = sm < 1;
  for (let my = Math.floor(top / S); my <= Math.floor(bottom / S); my++) {
    for (let mx = Math.floor(left / S); mx <= Math.floor(right / S); mx++) {
      const img = world.minimap(v.z, mx, my);
      if (img) ctx.drawImage(img, ox + mx * S * sm, oy + my * S * sm, S * sm, S * sm);
    }
  }
  // The map's view.
  if (box) {
    const x1 = Math.round(ox + box.left * sm), y1 = Math.round(oy + box.top * sm);
    const x2 = Math.round(ox + box.right * sm), y2 = Math.round(oy + box.bottom * sm);
    ctx.lineWidth = k;
    ctx.strokeStyle = '#ffffff';
    ctx.strokeRect(x1 + k / 2, y1 + k / 2, Math.max(k, x2 - x1 - k), Math.max(k, y2 - y1 - k));
  }
  return { ox, oy, sm };
}

// supabaseUrl + supabaseKey (the public key, as for the house planner): the quest database (slice 13b).
// MapView (Ryndean, 2026-12-01, for his overlay, which draws its tactics over the map):
// - onView(view) is called after every draw that moved the map, with where the map is, in CSS pixels of the canvas:
//   { x, y, z, s, ox, oy, w, h }. x, y: the centre in tiles (fractional), z: the floor shown, s: pixels per tile,
//   ox, oy: where tile (0, 0) is, so tile (tx, ty) covers ox + tx * s to ox + (tx + 1) * s; w, h: the canvas size.
//   Things on other surface floors are drawn shifted (npcFrame); the view is in floor z's tiles.
// - api: a ref (useRef) the map fills with { goTo({ x, y, z }, { zoom }), exiva([x, y, z]), clearExiva(), floor(dz),
//   zoom(steps) }; exiva() with no tile casts at the centre, as right-click "Exiva here" does; floor(-1) is a floor up
//   and zoom(1) a step in, as the panel's buttons do. For a page that hides the panel and has its own buttons.
//   Also blocksProjectile(x, y, z): does something on that tile stop missiles and area spells (the dat flag
//   BLOCK_PROJECTILE)? null while its chunk is still loading (the call starts the load); undefined when the map data
//   has no such flags at all (converted before BLOCK_PROJECTILE was kept) or isn't loaded yet.
//   isProtectionZone(x, y, z): is the tile a protection zone (area spells hurt no one there)? null while loading,
//   undefined when the map data has no pz.bin (converted before 2026-12-01).
//   openQuest(name) and openNpc(name): open that quest (its panel, flying to it) or NPC (its window, at its spot), as
//   a click in the quest list or on the NPC does; the name in any case, and a quest's with or without a leading "The".
//   false when the map has no such quest or NPC. For a page that links to the map (Ryndean's overlay wiki).
//   For drawing players over the map as the map draws them: outfitImage([looktype, head, body, legs, feet], dir)
//   resolves to { url (PNG data URL), w, h, dx, dy } (dir 0 north, 1 east, 2 south, 3 west; null for an unknown
//   looktype; placed as playerRect does), and textImage(text, color) gives { url, w, h } in the client's font.
//   labels() / setLabels(patch): the Labels and markers settings, { labels, townNames, npcNames, popOut, shops,
//   spawnAmounts, spawnTimes, questHints, doorKeys } (labels is the switch over the rest), for a page around the map
//   (Ryndean's overlay settings menu); a change is kept as when ticked in Settings.
// - onTileClick(tile, event): a click on the map (not a drag), with the tile { x, y, z } under it (in floor z's tiles,
//   as onView). Returning true takes the click: the map then does nothing else with it (no NPC window, no exiva
//   answer). For placing things on the map; dragging and zooming stay the map's.
export default function TibiaMap({ dataUrl: fixedUrl, maps = MAPS, defaultMap = DEFAULT_MAP, height = '80vh', syncUrl = true, supabaseUrl, supabaseKey, onView, api, onTileClick }) {
  // The map version (15a): switched in the panel, unless a single dataUrl is given.
  const [mapId, setMapId] = useState(() => (fixedUrl ? null : startMap(maps, defaultMap, syncUrl)));
  const dataUrl = fixedUrl || maps.find((m) => m.id === mapId)?.url || maps[0].url;
  // This map's version label and, with exactly two versions, the other one (15d: "different on this map").
  const mapLabel = fixedUrl ? null : maps.find((m) => m.id === mapId)?.label || null;
  const otherLabel = mapLabel && maps.length === 2 ? maps.find((m) => m.label !== mapLabel).label : null;
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  // The quest panel floats over the map's left side (user 2026-11-25: opening it pushed the map right, a jump).
  // coverPx: how many canvas pixels of the map's left side it covers (0 when closed, or under the map on phones).
  const leftRef = useRef(null);
  const coverPx = () => {
    const el = leftRef.current, c = canvasRef.current;
    if (!el || !c || getComputedStyle(el).position !== 'absolute') return 0;
    const cr = c.getBoundingClientRect();
    return Math.max(0, el.getBoundingClientRect().right - cr.left) * (c.width / cr.width);
  };
  const miniRef = useRef(null); // the minimap canvas
  const mini = useRef(null); // where the minimap drew the world last: { ox, oy, sm }
  const worldRef = useRef(null);
  // x, y = centre in tiles (fractional); z; zoom = target step; cut = top layer drawn (floors above it are left out, 0 = all)
  // (the return from the editors' Discord login lost the place in the URL: put it back first, slice 13c)
  const view = useRef(null);
  if (!view.current) { if (syncUrl) restoreLoginHash(); view.current = withCut({ ...START, ...(syncUrl && readHash()) }); }
  const anim = useRef({ s: view.current.zoom, anchor: null }); // shown scale (animates to view.zoom)
  const frame = useRef(0);
  const viewBox = useRef(null); // the tile area on screen, from the last draw
  // MapView: draw() reads the callback from a ref (it is made once), and tells it only when the view changed.
  const onViewRef = useRef(onView);
  onViewRef.current = onView;
  const onTileClickRef = useRef(onTileClick);
  onTileClickRef.current = onTileClick;
  const lastView = useRef('');
  const selected = useRef(null); // the NPC whose window is open (drawn with a frame)
  // The NPC whose conversation window is open next to it on the map (NpcTalk), and that window's element,
  // which draw() moves along with the NPC.
  const [talkNpc, setTalkNpc] = useState(null);
  const talkRef = useRef(null), talkEl = useRef(null);
  const selectedDoor = useRef(null); // the locked door whose window is open (drawn with a frame)
  const selectedQuest = useRef(null); // the quest chest whose window is open (drawn with a white ring)
  const selectedShop = useRef(null); // the shop whose window is open (its name drawn white)
  const shopsRef = useRef([]); // the shops on this map version (engine/shops.js), with the outfit to draw
  const [shop, setShop] = useState(null);
  const selectedMon = useRef(null); // the monster window's { kind | 'all', group } (its spawn drawn with frames)
  const offRef = useRef(null); // scratch canvases for the see-through along the route
  const hoverLink = useRef(null); // the floor change under the mouse (no route planned): [x, y, z, tx, ty, tz, kind]
  const [npc, setNpc] = useState(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);
  const [hover, setHover] = useState(null);
  const [ui, setUi] = useState({ z: view.current.z, zoom: view.current.zoom, cut: 0 });
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [active, setActive] = useState(0); // highlighted search result
  const [item, setItem] = useState(null); // the item whose window is open: { id, fluid }
  const [door, setDoor] = useState(null); // the locked door whose window is open
  const [mon, setMon] = useState(null); // the monster window: { kind | 'all', group }
  const [questSel, setQuestSel] = useState(null); // the quest window: a quest chest
  const monSearch = useRef(null); // the searched monster kind (6d), or null
  // Back (6c): where you were before each jump (search result, item to seller, boat trip): the view and the open
  // windows. The Back button and the browser's back key return there.
  const backStack = useRef([]);
  const restoreBackRef = useRef(null); // restoreBack, for the popstate listener
  const [backCount, setBackCount] = useState(0);
  const itemRef = useRef(null);
  itemRef.current = item;
  // The town window (best place to sell, user 2026-12-05): a town place { n, k: 'town', p }, or null.
  const [town, setTown] = useState(null);
  const townRef = useRef(null);
  townRef.current = town;
  // The town names drawn last frame, { t, x, y, w, h } in canvas pixels, so a click on one opens its window.
  const drawnTowns = useRef([]);
  // Item ids the editors marked "Not loot" (24b, database step 36): left out of the town windows.
  const [notLoot, setNotLootState] = useState(() => new Set());
  // Unlocked doors (see doorUnit), remembered in this browser (a convenience; it works without storage too).
  const [doors, setDoorsState] = useState(() => {
    try { const d = JSON.parse(window.localStorage.getItem('tm-doors') || '{}'); return { all: !!d.all, open: Array.isArray(d.open) ? d.open : [] }; }
    catch { return { all: false, open: [] }; }
  });
  const doorsRef = useRef(doors);
  doorsRef.current = doors;
  // Tiles editors marked passable in the database (14a, a Set of 'x,y,z' for this map): locked doors there aren't.
  const [tileFixes, setTileFixesState] = useState(() => new Set());
  const fixesRef = useRef(tileFixes);
  fixesRef.current = tileFixes;
  // Blocked tiles editors marked walkable in the database (14b, a Set of 'x,y,z' for this map): routes walk over them.
  const [walkFixes, setWalkFixesState] = useState(() => new Set());
  const walkFixesRef = useRef(walkFixes);
  walkFixesRef.current = walkFixes;
  // What the router is told about doors: the unlocked ones and the editors' passable and walkable tiles.
  const routeDoors = () => ({ ...doorsRef.current, free: [...fixesRef.current], walk: [...walkFixesRef.current] });
  // ... and for a quest leg: also the doors its Key steps unlocked so far (13l).
  const legDoors = (l) => { const d = routeDoors(); return { ...d, open: [...d.open, ...l.open] }; };
  // The route: { open, from, to: { label, pos: [x,y,z] }, result: { routes: [{ name, path, steps, gold }] } | { error },
  // pick: which of the routes is shown (fastest / cheapest), busy }.
  const [route, setRoute] = useState({ open: false, from: null, stops: [], to: null, result: null, pick: 0, busy: false });
  const routePath = useRef(null); // the shown route's tiles, for drawing: [[x, y, z, how, ...]]
  const router = useRef(null); // the route finder (a web worker, made on first use)
  // The character for run times: level, haste ('none' | 'haste' | 'strong'), boots of haste. Default (user): level 8,
  // no haste, no boots of haste. Changes are remembered in this browser (a convenience; it works without storage too).
  const [char, setCharState] = useState(() => {
    try { return { ...CHAR_DEFAULT, ...JSON.parse(window.localStorage.getItem('tm-char') || '{}') }; }
    catch { return { ...CHAR_DEFAULT }; }
  });
  const charRef = useRef(char);
  const setChar = (c) => {
    charRef.current = c;
    setCharState(c);
    try { window.localStorage.setItem('tm-char', JSON.stringify(c)); } catch { /* storage blocked: fine */ }
  };
  // The pressure plate box (user 2026-11-29): hovering a plate, or what it opens, tells which plate and where, and
  // goes there. { p (the plate entry), onPlate, x, y (CSS px in the map) }. It stays while the mouse is on it.
  const [plateTip, setPlateTip] = useState(null);
  const plateTipRef = useRef(null);
  plateTipRef.current = plateTip;
  const plateTipHold = useRef(false), plateTipTimer = useRef(0);
  const plateTipAt = (e, t) => {
    const p = t && showQuestHintsRef.current && worldRef.current?.plateAt?.(t.x, t.y, t.z); // (not with Quest hints off)
    if (p) {
      clearTimeout(plateTipTimer.current); plateTipTimer.current = 0;
      const onPlate = (p.lever ? [p.lever] : p.plates).some((q) => q[0] === t.x && q[1] === t.y && q[2] === t.z);
      if (plateTipRef.current?.p !== p || plateTipRef.current.onPlate !== onPlate) {
        const r = wrapRef.current.getBoundingClientRect();
        setPlateTip({ p, onPlate, x: e.clientX - r.left, y: e.clientY - r.top });
      }
    } else if (plateTipRef.current && !plateTipTimer.current) {
      // A moment to reach the box with the mouse.
      plateTipTimer.current = setTimeout(() => { plateTipTimer.current = 0; if (!plateTipHold.current) setPlateTip(null); }, 500);
    }
  };
  const [menu, setMenu] = useState(null); // the right-click menu: { x, y (CSS px in the map), tile: [x,y,z], adding }
  const [helpOpen, setHelpOpen] = useState(false); // the help tour popup (user 2026-12-05), the ? next to Settings
  const [settingsOpen, setSettingsOpen] = useState(false); // the Settings popup (user 2026-11-24): the map version
  // Refresh tiles shown or not (Settings, user 2026-11-24), kept in the browser; draw() reads the ref.
  const [showRefresh, setShowRefreshState] = useState(() => { try { return localStorage.getItem('tm-show-refresh') === '1'; } catch { return false; } });
  const showRefreshRef = useRef(showRefresh);
  showRefreshRef.current = showRefresh;
  // Players in houses (Settings, slice 17): each house's renter shown in the house in their outfit (Supabase, filled
  // daily by Ryndean's server from the Project Fibula API, 17c). The setting is kept in the browser; draw() reads
  // housePlayers: [{ n: renter, o: outfit or null, p: [x, y, z], dir, house }].
  const [showHouses, setShowHousesState] = useState(() => { try { return localStorage.getItem('tm-show-houses') === '1'; } catch { return false; } });
  const setShowHouses = (on) => { try { localStorage.setItem('tm-show-houses', on ? '1' : '0'); } catch { /* private mode */ } setShowHousesState(on); };
  const housePlayers = useRef([]);
  const [houseNote, setHouseNote] = useState(null); // why there are none (no house list on this map, database not reachable)
  const setShowRefresh = (on) => { try { localStorage.setItem('tm-show-refresh', on ? '1' : '0'); } catch { /* private mode */ } setShowRefreshState(on); };
  // Labels and markers (Settings, see keptOn): the switch and the settings under it. draw() reads the refs, on when
  // the switch and the setting's own tick both are. Spawn timers (Ryndean, 2026-11-29): each spawn's spawn time above
  // its monsters.
  const [showLabels, setShowLabelsState] = useState(() => keptOn('tm-show-labels'));
  const setShowLabels = (on) => { keepOn('tm-show-labels', on); setShowLabelsState(on); };
  // Folded open or closed with the button on its row (user 2026-12-03): closed by default, not kept.
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [showTownNames, setShowTownNamesState] = useState(() => keptOn('tm-show-town-names'));
  const setShowTownNames = (on) => { keepOn('tm-show-town-names', on); setShowTownNamesState(on); };
  const [showNpcNames, setShowNpcNamesState] = useState(() => keptOn('tm-show-npc-names'));
  const setShowNpcNames = (on) => { keepOn('tm-show-npc-names', on); setShowNpcNamesState(on); };
  const [creaturesPopOut, setCreaturesPopOutState] = useState(() => keptOn('tm-creatures-pop-out'));
  const setCreaturesPopOut = (on) => { keepOn('tm-creatures-pop-out', on); setCreaturesPopOutState(on); };
  const [showShops, setShowShopsState] = useState(() => keptOn('tm-show-shops'));
  const setShowShops = (on) => { keepOn('tm-show-shops', on); setShowShopsState(on); };
  const [showSpawnAmounts, setShowSpawnAmountsState] = useState(() => keptOn('tm-show-spawn-amounts'));
  const setShowSpawnAmounts = (on) => { keepOn('tm-show-spawn-amounts', on); setShowSpawnAmountsState(on); };
  const [showSpawnTimes, setShowSpawnTimesState] = useState(() => keptOn('tm-show-spawn-times'));
  const setShowSpawnTimes = (on) => { keepOn('tm-show-spawn-times', on); setShowSpawnTimesState(on); };
  // Quest hints and door keys (Ryndean, 2026-12-04, for recordings too): the pressure plates' and levers' rings and
  // arrows and the picks on hidden mud holes; the keys over locked doors.
  const [showQuestHints, setShowQuestHintsState] = useState(() => keptOn('tm-show-quest-hints'));
  const setShowQuestHints = (on) => { keepOn('tm-show-quest-hints', on); setShowQuestHintsState(on); };
  const [showDoorKeys, setShowDoorKeysState] = useState(() => keptOn('tm-show-door-keys'));
  const setShowDoorKeys = (on) => { keepOn('tm-show-door-keys', on); setShowDoorKeysState(on); };
  const showTownNamesRef = useRef(false), showNpcNamesRef = useRef(false), creaturesPopOutRef = useRef(false);
  const showShopsRef = useRef(false), showSpawnAmountsRef = useRef(false), showSpawnTimesRef = useRef(false);
  const showQuestHintsRef = useRef(false), showDoorKeysRef = useRef(false);
  showTownNamesRef.current = showLabels && showTownNames;
  showNpcNamesRef.current = showLabels && showNpcNames;
  creaturesPopOutRef.current = showLabels && creaturesPopOut;
  showShopsRef.current = showLabels && showShops;
  showSpawnAmountsRef.current = showLabels && showSpawnAmounts;
  showSpawnTimesRef.current = showLabels && showSpawnTimes;
  showQuestHintsRef.current = showLabels && showQuestHints;
  showDoorKeysRef.current = showLabels && showDoorKeys;
  const [locName, setLocName] = useState(''); // the name being typed for "Add location here"
  // The quest panel left of the map (13f-0; the list from 13b, the slice 12 checklist in development): open until
  // closed, remembered in the browser.
  const [questsOpen, setQuestsOpenState] = useState(() => { try { return localStorage.getItem('tm-quests-open') === '1'; } catch { return false; } });
  // The spellbook (slice 22b) uses the same left panel: Quests and Spells are never open together (user 2026-11-30).
  const [spellsOpen, setSpellsOpenState] = useState(() => { try { return localStorage.getItem('tm-spells-open') === '1' && localStorage.getItem('tm-quests-open') !== '1'; } catch { return false; } });
  const setSpellsOpen = (n) => {
    try { localStorage.setItem('tm-spells-open', n ? '1' : '0'); } catch { /* private mode */ }
    setSpellsOpenState(n);
  };
  // Cinematic mode (Ryndean 2026-12-04, for film makers; engine/cinema.js): its panel in the same left panel (closed
  // on load), the shot list kept in the browser, and the stage while a film plays (cine, see playCinema). Turned on
  // in Settings (Ryndean 2026-12-05: "put the entire mode under settings"), off by default and kept in the browser;
  // while it's on, a Cinema tab next to Quests and Spells folds its panel out again.
  const [cinemaOpen, setCinemaOpen] = useState(false);
  const [cinemaOn, setCinemaOnState] = useState(() => { try { return localStorage.getItem('tm-cinema-on') === '1'; } catch { return false; } });
  const [cinema, setCinemaState] = useState(loadCinema);
  const setCinema = (c) => setCinemaState((o) => { const n = typeof c === 'function' ? c(o) : c; saveCinema(n); return n; });
  const [staged, setStaged] = useState(false); // the stage is up (the map alone, full window or screen)
  const [cineBusy, setCineBusy] = useState(null); // what it's loading before it plays, or null
  const cine = useRef(null);
  // draw() reads the frame's shape and the shots from here while the panel is open (null otherwise).
  const cineGuide = useRef(null);
  cineGuide.current = cinemaOpen && !staged ? { aspect: frameAspect(cinema.frame), shots: cinema.shots } : null;
  const setQuestsOpen = (fn) => setQuestsOpenState((o) => {
    const n = typeof fn === 'function' ? fn(o) : fn;
    try { localStorage.setItem('tm-quests-open', n ? '1' : '0'); } catch { /* private mode */ }
    if (n) { setSpellsOpen(false); setCinemaOpen(false); }
    return n;
  });
  const openSpells = () => { setQuestsOpen(false); setCinemaOpen(false); setSpellsOpen(true); };
  const openCinema = () => { setQuestsOpen(false); setSpellsOpen(false); setCinemaOpen(true); };
  // Turned on, its panel opens; off, it closes.
  const setCinemaOn = (on) => {
    try { localStorage.setItem('tm-cinema-on', on ? '1' : '0'); } catch { /* private mode */ }
    setCinemaOnState(on);
    if (on) openCinema(); else setCinemaOpen(false);
  };
  const [done, setDoneState] = useState(questsDone); // quests ticked Done (user 2026-11-24), kept in the browser
  const toggleDone = (q) => setDoneState((s) => { const n = new Set(s), k = questDoneKey(q); if (n.has(k)) n.delete(k); else n.add(k); saveQuestsDone(n); return n; });
  // Character profiles (user 2026-11-28): each keeps its own done quests, step progress and bring list.
  // charDo(fn, ...args): one of engine/chars.js's changes, then everything read again for the current profile.
  const [charList, setCharList] = useState(chars.readChars);
  const charDo = (fn, ...args) => { setCharList(fn(...args)); setDoneState(questsDone()); setProgressState({}); redraw(); };
  // The quest database's settings, and the editors' Discord login (13c): { user, editor } (editor: may edit quests).
  const dbCfg = useMemo(() => questDbConfig({ url: supabaseUrl, key: supabaseKey }), [supabaseUrl, supabaseKey]);
  const [login, setLogin] = useState({ user: null, editor: false });
  useEffect(() => watchLogin(dbCfg, (user) => {
    setLogin((l) => (l.user?.id === user?.id ? l : { user, editor: false }));
    if (user) isEditor(dbCfg).then((editor) => setLogin((l) => (l.user?.id === user.id ? { user, editor } : l)));
  }), [dbCfg]);
  const [, setQuestRev] = useState(0); // bumped when a quest is saved (the world's quests changed in place)
  // Saves an editor's changes to quest q's database row; the map uses the stored row straight away.
  const saveDbQuest = async (q, changes) => {
    const row = await saveQuest(dbCfg, q.db.id, changes);
    Object.assign(q.db, row);
    q.n = row.name;
    worldRef.current?.filterQuests(); // (its "came in" version may hide it on this map version now, 15b; the open window stays)
    setQuestRev((r) => r + 1);
    redraw();
  };
  // Deletes quest q with its guide for everyone (the edit form's "Delete quest"), then back to the quest list.
  const deleteDbQuest = async (q) => {
    const id = q.db.id;
    await deleteQuest(dbCfg, id);
    if (guideQ === q) { setEditStep(null); setGuideQ(null); }
    setGuides(({ [id]: _gone, ...rest }) => rest);
    worldRef.current?.dropQuest(q);
    selectQuest(null);
    setQuestRev((r) => r + 1);
  };
  // The guides (13d): segments and steps per quest, fetched when needed: { [quest id]: { guide, error } }.
  // guideQ: the last opened quest that's in the database, the one editors add steps to; it stays when the quest
  // window closes, so an editor can click an NPC and add a talk step to it.
  const [guides, setGuides] = useState({});
  const [guideQ, setGuideQ] = useState(null);
  const guide = guideQ ? { quest: guideQ, guide: guides[guideQ.db.id]?.guide ?? null, error: guides[guideQ.db.id]?.error ?? null } : null;
  const [editStep, setEditStep] = useState(null); // the step whose form is open (editors)
  // The reward chests on the map follow the guides as read or edited since the map loaded.
  useEffect(() => {
    const world = worldRef.current;
    if (!world?.setQuestRewards) return;
    let changed = false;
    for (const g of Object.values(guides)) if (g.guide && !g.guide.missing && world.setQuestRewards(g.guide)) changed = true;
    if (changed) redraw();
  }, [guides]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadGuide = useCallback(async (q) => {
    if (!dbCfg || !q?.db) return null;
    const id = q.db.id;
    try {
      const data = await qg.fetchGuide(dbCfg, id);
      setGuides((all) => ({ ...all, [id]: { guide: data, error: null } }));
      return data;
    } catch (e) {
      setGuides((all) => ({ ...all, [id]: { guide: all[id]?.guide ?? null, error: e.message || String(e) } }));
      return null;
    }
  }, [dbCfg]);
  // Where you are in each guide (kept in the browser): { [quest id]: step id | 'done' | null }.
  const [progress, setProgressState] = useState({});
  const atOf = (qid) => (qid in progress ? progress[qid] : qg.progressOf(qid));
  const setAt = (qid, stepId) => { qg.setProgress(qid, stepId); setProgressState((p) => ({ ...p, [qid]: stepId })); };
  // An editor's change to the guide, then the guide again; a quest with steps is checked when all its steps are.
  const editGuide = async (fn) => {
    const g = guide;
    if (!g?.guide) return null;
    const out = await fn(g.guide);
    const data = await loadGuide(g.quest);
    // (deleting the last step leaves it not checked: nothing has been gone through)
    if (data && (data.steps.length || g.guide.steps.length)) {
      const status = data.steps.length && data.steps.every((t) => t.checked) ? 'checked' : 'not checked';
      if (status !== g.quest.db.status) await saveDbQuest(g.quest, { status }).catch(() => {});
    }
    return out;
  };
  const guideEd = login.editor && guide?.guide ? { // (without database step 3 the panel says so and offers nothing)
    addNote: (segId) => editGuide((gd) => qg.addStep(dbCfg, gd, { kind: 'note' }, segId)).then((t) => t && setEditStep(t.id)),
    saveStep: (id, c) => editGuide(() => qg.updateStep(dbCfg, id, c)),
    // "Add next step" in a step's form: saves that step, adds a note step below it and opens the new one's form.
    addAfter: async (id, c) => {
      await qg.updateStep(dbCfg, id, c);
      const t = await editGuide((gd) => qg.addStepAfter(dbCfg, gd, id, { kind: 'note' }));
      if (t) setEditStep(t.id);
    },
    deleteStep: (id) => editGuide(() => qg.deleteStep(dbCfg, id)),
    moveStep: (id, segId, beforeId) => editGuide((gd) => qg.moveStep(dbCfg, gd, id, segId, beforeId)),
    addSegment: () => editGuide((gd) => qg.addSegment(dbCfg, gd)),
    renameSegment: (id, name) => editGuide(() => qg.renameSegment(dbCfg, id, name)),
    deleteSegment: (id) => editGuide(() => qg.deleteSegment(dbCfg, id)),
    saveBring: (id, bring) => editGuide(() => qg.saveBring(dbCfg, id, bring)),
    // Map versions (15d): a part only on one map, and "different on this map" for a step.
    setSegmentMap: (id, v) => editGuide(() => qg.setSegmentMap(dbCfg, id, v)),
    splitStep: async (id) => {
      const t = await editGuide((gd) => qg.splitStep(dbCfg, gd, id, mapLabel, otherLabel));
      if (t) setEditStep(t.id);
    },
  } : null;
  // The top item on a tile that isn't ground (a Reward step's chest, box or corpse), or null.
  const topItemAt = ([x, y, z]) => {
    const world = worldRef.current, items = world?.tile(x, y, z)?.items || [];
    for (let i = items.length - 1; i >= 0; i--) if (!world.defs[items[i].id]?.f?.GROUND) return items[i].id;
    return null;
  };
  // Adds a step to the guide's quest (right-click "Add step here", NPC "Add talk step") and opens its form in the
  // quest window.
  const addGuideStep = async (fields) => {
    const q = guide?.quest;
    try {
      const t = await editGuide((gd) => qg.addStep(dbCfg, gd, fields));
      if (selectedQuest.current?.quest !== q) selectQuest({ quest: q });
      if (t) setEditStep(t.id);
    } catch (e) { setLocNote(`Could not add the step: ${e.message || e}`); }
  };
  // Opening a quest that's in the database makes it the guide's quest and loads its guide (another quest's step
  // form closes).
  const questSelQ = questSel?.quest;
  useEffect(() => {
    if (!questSelQ?.db || questSelQ === guideQ) return;
    setEditStep(null); setGuideQ(questSelQ); loadGuide(questSelQ);
  }, [questSelQ]); // eslint-disable-line react-hooks/exhaustive-deps
  const moveEditStep = (p) => {
    const id = editStep;
    editGuide(() => qg.updateStep(dbCfg, id, { x: p[0], y: p[1], z: p[2] })).catch((e) => setLocNote(`Could not move the step: ${e.message || e}`));
  };
  // The guide on the map (13d-2): the open quest (user 2026-11-24: for everyone, "I'm on this quest" is gone). Its current
  // segment's steps get numbered markers (stepMarks, drawn by draw()).
  const markQ = ready && questSelQ?.db ? questSelQ : null;
  // (as it is on this map version: other versions' parts and steps left out, 15d)
  const markGuide = markQ ? qg.forMap(worldRef.current, guides[markQ.db.id]?.guide) : null;
  useEffect(() => {
    if (markQ && !guides[markQ.db.id]) loadGuide(markQ);
  }, [markQ, guides, loadGuide]);
  const questNpcs = useRef(new Set()); // the NPCs in the guide's Talk steps (lower case): a click opens the conversation
  const stepMarks = useRef(null); // { quest, marks: [{ step, n, pos, state: 'cur' | 'done' | 'todo' }] }
  const markAt = markQ ? atOf(markQ.db.id) : null;
  // The segment on the map: the one you're on, unless you clicked a step of another one (user 2026-11-22: only
  // ticking every step before it showed a later part's route). Ticking a step goes back to the one you're on.
  const [viewSeg, setViewSeg] = useState(null); // { q: quest db id, seg }
  const markSeg = (() => {
    const steps = markGuide?.steps;
    if (!markQ || !steps?.length) return null;
    if (viewSeg?.q === markQ.db.id && steps.some((t) => t.segment_id === viewSeg.seg)) return viewSeg.seg;
    return steps[Math.min(qg.currentIndex(markGuide, markAt), steps.length - 1)].segment_id;
  })();
  useEffect(() => {
    const world = worldRef.current;
    stepMarks.current = null;
    if (markQ && markGuide?.steps.length && world) {
      const steps = markGuide.steps, cur = qg.currentIndex(markGuide, markAt);
      const seg = markSeg;
      const marks = [];
      steps.forEach((t, i) => {
        const pos = t.segment_id === seg && qg.stepPos(world, t);
        if (pos) marks.push({ step: t, n: i + 1, pos, state: i === cur ? 'cur' : i < cur ? 'done' : 'todo' });
      });
      stepMarks.current = { quest: markQ, marks };
    }
    questNpcs.current = new Set((markQ && markGuide?.steps || []).filter((t) => t.kind === 'talk' && t.npc).map((t) => t.npc.toLowerCase()));
    redraw();
  }, [markQ, markGuide, markAt, markSeg]); // eslint-disable-line react-hooks/exhaustive-deps
  const [locNote, setLocNote] = useState(null); // a failed save, shown under the search
  // Named locations (the user's own, dev only): add or remove a name on a square through the dev server, then search
  // them right away.
  const saveLocation = async (change) => {
    try {
      const res = await fetch('/__custom-places', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change) });
      const list = await res.json();
      if (!res.ok || !Array.isArray(list)) throw new Error(list?.error || res.status);
      worldRef.current?.setCustomPlaces(list);
      if (query) setResults(worldRef.current.search(query));
      setLocNote(null);
    } catch (e) { setLocNote(`Could not save the location: ${e.message || e}`); }
  };
  // The editors' passable tiles (14a) for this map: the World hides those locked doors, routes go through them.
  const applyFixes = (free) => {
    const world = worldRef.current;
    if (!world) return;
    world.setTileFixes(free);
    fixesRef.current = free;
    setTileFixesState(free);
    if (selectedDoor.current && free.has(selectedDoor.current.p.join(','))) { selectedDoor.current = null; setDoor(null); }
    world.doorsChanged();
    redraw();
  };
  // An editor marks a tile passable (on) or takes the mark away; the map changes once the database has it.
  const markPassable = async (tile, on) => {
    const world = worldRef.current;
    try {
      await setTileFix(dbCfg, world.mapName, tile, 'passable', on);
      const free = new Set(fixesRef.current), k = tile.join(',');
      if (on) free.add(k); else free.delete(k);
      applyFixes(free);
      setLocNote(null);
    } catch (e) { setLocNote(`Could not save the tile fix: ${e.message || e}`); }
  };
  // An editor marks a blocked tile walkable (on) or takes the mark away (14b); routes use it once the database has it.
  const markWalkable = async (tile, on) => {
    const world = worldRef.current;
    try {
      await setTileFix(dbCfg, world.mapName, tile, 'walkable', on);
      const walk = new Set(walkFixesRef.current), k = tile.join(',');
      if (on) walk.add(k); else walk.delete(k);
      walkFixesRef.current = walk;
      setWalkFixesState(walk);
      redraw();
      setLocNote(null);
    } catch (e) { setLocNote(`Could not save the tile fix: ${e.message || e}`); }
  };
  // The "Not loot" items (24b): everyone reads them once; the item ids are the same on every map version.
  useEffect(() => {
    if (dbCfg) fetchNotLoot(dbCfg).then(setNotLootState).catch(() => { /* step 36 not run: every loot item shows */ });
  }, [dbCfg]);
  // An editor marks an item "Not loot" (on) or takes the mark away; the lists change once the database has it.
  const markNotLoot = async (id, on) => {
    try {
      await setNotLoot(dbCfg, id, on);
      setNotLootState((cur) => { const n = new Set(cur); if (on) n.add(id); else n.delete(id); return n; });
      setLocNote(null);
    } catch (e) { setLocNote(`Could not save Not loot: ${e.message || e}`); }
  };
  const flight = useRef(null); // a fly-to in progress: { fx, fy, tx, ty, t0, dur }
  // Exiva (right-click "Exiva here"): the casts, [{ p: [x, y, z], ans: { band, dir } or null }]. The last one may still
  // wait for its answer (its zones are drawn; clicking a zone or picking in the Exiva box answers it). The answered
  // ones together leave only where the person can be (exivaOverlap, drawn as a mask; made again when they change).
  const exiva = useRef([]);
  const exivaMask = useRef(null);
  const [exivas, setExivas] = useState([]);
  const [exivaNext, setExivaNext] = useState([]); // slice 2: the best stops to exiva from next (exivaSuggest)
  const setExiva = (list) => {
    const answered = list.filter((r) => r.ans);
    exiva.current = list;
    // Slice 3: only tiles someone can stand on count (world.exivaLand, made once the walk data is loaded).
    const w = worldRef.current;
    exivaMask.current = answered.length && w ? exivaOverlap(w.bounds, answered, 2, w.exivaLand || null) : null;
    // Once every cast is answered: where to cast next (the boat and carpet stops; links.json is loaded with the map).
    const passages = worldRef.current?.links?.passages;
    // Ranked with the rides from where you cast last (slice 3).
    const stops = passages ? exivaStops(passages) : [];
    setExivaNext(answered.length && answered.length === list.length && passages
      ? exivaSuggest(exivaMask.current, stops, 3, exivaRides(passages, stops, list[list.length - 1].p)) : []);
    setExivas(list);
    redraw();
  };
  const clearExiva = () => setExiva([]);
  // MapView's api (see the props): filled again on every render, so it always calls the current functions.
  useEffect(() => {
    if (!api) return undefined;
    api.current = {
      goTo: (p, opts) => jump(p, opts),
      exiva: (tile) => {
        const v = view.current;
        startExiva(tile || [Math.floor(v.x), Math.floor(v.y), v.z]);
      },
      clearExiva,
      floor: (dz) => setFloor(view.current.z + dz),
      zoom: (steps) => zoomBy(steps),
      blocksProjectile: (x, y, z) => {
        const w = worldRef.current;
        if (!w?.defs) return undefined;
        w.hasProjectileFlags ??= Object.values(w.defs).some((d) => d?.f?.BLOCK_PROJECTILE);
        if (!w.hasProjectileFlags) return undefined;
        if (!w.chunkReady(z, Math.floor(x / w.CHUNK), Math.floor(y / w.CHUNK))) return null;
        return !!w.tile(x, y, z)?.items.some((it) => w.defs[it.id]?.f?.BLOCK_PROJECTILE);
      },
      isProtectionZone: (x, y, z) => worldRef.current?.protectionAt(x, y, z),
      openQuest: (name) => {
        const bare = (s) => String(s || '').trim().toLowerCase().replace(/^the /, '');
        const key = bare(name);
        const q = worldRef.current?.quests?.find((x) => bare(x.n) === key);
        if (!q) return false;
        goToQuest(q);
        return true;
      },
      openNpc: (name) => {
        const key = String(name || '').trim().toLowerCase();
        const n = worldRef.current?.npcs?.find((x) => x.n.toLowerCase() === key);
        if (!n) return false;
        jump({ x: n.p[0], y: n.p[1], z: n.p[2] });
        selectNpc(n);
        return true;
      },
      outfitImage: async (outfit, dir = 2) => {
        const w = worldRef.current;
        if (!w) return null;
        await w.loadPlayerOutfits();
        const po = w.playerOutfit(outfit, dir);
        return po ? { url: po.canvas.toDataURL(), w: po.w, h: po.h, dx: po.d[0], dy: po.d[1] } : null;
      },
      textImage: (text, color = '#ffffff') => {
        const font = worldRef.current?.font;
        if (!font) return null;
        const c = document.createElement('canvas');
        c.width = Math.max(1, textWidth(font, text));
        c.height = font.cellH;
        drawText(c.getContext('2d'), font, text, 0, 0, color);
        return { url: c.toDataURL(), w: c.width, h: c.height };
      },
      labels: () => ({
        labels: showLabels, townNames: showTownNames, npcNames: showNpcNames, popOut: creaturesPopOut,
        shops: showShops, spawnAmounts: showSpawnAmounts, spawnTimes: showSpawnTimes,
        questHints: showQuestHints, doorKeys: showDoorKeys,
      }),
      setLabels: (patch = {}) => {
        const set = {
          labels: setShowLabels, townNames: setShowTownNames, npcNames: setShowNpcNames, popOut: setCreaturesPopOut,
          shops: setShowShops, spawnAmounts: setShowSpawnAmounts, spawnTimes: setShowSpawnTimes,
          questHints: setShowQuestHints, doorKeys: setShowDoorKeys,
        };
        for (const [k, on] of Object.entries(patch)) set[k]?.(!!on);
      },
    };
    return () => { api.current = null; };
  });
  // A new cast at tile [x, y, z] (one still waiting for its answer is replaced), zoomed out so its "to the" squares
  // and a bit of "far" fit.
  const startExiva = (tile) => {
    // The walk data (7 MB, also used by routes): loaded with the first cast, then the land cells are worked out once
    // and the overlap made again.
    const w = worldRef.current;
    if (w && !w.exivaLand) w.loadWalk().then((walk) => { w.exivaLand ||= exivaLand(walk, w.CHUNK, exivaGrid(w.bounds)); setExiva(exiva.current); }).catch(() => {});
    setExiva([...exiva.current.filter((r) => r.ans), { p: tile, ans: null }]);
    const c = canvasRef.current, room = Math.min(c.width - coverPx(), c.height) * 0.95;
    const zoom = [...ZOOMS].reverse().find((zz) => 230 * zz <= room) ?? ZOOMS[0];
    goTo({ x: tile[0], y: tile[1], z: tile[2] }, { zoom: Math.min(zoom, view.current.zoom) });
  };
  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  const uiScale = Math.max(1, Math.round(dpr)); // whole screen pixels per client pixel in the side panel

  // ---------- drawing ----------
  const draw = useCallback(() => {
    frame.current = 0;
    const world = worldRef.current, canvas = canvasRef.current;
    if (!world?.map || !canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height, v = view.current, a = anim.current;
    let more = false;

    // Cinematic mode playing (see playCinema): the camera from the film's timeline (held on its start while the way
    // loads). clean: the map only, none of the map's own markers and lines (routes, keys, exiva, hover, ...).
    const cp = cine.current, clean = !!cp;
    let cv = null;
    if (cp) {
      const t = cp.t0 == null ? 0 : (performance.now() - cp.t0) / 1000;
      cv = cineView(cp.tl, t, W, H);
      a.s = cv.s; a.anchor = null;
      v.zoom = cv.zoom; v.z = cv.z; v.cut = cv.cut; v.x = cv.x; v.y = cv.y;
      if (cp.t0 != null && !cv.cam.done) more = true;
      if (cp.t0 != null) {
        // Build ahead: the chunks of the next seconds kept fresh in the cache (latest first, so the soonest are the
        // most recent and the ones already shown go first), and the soonest missing one built (one a frame; draw
        // itself builds none while it plays, so a frame never waits on more than one). Built before it's in
        // the frame: no fade-in.
        const seen = new Set(), now0 = cineChunks(world, cv).map((c) => c.join());
        let next = null;
        // (The chunks drawn before it played that are needed again later: older still, but kept before what's shown.)
        for (const e of cp.plan) if (e.pre && e.last > t + CINE_AHEAD) world.chunkCanvas(e.c[0], e.c[1], e.c[2], 'above', e.c[3], { n: 0 }, e.c[4]);
        for (let i = Math.round(CINE_AHEAD / CINE_STEP); i >= 0; i--) {
          for (const c of cineChunks(world, i ? cineView(cp.tl, t + i * CINE_STEP, W, H) : cv)) {
            const key = c.join();
            if (seen.has(key)) continue;
            seen.add(key);
            if (world.chunkCanvas(c[0], c[1], c[2], 'above', c[3], { n: 0 }, c[4])) continue;
            const inp = world.chunkInputs(c[0], c[1], c[2], 'above', c[4]); // (none there, or still loading: not this one)
            if (inp.any && inp.ready) next = c;
          }
        }
        if (next) {
          const c = world.chunkCanvas(next[0], next[1], next[2], 'above', next[3], { n: 1 }, next[4]);
          if (c && !now0.includes(next.join())) chunkShown.set(c, 0);
          more = true;
        }
        // The overview images a second ahead, so they're decoded when they come into the frame.
        for (const dt of [1, 0.5]) for (const o of cineOverviews(world, cineView(cp.tl, t + dt, W, H))) world.overview(...o);
      }
    }

    // Fly-to (search results, quests, travel): the frog jump (flyPath). While flying, zoom is the step nearest the
    // shown scale, so every layer draws what fits the scale shown (not the target's full detail across the map).
    const fl = flight.current;
    if (fl) {
      const t = Math.min(1, (performance.now() - fl.t0) / fl.dur), e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      if (t < 1) {
        const [x, y, w, u] = fl.path(e), past = u >= 0.5;
        a.s = Math.max(ZOOMS[0], Math.min(ZOOMS[ZOOMS.length - 1], W / w));
        v.z = past ? fl.z1 : fl.z0;
        v.x = past ? x : x - fl.d; v.y = past ? y : y - fl.d;
        v.zoom = ZOOMS.reduce((b, zz) => (Math.abs(Math.log(zz / a.s)) < Math.abs(Math.log(b / a.s)) ? zz : b));
        v.cut = v.zoom >= MAIN_FROM ? (past ? fl.cut1 : fl.cut0) : 0;
        more = true;
      } else {
        const [x, y] = fl.path(1);
        v.z = fl.z1; v.x = x; v.y = y; v.zoom = a.s = fl.s1; v.cut = fl.cut1;
        flight.current = null;
      }
    }

    // Flying light (user 2026-11-25: "make it more fuzzy, to make it smooth"): while the frog jump is in the air only
    // the map is drawn: no new sprite chunks (the overview images, scaled, stand in), no monsters, names or renters.
    // They come back on the frame it lands.
    const flying = !!flight.current;
    // In the air: build the sprite chunks where it lands, at most one new one a frame (one takes 20-60 ms), so they
    // are ready when it lands and fade in (below) instead of popping in after.
    // A chunk whose data is still loading gives null without using the budget: it's tried again next frame.
    if (flying && fl.pre && performance.now() - fl.t0 > 60) {
      const pb = { n: 1 };
      fl.pre.cells = fl.pre.cells.filter(([cx, cy]) => pb.over || !world.chunkCanvas(fl.z1, cx, cy, 'above', fl.pre.ts, pb, fl.cut1));
      if (!fl.pre.cells.length) fl.pre = null;
    }

    // Zoom animation: ease the shown scale towards the target, keeping the anchor point still.
    if (!fl && !cp && a.s !== v.zoom) {
      const now = performance.now(), dt = a.last ? Math.min(34, now - a.last) : 16;
      const next = a.s * Math.pow(v.zoom / a.s, 1 - Math.exp(-dt / ZOOM_TAU));
      a.s = Math.abs(Math.log(next / v.zoom)) < 0.008 ? v.zoom : next;
      if (a.anchor) { v.x = a.anchor.wx - (a.anchor.sx - W / 2) / a.s; v.y = a.anchor.wy - (a.anchor.sy - H / 2) / a.s; }
      more = a.s !== v.zoom;
      a.last = more ? now : 0;
      if (!more) a.anchor = null;
    }
    const s = a.s;
    // Keep the centre on the map.
    const b = world.bounds;
    v.x = Math.max(b.x1, Math.min(b.x2 + 1, v.x)); v.y = Math.max(b.y1, Math.min(b.y2 + 1, v.y));
    // Whole-pixel origin: where tile (0, 0) would be on screen.
    const ox = Math.round(W / 2 - v.x * s), oy = Math.round(H / 2 - v.y * s);
    const left = -ox / s, top = -oy / s, right = left + W / s, bottom = top + H / s;
    viewBox.current = { left, top, right, bottom };
    if (onViewRef.current) {
      const d = window.devicePixelRatio || 1;
      const mv = { x: v.x, y: v.y, z: v.z, s: s / d, ox: ox / d, oy: oy / d, w: W / d, h: H / d };
      const key = `${mv.x},${mv.y},${mv.z},${mv.s},${mv.ox},${mv.oy},${mv.w},${mv.h}`;
      if (key !== lastView.current) { lastView.current = key; onViewRef.current(mv); }
    }

    // A film changing floor, layers or between the overview and the sprites while it moves ("dive into caves and
    // anywhere"): the frame before is kept (the canvas still holds it) and dissolves into the new one, moving along
    // with the camera (drawn last, below). A cut between shots stays a cut.
    if (cp) {
      const look = `${v.z}:${v.cut}:${v.zoom >= SPRITES_FROM}`;
      if (cp.look && look !== cp.look && (cv.cam.moving || cp.moving) && cp.last) {
        const sn = cp.snap || (cp.snap = document.createElement('canvas'));
        if (sn.width !== W || sn.height !== H) { sn.width = W; sn.height = H; }
        sn.getContext('2d').drawImage(canvas, 0, 0);
        cp.fade = { ...cp.last, t0: performance.now(), ms: (cv.cam.fade || CINE_FADE) * 1000 };
      }
      cp.look = look; cp.moving = cv.cam.moving; cp.last = { ox, oy, s, z: v.z };
    }

    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);

    // Overview images (the map pre-drawn with sprites): the only layer when zoomed out, and a quick
    // first layer under the live sprites while their chunks load.
    const ov = world.map.overview;
    const level = ov.levels.find((l) => l >= v.zoom) ?? ov.levels[ov.levels.length - 1];
    const set = v.z <= 7 ? 'surface' : String(v.z);
    const shift = v.z <= 7 ? 7 - v.z : 0; // floors 0-6 use the surface image, shifted like the client does
    const B = ov.px / level; // tiles per image
    ctx.imageSmoothingEnabled = s !== level;
    for (let by = Math.floor((top - shift) / B); by <= Math.floor((bottom - shift) / B); by++) {
      for (let bx = Math.floor((left - shift) / B); bx <= Math.floor((right - shift) / B); bx++) {
        const img = world.overview(set, level, bx, by);
        if (img) { drawCell(ctx, img, ox + (bx * B + shift) * s, oy + (by * B + shift) * s, B * s); continue; }
        // Not loaded yet: the same part of a coarser level that is (user 2026-11-25: parts went black while flying).
        for (let li = ov.levels.indexOf(level) - 1; li >= 0; li--) {
          const l2 = ov.levels[li], B2 = ov.px / l2, bx2 = Math.floor((bx * B) / B2), by2 = Math.floor((by * B) / B2);
          const img2 = world.overview(set, l2, bx2, by2);
          if (!img2) continue;
          ctx.drawImage(img2, (bx * B - bx2 * B2) * l2, (by * B - by2 * B2) * l2, B * l2, B * l2, ox + (bx * B + shift) * s, oy + (by * B + shift) * s, B * s, B * s);
          break;
        }
      }
    }

    // Game sprites.
    if (v.zoom >= SPRITES_FROM) {
      // Above 16 (24 too) the full-size sprites, scaled down smoothly, rather than the 16 px ones blown up blocky.
      const C = world.CHUNK, ts = v.zoom > 16 ? 32 : 16;
      // Flying: only chunks already drawn once. Else new ones for up to ~8 ms a frame (user 2026-11-25: six at once
      // froze the map for up to 1/4 s right after landing).
      const now = performance.now(), budget = { n: flying || cp ? 0 : 6, until: now + 8 }; // (a film builds ahead, above)
      // Sharp at whole pixels per game pixel; smoothed in between (48: 1.5 px would be uneven, half 1 px, half 2 px).
      ctx.imageSmoothingEnabled = s < ts || s % ts !== 0;
      // Chunks drawn last can overhang into earlier ones only up-left, so draw top-left to bottom-right.
      for (let cy = Math.floor(top / C); cy <= Math.floor(bottom / C); cy++) {
        for (let cx = Math.floor(left / C); cx <= Math.floor(right / C); cx++) {
          const c = world.chunkCanvas(v.z, cx, cy, 'above', ts, budget, v.cut);
          if (!c) continue;
          // A chunk shown for the first time fades in over the overview image under it (user 2026-11-25: "fade
          // into that view rather than the harsh transition").
          let t0 = chunkShown.get(c);
          if (t0 == null) chunkShown.set(c, (t0 = now));
          const fade = Math.min(1, (now - t0) / CHUNK_FADE_MS);
          if (fade < 1) { ctx.globalAlpha = fade; more = true; }
          drawCell(ctx, c, ox + cx * C * s, oy + cy * C * s, C * s);
          ctx.globalAlpha = 1;
        }
      }
      // See-through along the route (5c): the floors above and below where the route goes show through.
      const g = { ox, oy, s, W, H, left, top, right, bottom, C, ts };
      if (!clean && shownPath() && ROUTE_OTHER_FLOORS) seeThrough(ctx, world, v, shownPath(), g, budget, offRef);
      // Hover preview (5d): where the hole, stairs or ladder under the mouse leads, also with a route (user), on top.
      const hl = clean ? null : hoverLink.current, hoverTele = hl && world.isTeleport(hl);
      if (hl && !hoverTele && hl[2] === v.z && !(hl[5] < v.z && v.z <= 7 && hl[5] >= v.cut)) {
        seePreview(ctx, world, v, hl, g, budget, offRef); // (a floor above that is already drawn: nothing to add)
      }
      // A hovered forcefield: a purple ring on it, and where it leads when that's on this floor and close enough
      // to see, a ring there with a dashed line to it. Clicking goes there.
      if (hoverTele && hl[2] === v.z) {
        const kk = Math.max(1, Math.round(window.devicePixelRatio || 1));
        const ring = (x, y) => { ctx.beginPath(); ctx.arc(ox + (x + 0.5) * s, oy + (y + 0.5) * s, Math.max(8 * kk, s * 0.55), 0, 2 * Math.PI); ctx.stroke(); };
        ctx.strokeStyle = '#000'; ctx.lineWidth = 5 * kk; ring(hl[0], hl[1]);
        ctx.strokeStyle = '#c050ff'; ctx.lineWidth = 3 * kk; ring(hl[0], hl[1]);
        if (hl[5] === v.z && hl[3] >= left && hl[3] <= right && hl[4] >= top && hl[4] <= bottom) {
          ctx.setLineDash([6 * kk, 5 * kk]);
          ctx.beginPath(); ctx.moveTo(ox + (hl[0] + 0.5) * s, oy + (hl[1] + 0.5) * s); ctx.lineTo(ox + (hl[3] + 0.5) * s, oy + (hl[4] + 0.5) * s); ctx.stroke();
          ctx.setLineDash([]);
          ctx.strokeStyle = '#000'; ctx.lineWidth = 5 * kk; ring(hl[3], hl[4]);
          ctx.strokeStyle = '#c050ff'; ctx.lineWidth = 3 * kk; ring(hl[3], hl[4]);
        }
      }
      // Hidden mud holes (user 2026-11-28: "show a pick icon on those tiles and if you click it you go down a layer"):
      // the tile looks like any muddy floor, so a pick on it. Hover and click work as for other floor changes.
      // The picks, plates and levers only with Quest hints on (Labels and markers; in a film too, as the names); the
      // hole works without them.
      const pickIcon = world.links?.climbIcons?.pick, hints = showQuestHintsRef.current;
      if (hints && pickIcon && world.links.picks?.length) {
        const size = Math.max(14, Math.round(s * 0.8));
        for (const l of world.links.picks) {
          if (l[2] !== v.z || l[0] < left - 1 || l[0] > right + 1 || l[1] < top - 1 || l[1] > bottom + 1) continue;
          ctx.drawImage(world.iconCanvas(pickIcon), Math.round(ox + (l[0] + 0.5) * s - size / 2), Math.round(oy + (l[1] + 0.5) * s - size / 2), size, size);
        }
      }
      // Pressure plates that need a second player (slice 18): a gold ring on each plate, and a dashed one on what it
      // opens (the wall that goes, the grate or stairs that come), so you can see the two belong together.
      if (hints && world.links?.plates?.length) {
        const kk = Math.max(1, Math.round(window.devicePixelRatio || 1)), r = Math.max(7 * kk, s * 0.45);
        const near = (x, y) => x >= left - 1 && x <= right + 1 && y >= top - 1 && y <= bottom + 1;
        const ring = (x, y, dashed) => {
          ctx.setLineDash(dashed ? [4 * kk, 3 * kk] : []);
          for (const [c, w] of [['#000', 4 * kk], ['#e8c040', 2 * kk]]) {
            ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath(); ctx.arc(ox + (x + 0.5) * s, oy + (y + 0.5) * s, r, 0, 2 * Math.PI); ctx.stroke();
          }
        };
        for (const p of world.links.plates) {
          for (const [x, y, z] of p.lever ? [p.lever] : p.plates) if (z === v.z && near(x, y)) ring(x, y, false); // (a lever: slice 20a)
          for (const [x, y, z] of [...p.walk, ...p.links]) if (z === v.z && near(x, y)) ring(x, y, true);
        }
        ctx.setLineDash([]);
        // The grate or stairs a plate makes (user 2026-11-29): nothing on the map shows them, so an arrow with an
        // asterisk, always (the hovered one is drawn bigger below). Hovering it tells which plate it needs.
        for (const p of world.links.plates) {
          for (const l of p.links) {
            if (l[2] !== v.z || !near(l[0], l[1]) || l === hl) continue;
            const x = ox + (l[0] + 0.5) * s, y = oy + (l[1] + 0.5) * s, size = Math.max(10 * kk, s * 0.45);
            drawArrow(ctx, x, y, size, l[5] < l[2], kk);
            drawStar(ctx, x + size * 0.45, y - size * 0.45, size, kk);
          }
        }
      }
      // The hovered floor change gets an arrow: up or down; one a pressure plate makes, an asterisk too.
      if (hl && !hoverTele && hl[2] === v.z) {
        const l = hoverLink.current, kk = Math.max(1, Math.round(window.devicePixelRatio || 1));
        const x = ox + (l[0] + 0.5) * s, y = oy + (l[1] + 0.5) * s, size = Math.max(12 * kk, s * 0.6);
        drawArrow(ctx, x, y, size, l[5] < l[2], kk);
        if (hints && world.isPlateLink(l)) drawStar(ctx, x + size * 0.45, y - size * 0.45, size, kk);
      }
      if (budget.n < 0 || budget.over) more = true;
    }

    // Refresh tiles (Settings, user 2026-11-24): a see-through tint on this floor's refresh tiles, over the map and
    // under monsters, NPCs, markers and routes. One cached 32x32 px canvas per chunk, scaled up, so it's cheap at
    // every zoom.
    if (!clean && showRefreshRef.current && world.refresh) {
      const C = world.CHUNK;
      ctx.imageSmoothingEnabled = false;
      for (let cy = Math.floor(top / C); cy <= Math.floor(bottom / C); cy++) {
        for (let cx = Math.floor(left / C); cx <= Math.floor(right / C); cx++) {
          const c = world.refreshCanvas(v.z, cx, cy, REFRESH_RGBA);
          if (c) drawCell(ctx, c, ox + cx * C * s, oy + cy * C * s, C * s);
        }
      }
    }

    // Exiva zones (user 2026-11-25: right-click "Exiva here"): what Find Person would say about someone standing in
    // each part of the map, as the spell decides it (TVP's find_person.lua). Distance is the larger of the x and y
    // differences, so the zones are squares: under 5 next to you, up to 100 "to the", up to 249 "far to the", then
    // "very far to the". The direction is one of 8 slices whose edges lie at 22.5 degrees (tangents 0.4142, 2.4142).
    // Drawn around the tile's middle, on every floor (the spell ignores the floor beyond "above/below").
    const exs = clean ? [] : exiva.current, answered = exs.filter((r) => r.ans);
    if (answered.length) {
      // Where the person can be after the answered casts: the rest of the map darkened.
      const mk = exivaMask.current || (exivaMask.current = exivaOverlap(world.bounds, answered));
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(mk.canvas, ox + mk.x0 * s, oy + mk.y0 * s, mk.canvas.width * mk.cell * s, mk.canvas.height * mk.cell * s);
    }
    if (exs.length) {
      // Each cast spot: a numbered ring.
      const km = Math.max(1, Math.round(window.devicePixelRatio || 1));
      exs.forEach((r, i) => {
        const x = ox + (r.p[0] + 0.5) * s, y = oy + (r.p[1] + 0.5) * s, rad = Math.max(7 * km, s * 0.6);
        ctx.beginPath(); ctx.arc(x, y, rad, 0, 2 * Math.PI);
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fill(); ctx.strokeStyle = '#7ad7ff'; ctx.lineWidth = 2 * km; ctx.stroke();
        const t = String(i + 1), w = textWidth(world.font, t) * km;
        ctx.save(); ctx.translate(Math.round(x - w / 2), Math.round(y - 6 * km)); ctx.scale(km, km);
        drawText(ctx, world.font, t, 0, 0, '#ffffff'); ctx.restore();
      });
    }
    const ex = exs.find((r) => !r.ans)?.p;
    if (ex) {
      const km = Math.max(1, Math.round(window.devicePixelRatio || 1));
      const cx = ox + (ex[0] + 0.5) * s, cy = oy + (ex[1] + 0.5) * s;
      const sq = (r) => [cx - r * s, cy - r * s, 2 * r * s, 2 * r * s];
      ctx.save();
      // Far a little darker, very far darker still.
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.rect(...sq(249.5)); ctx.fill('evenodd');
      ctx.fillStyle = 'rgba(0,0,0,0.15)';
      ctx.beginPath(); ctx.rect(...sq(249.5)); ctx.rect(...sq(100.5)); ctx.fill('evenodd');
      // The square edges and the 8 slice edges, from the "next to you" square outwards.
      const lines = () => {
        ctx.beginPath();
        for (const r of [4.5, 100.5, 249.5]) ctx.rect(...sq(r));
        for (let k = 0; k < 8; k++) {
          const a = ((22.5 + 45 * k) * Math.PI) / 180, c = Math.cos(a), n = Math.sin(a), r0 = 4.5 / Math.max(Math.abs(c), Math.abs(n));
          ctx.moveTo(cx + c * r0 * s, cy + n * r0 * s);
          ctx.lineTo(cx + c * 20000, cy + n * 20000);
        }
        ctx.stroke();
      };
      ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 3 * km; lines();
      ctx.strokeStyle = '#7ad7ff'; ctx.lineWidth = km; lines();
      // The spell's words in each zone (canvas y grows south, so 90 degrees is south).
      const fs = km;
      const label = (t, x, y) => {
        const w = textWidth(world.font, t) * fs;
        if (x + w / 2 < 0 || x - w / 2 > W || y < -20 * fs || y > H + 20 * fs) return;
        ctx.save(); ctx.translate(Math.round(x - w / 2), Math.round(y - 6 * fs)); ctx.scale(fs, fs);
        drawText(ctx, world.font, t, 0, 0, '#ffffff'); ctx.restore();
      };
      const dirs = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
      // Short words ("far north" for "is far to the north"), so the inner square's eight fit when zoomed out.
      for (const [pre, r] of [['', 52], ['far ', 175], ['very far ', 330]]) {
        dirs.forEach((d, k) => {
          const a = (45 * k * Math.PI) / 180, c = Math.cos(a), n = Math.sin(a), m = Math.max(Math.abs(c), Math.abs(n));
          label(pre + d, cx + (c / m) * r * s, cy + (n / m) * r * s);
        });
      }
      if (9 * s > textWidth(world.font, 'next to you') * fs) label('next to you', cx, cy);
      ctx.restore();
    }

    // Editors (14b): the tiles marked walkable get a green frame, so they can be seen and taken back.
    if (!clean && editorRef.current && walkFixesRef.current.size) {
      ctx.strokeStyle = 'rgba(60,255,60,0.9)'; ctx.lineWidth = Math.max(1, Math.round(window.devicePixelRatio || 1));
      for (const k of walkFixesRef.current) {
        const [x, y, z] = k.split(',').map(Number);
        if (z === v.z && x >= left - 1 && x <= right && y >= top - 1 && y <= bottom) ctx.strokeRect(ox + x * s + 1, oy + y * s + 1, s - 2, s - 2);
      }
    }

    // Debug: the walk data of this floor (see DEBUG_WALK).
    if (DEBUG_WALK && world.walk && v.zoom >= 16) {
      const k0 = Math.max(1, Math.round(window.devicePixelRatio || 1));
      ctx.font = `bold ${Math.max(9, Math.round(s / 3))}px Verdana`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let y = Math.floor(top); y <= bottom; y++) for (let x = Math.floor(left); x <= right; x++) {
        const t = world.tile(x, y, v.z), sx = ox + x * s, sy = oy + y * s;
        if (t && !world.speedAt(x, y, v.z)) { ctx.fillStyle = 'rgba(255,0,0,0.35)'; ctx.fillRect(sx, sy, s, s); }
        for (const l of world.walk.linksAt.get(`${x},${y},${v.z}`) || []) {
          const kind = world.walk.kinds[l[6]], upward = l[5] < l[2];
          // Teleports (purple) can stay on the same floor: an arrow for the floor, else none.
          ctx.fillStyle = kind === 'teleport' ? 'rgba(170,0,255,0.8)' : upward ? 'rgba(255,160,0,0.8)' : 'rgba(0,120,255,0.8)';
          ctx.fillRect(sx + k0, sy + k0, s - 2 * k0, s - 2 * k0);
          ctx.fillStyle = '#fff';
          ctx.fillText((l[5] === l[2] ? '' : upward ? '↑' : '↓') + kind[0].toUpperCase(), sx + s / 2, sy + s / 2);
        }
        // Climbs and drops (slice 11): a bar on the tile's edge you face, orange up / blue down; solid = the spell
        // works, hollow = parcels only.
        for (const c of world.walk.climbsAt?.get(`${x},${y},${v.z}`) || []) {
          const dx = c[3] - x, dy = c[4] - y, w = Math.max(3 * k0, s / 6), up = c[5] < c[2];
          const bx = dx > 0 ? sx + s - w : sx, by = dy > 0 ? sy + s - w : sy;
          const bw = dx ? w : s, bh = dy ? w : s;
          ctx.fillStyle = ctx.strokeStyle = up ? 'rgba(255,140,0,0.95)' : 'rgba(0,140,255,0.95)';
          ctx.lineWidth = k0;
          if (c[6] & 1) ctx.fillRect(bx, by, bw, bh); else ctx.strokeRect(bx + k0 / 2, by + k0 / 2, bw - k0, bh - k0);
        }
      }
      // Teleports and NPC passages: a line to where they go (dashed when the destination is on another floor),
      // the NPC end labelled with the destination, price and level.
      const lines = [
        ...world.walk.links.filter((l) => world.walk.kinds[l[6]] === 'teleport').map((l) => ({ a: l.slice(0, 3), b: l.slice(3, 6), c: '#a0f', t: '' })),
        ...world.walk.passages.map((p) => ({ a: p.slice(4, 7), b: p.slice(7, 10), c: '#0c4', t: `${p[1]} ${p[2]} gp${p[3] ? `, level ${p[3]}` : ''}` })),
      ];
      const byNpc = new Map();
      ctx.lineWidth = 2 * k0;
      for (const { a, b, c, t } of lines) {
        if (a[2] !== v.z && b[2] !== v.z) continue;
        const ax = ox + (a[0] + 0.5) * s, ay = oy + (a[1] + 0.5) * s, bx = ox + (b[0] + 0.5) * s, by = oy + (b[1] + 0.5) * s;
        ctx.strokeStyle = c;
        ctx.setLineDash(a[2] === b[2] ? [] : [6 * k0, 4 * k0]);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
        if (b[2] === v.z) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(bx, by, s / 4, 0, 2 * Math.PI); ctx.fill(); }
        if (t && a[2] === v.z) { const k = `${a}`; byNpc.set(k, [...(byNpc.get(k) || []), t]); }
      }
      ctx.setLineDash([]);
      ctx.textAlign = 'left';
      for (const [k, list] of byNpc) {
        const [x, y] = k.split(',').map(Number);
        list.forEach((t, i) => {
          const tx = ox + (x + 1) * s, ty = oy + y * s + i * (s / 3 + 4);
          ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(tx, ty - s / 6 - 2, ctx.measureText(t).width + 6, s / 3 + 4);
          ctx.fillStyle = '#7f7'; ctx.fillText(t, tx + 3, ty);
        });
      }
      ctx.textAlign = 'center';
    }

    // Monsters on this floor (6b), under the doors' keys and the NPCs: outfit, and "3x" for a marker of several.
    // The monsters of the spawn whose window is open get a white frame. Spawn timers (Settings) above them.
    if (world.monSheet && !flying) {
      const km = Math.max(1, Math.round(window.devicePixelRatio || 1)), fsm = Math.max(km, Math.round(s / 32));
      // "Creatures pop out" off: each on its own tile, real size (kr 0 for npcRect), the ones below not faded.
      const popOut = creaturesPopOutRef.current, kr = popOut ? km : 0, belowAlpha = popOut ? NPC_ELSEWHERE_ALPHA : 1;
      // (A film: no searched kind, no selected spawn.)
      const mSearch = clean ? null : monSearch.current;
      const ms = visibleMonsters(world, v, left, top, right, bottom, popOut).filter((m) => m.kind !== mSearch), msel = clean ? null : selectedMon.current;
      for (const m of ms) {
        const kd2 = world.monKinds[m.kind];
        if (!kd2.img) continue;
        const r = npcRect(kd2, m.f, ox, oy, s, kr);
        ctx.imageSmoothingEnabled = r.sc < 1;
        ctx.globalAlpha = m.below ? belowAlpha : 1; // on a floor under yours: faded, as NPCs there
        ctx.drawImage(world.monSheet, kd2.img[0], kd2.img[1], kd2.img[2], kd2.img[3], r.x, r.y, r.w, r.h);
        ctx.globalAlpha = 1;
        if (msel && m.group === msel.group && (msel.kind === 'all' || msel.kind === m.kind)) {
          ctx.strokeStyle = '#fff'; ctx.lineWidth = km;
          ctx.strokeRect(ox + m.f[0] * s + km / 2, oy + m.f[1] * s + km / 2, s - km, s - km);
        }
      }
      ctx.imageSmoothingEnabled = false;
      const amounts = showSpawnAmountsRef.current; // the "3x" on a marker (Labels and markers)
      for (const m of ms) {
        if (m.count < 2 || !amounts) continue;
        const t = m.count + 'x', w = textWidth(world.font, t) * fsm;
        ctx.save();
        if (m.below) ctx.globalAlpha = belowAlpha;
        ctx.translate(Math.round(ox + (m.f[0] + 1) * s - w), Math.round(oy + (m.f[1] + 1) * s - 12 * fsm));
        ctx.scale(fsm, fsm);
        drawText(ctx, world.font, t, 0, 0, '#ffffff');
        ctx.restore();
      }
      const timers = showSpawnTimesRef.current;
      if (timers) {
        for (const m of ms) {
          const t = spawnTimeText(m.time), kd2 = world.monKinds[m.kind];
          if (!t || !kd2.img) continue;
          const r = npcRect(kd2, m.lf || m.f, ox, oy, s, kr), w = textWidth(world.font, t) * fsm;
          ctx.save();
          if (m.below) ctx.globalAlpha = belowAlpha;
          ctx.translate(Math.round(r.cx - w / 2), labelTop(r, fsm));
          ctx.scale(fsm, fsm);
          drawText(ctx, world.font, t, 0, 0, SPAWN_TIME_COLOR);
          ctx.restore();
        }
      }
      // The searched kind (6d): bigger, with a gold ring, on every floor (other floors fainter).
      const found = searchedMonsters(world, v, mSearch, left, top, right, bottom);
      for (const m of found) {
        const kd2 = world.monKinds[m.kind];
        if (!kd2.img) continue;
        const r = searchedRect(kd2, m.f, ox, oy, s, km);
        ctx.globalAlpha = m.here ? 1 : SEARCH_OTHER_FLOOR;
        ctx.beginPath(); ctx.arc(r.cx, r.cy, r.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,215,0,0.22)'; ctx.fill();
        ctx.strokeStyle = '#ffd700'; ctx.lineWidth = 2 * km; ctx.stroke();
        ctx.imageSmoothingEnabled = r.sc < 1;
        ctx.drawImage(world.monSheet, kd2.img[0], kd2.img[1], kd2.img[2], kd2.img[3], r.x, r.y, r.w, r.h);
        if (m.count > 1 && amounts) {
          const fsr = Math.max(km, Math.round(r.sc)), t = m.count + 'x', w = textWidth(world.font, t) * fsr;
          ctx.imageSmoothingEnabled = false;
          ctx.save();
          ctx.translate(Math.round(r.cx + r.r - w), Math.round(r.cy + r.r - 10 * fsr));
          ctx.scale(fsr, fsr);
          drawText(ctx, world.font, t, 0, 0, '#ffffff');
          ctx.restore();
        }
        const tt = timers ? spawnTimeText(m.time) : '';
        if (tt) {
          const rl = m.lf ? searchedRect(kd2, m.lf, ox, oy, s, km) : r;
          const fsr = Math.max(km, Math.round(rl.sc)), w = textWidth(world.font, tt) * fsr;
          ctx.imageSmoothingEnabled = false;
          ctx.save();
          ctx.translate(Math.round(rl.cx - w / 2), Math.round(rl.cy - rl.r - 14 * fsr));
          ctx.scale(fsr, fsr);
          drawText(ctx, world.font, tt, 0, 0, SPAWN_TIME_COLOR);
          ctx.restore();
        }
        ctx.globalAlpha = 1;
      }
    }


    // Reward chests (user 2026-12-05): the chest in a gold ring (white for the open quest), then the quests' names
    // in gold above them (one per group of a quest's chests). Only with Quest hints on (Labels and markers), also in
    // a film (which has no step markers, so the open quest's chests are drawn here too, gold).
    if (showQuestHintsRef.current) {
      const kq = Math.max(1, Math.round(window.devicePixelRatio || 1));
      const openQ = clean ? null : selectedQuest.current?.quest;
      for (const { c, f } of visibleQuestChests(world, v, left, top, right, bottom, clean ? null : stepMarks.current?.marks)) {
        const r = questRing(f, ox, oy, s, kq);
        ctx.beginPath(); ctx.arc(r.cx, r.cy, r.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fill();
        ctx.strokeStyle = c.quest === openQ ? '#ffffff' : '#ffd700'; ctx.lineWidth = 2 * kq; ctx.stroke();
        const size = Math.round(r.r * 1.5);
        ctx.imageSmoothingEnabled = size < 32;
        ctx.drawImage(world.iconCanvas(c.id), Math.round(r.cx - size / 2), Math.round(r.cy - size / 2), size, size);
      }
      if (v.zoom >= CHESTS_FROM && world.questChests) {
        const fq = Math.max(kq, Math.round(s / 32));
        ctx.imageSmoothingEnabled = false;
        for (const l of world.questChests().labels) {
          const f = npcFrame(l, v.z, v.cut);
          if (!f || f[0] < left - 10 || f[0] > right + 10 || f[1] < top - 2 || f[1] > bottom + 2) continue;
          const r = questRing(f, ox, oy, s, kq), t = l.quest.db?.name || l.quest.n, w = textWidth(world.font, t) * fq;
          ctx.save();
          ctx.translate(Math.round(r.cx - w / 2), Math.round(r.cy - r.r - 13 * fq));
          ctx.scale(fq, fq);
          drawText(ctx, world.font, t, 0, 0, '#ffd700');
          ctx.restore();
        }
      }
    }

    // The guide's steps (13d-2): numbered circles on the current segment's steps (where their floor is shown, as
    // NPCs). The step you're on is white and larger, done steps are faint, the ones still to do gold.
    if (!clean && stepMarks.current && v.zoom >= STEPS_FROM) {
      const kq = Math.max(1, Math.round(window.devicePixelRatio || 1));
      const fq = Math.max(kq, Math.round(s / 32));
      ctx.imageSmoothingEnabled = false;
      // A faint dotted line from each step's marker to the next one's, first to last (user 2026-11-25: "a vague
      // dotted line going from image to image ... more like navigational steps on a path"), under the markers.
      // Only between markers that are both shown (same floor rules as the markers); fainter once done.
      {
        const pts = stepMarks.current.marks.map((m) => {
          const f = npcFrame({ p: m.pos }, v.z, v.cut);
          return f && { x: ox + (f[0] + 0.5) * s, y: oy + (f[1] + 0.5) * s, done: m.state === 'done' };
        });
        ctx.save();
        ctx.setLineDash([3 * kq, 5 * kq]);
        ctx.lineCap = 'round';
        ctx.lineWidth = 2 * kq;
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i];
          if (!a || !b || (a.x === b.x && a.y === b.y)) continue;
          ctx.strokeStyle = a.done ? 'rgba(255, 215, 0, 0.2)' : 'rgba(255, 215, 0, 0.45)';
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
        ctx.restore();
      }
      const order = { done: 0, todo: 1, cur: 2 }; // the step you're on drawn last (on top)
      for (const m of [...stepMarks.current.marks].sort((a, b) => order[a.state] - order[b.state])) {
        const f = npcFrame({ p: m.pos }, v.z, v.cut);
        if (!f || f[0] < left - 2 || f[0] > right + 2 || f[1] < top - 2 || f[1] > bottom + 2) continue;
        const r = stepRing(f, ox, oy, s, kq, m.state);
        ctx.globalAlpha = m.state === 'done' ? 0.45 : 1;
        if (m.step.kind === 'reward') {
          // A Reward step (user 2026-11-20): its chest (object) in a gold ring, white when it's the step you're on,
          // with the step number small at the top right.
          const rr = Math.max(r.r, questRing(f, ox, oy, s, kq).r);
          ctx.beginPath(); ctx.arc(r.cx, r.cy, rr, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fill();
          ctx.strokeStyle = m.state === 'cur' ? '#ffffff' : '#ffd700'; ctx.lineWidth = (m.state === 'cur' ? 3 : 2) * kq; ctx.stroke();
          const size = Math.round(rr * 1.5);
          ctx.imageSmoothingEnabled = size < 32;
          ctx.drawImage(world.iconCanvas(m.step.object || qg.CHEST_ICON), Math.round(r.cx - size / 2), Math.round(r.cy - size / 2), size, size);
          ctx.imageSmoothingEnabled = false;
          const t = String(m.n);
          ctx.save();
          ctx.translate(Math.round(r.cx + rr * 0.6), Math.round(r.cy - rr - (world.font.cellH * kq) / 2));
          ctx.scale(kq, kq);
          drawText(ctx, world.font, t, 0, 0, m.state === 'cur' ? '#ffffff' : '#ffd700');
          ctx.restore();
          continue;
        }
        ctx.beginPath(); ctx.arc(r.cx, r.cy, r.r, 0, Math.PI * 2);
        ctx.fillStyle = m.state === 'cur' ? 'rgba(0,0,0,0.75)' : 'rgba(0,0,0,0.6)'; ctx.fill();
        ctx.strokeStyle = m.state === 'cur' ? '#ffffff' : '#ffd700'; ctx.lineWidth = (m.state === 'cur' ? 3 : 2) * kq; ctx.stroke();
        const t = String(m.n), w = textWidth(world.font, t) * fq;
        ctx.save();
        ctx.translate(Math.round(r.cx - w / 2), Math.round(r.cy - (world.font.cellH * fq) / 2));
        ctx.scale(fq, fq);
        drawText(ctx, world.font, t, 0, 0, m.state === 'cur' ? '#ffffff' : '#ffd700');
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }

    // Locked doors: the key they need, over the door (faint when its number isn't known); a white frame on the
    // selected one. An unlocked door is drawn open by the World, its key stays. Only with Door keys on (Labels and
    // markers); in a film too, as the names (no frame there).
    const kd = Math.max(1, Math.round(window.devicePixelRatio || 1));
    for (const { d, f } of showDoorKeysRef.current ? visibleDoors(world, v, left, top, right, bottom) : []) {
      const icon = world.iconCanvas(d.keyId), size = Math.round(s * 0.8);
      ctx.imageSmoothingEnabled = size < 32;
      ctx.globalAlpha = d.key ? 1 : 0.6;
      ctx.drawImage(icon, Math.round(ox + f[0] * s + (s - size) / 2), Math.round(oy + f[1] * s + (s - size) / 2), size, size);
      ctx.globalAlpha = 1;
      if (!clean && d === selectedDoor.current) {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = kd;
        ctx.strokeRect(ox + f[0] * s + kd / 2, oy + f[1] * s + kd / 2, s - kd, s - kd);
      }
    }

    // NPCs over everything (roofs too): outfit, then the name above it in the client's outlined font, green like
    // a creature at full health (white when selected). Back to front, so the ones further south are on top.
    // "Creatures pop out" off: only where the game shows them, at their real size (npcShownFrame, kn 0 for npcRect).
    const k = Math.max(1, Math.round(window.devicePixelRatio || 1)), sel = clean ? null : selected.current;
    const popOut = creaturesPopOutRef.current, kn = popOut ? k : 0;
    const sf = sel && npcShownFrame(world, sel, v, popOut);
    if (sf && v.zoom >= 32) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = k;
      ctx.strokeRect(ox + sf[0] * s + k / 2, oy + sf[1] * s + k / 2, s - k, s - k);
    }
    // In a view of one floor, NPCs on other floors (see npcViewFrame) are drawn faded with a grey name, so they
    // don't look like they're on this floor (user 2026-11-22: an NPC on floor 6 looked like it stood on floor 4).
    const shown = visibleNpcs(world, v, left, top, right, bottom, popOut);
    const elsewhere = (n) => popOut && npcElsewhere(n, v);
    for (const { n, f } of shown) {
      if (!n.img) continue;
      const r = npcRect(n, f, ox, oy, s, kn);
      ctx.imageSmoothingEnabled = r.sc < 1;
      ctx.globalAlpha = elsewhere(n) ? NPC_ELSEWHERE_ALPHA : 1;
      ctx.drawImage(world.npcSheet, n.img[0], n.img[1], n.img[2], n.img[3], r.x, r.y, r.w, r.h);
    }
    ctx.globalAlpha = 1;
    if (v.zoom >= NAMES_FROM && !flying && showNpcNamesRef.current) {
      const fs = Math.max(k, Math.round(s / 32));
      ctx.imageSmoothingEnabled = false;
      for (const { n, f } of shown) {
        const r = npcRect(n, f, ox, oy, s, kn);
        const w = textWidth(world.font, n.n) * fs;
        // An NPC on another floor gets a small arrow after its name, up or down to its floor, in the floor-change
        // colours (user 2026-11-22); the name and arrow are centred together.
        const away = elsewhere(n), th = world.font.cellH * fs, a = away ? Math.round(th * 0.9) : 0, gap = away ? 3 * fs : 0;
        const tx = Math.round(r.cx - (w + gap + a) / 2), ty = Math.round(Math.min(r.y, r.cy - 16 * r.sc) - 14 * fs);
        ctx.save();
        ctx.translate(tx, ty);
        ctx.scale(fs, fs);
        drawText(ctx, world.font, n.n, 0, 0, n === sel ? '#ffffff' : away ? '#909090' : '#00c000');
        ctx.restore();
        if (away) drawArrow(ctx, tx + w + gap + a / 2, ty + th / 2, a, n.p[2] < v.z, fs / 2);
      }
    }
    // Players in houses (Settings, slices 17a-b): the renter standing on a free square in the house, facing south, at
    // real size (one square, user 2026-11-24: 'drawn in the house real scale on a real square'), with the name above.
    // Like the monsters: only on the floor you're on, and not under a roof that's drawn (so a town zoomed out isn't
    // crowded with every floor's renters). Only renters whose outfit is known (user: no outfit, no renter).
    if (housePlayers.current.length && world.playerOutfits && v.zoom >= NAMES_FROM && !flying) {
      const fs = Math.max(k, Math.round(s / 32)), sc = s / 32;
      const pz = monsterFloor(world, v, left, top, right, bottom);
      const list = [];
      for (const pl of housePlayers.current) {
        const f = monFrame(pl, v, pz, world);
        if (!f || f[0] < left - 2 || f[0] > right + 2 || f[1] < top - 2 || f[1] > bottom + 2) continue;
        const po = pl.o && world.playerOutfit(pl.o, pl.dir);
        if (!po) continue;
        list.push({ pl, f, po, r: playerRect(po, f, ox, oy, s) });
      }
      list.sort((a, b) => a.f[1] - b.f[1] || a.f[0] - b.f[0]);
      ctx.imageSmoothingEnabled = sc < 1;
      for (const { po, r } of list) ctx.drawImage(po.canvas, r.x, r.y, r.w, r.h);
      ctx.imageSmoothingEnabled = false;
      for (const { pl, r } of list) {
        const w = textWidth(world.font, pl.n) * fs;
        const tx = Math.round(r.cx - w / 2), ty = Math.round(Math.min(r.y, r.cy - 16 * sc) - 14 * fs);
        ctx.save();
        ctx.translate(tx, ty);
        ctx.scale(fs, fs);
        drawText(ctx, world.font, pl.n, 0, 0, '#00c000');
        ctx.restore();
      }
    }
    // Shops (user 2026-11-29): the owner behind the counter, whatever "Players in houses" says, with the shop's name
    // above them in gold (white while its window is open). Only with "Shops" on (Labels and markers).
    if (!flying && showShopsRef.current) {
      const fs = Math.max(k, Math.round(s / 32));
      for (const { sh, po, r, label } of visibleShops(world, shopsRef.current, v, left, top, right, bottom, ox, oy, s, fs)) {
        ctx.imageSmoothingEnabled = r.sc < 1;
        ctx.drawImage(po.canvas, r.x, r.y, r.w, r.h);
        ctx.imageSmoothingEnabled = false;
        ctx.save();
        ctx.translate(label.x, label.y);
        ctx.scale(fs, fs);
        const col = !clean && selectedShop.current?.id === sh.id ? '#ffffff' : SHOP_LABEL_COLOR;
        drawText(ctx, world.font, sh.name, 0, 0, col);
        if (label.avg) {
          ctx.fillStyle = SHOP_LABEL_COLOR;
          drawShopStar(ctx, label.starX, 2, SHOP_STAR);
          drawText(ctx, world.font, label.avg, label.avgX, 0, col);
        }
        ctx.restore();
      }
    }
    // The quest route (13e): the guide's legs, on the floor you're looking at (the surface ones also from the other
    // surface floors, fainter, as the route). The leg to the step you're on bright, the ones still to do dimmer, done
    // legs faint; the leg in the Route panel is drawn as the route below. Floor changes and boats: only the line.
    if (!clean && questPaths.current?.length) {
      const fq = ([x, y, z]) => (v.z <= 7 && z <= 7 ? [x - (v.z - z), y - (v.z - z)] : [x, y]);
      const atq = (pt) => { const f = fq(pt); return [ox + (f[0] + 0.5) * s, oy + (f[1] + 0.5) * s]; };
      const order = { done: 0, todo: 1, cur: 2 };
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.setLineDash([]);
      for (const q of [...questPaths.current].sort((a, b) => order[a.state] - order[b.state])) {
        const p = q.path, base = q.state === 'cur' ? 1 : q.state === 'todo' ? 0.55 : 0.25;
        for (const here of [false, true]) { // other surface floors first, this floor on top
          ctx.beginPath();
          let any = false;
          for (let i = 1; i < p.length; i++) {
            const a = p[i - 1], b = p[i];
            if (a[2] !== b[2] || !['walk', 'diagonal', 'onto', 'use'].includes(b[3])) continue;
            const on = a[2] === v.z;
            if (on !== here || (!on && !(a[2] <= 7 && v.z <= 7))) continue;
            const [ax, ay] = atq(a), [bx, by] = atq(b);
            ctx.moveTo(ax, ay); ctx.lineTo(bx, by); any = true;
          }
          if (!any) continue;
          if (here) {
            ctx.globalAlpha = base;
            if (q.state === 'cur') { ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 5 * k; ctx.stroke(); }
            ctx.strokeStyle = '#ffd700'; ctx.lineWidth = (q.state === 'cur' ? 3 : 2) * k; ctx.stroke();
          } else {
            ctx.globalAlpha = base * ROUTE_SURFACE_ALPHA;
            ctx.setLineDash(ROUTE_OTHER_DASH.map((d) => d * k));
            ctx.strokeStyle = ROUTE_OTHER_COLOR; ctx.lineWidth = ROUTE_OTHER_WIDTH * k; ctx.stroke();
            ctx.setLineDash([]);
          }
        }
      }
      ctx.globalAlpha = 1;
    }
    // The route: a line through the tiles, bright on this floor, fainter dashes on other floors (see routeAlpha);
    // markers where the floor changes, green at the start, red at the end. Line widths in client pixels.
    const rp = clean ? null : shownPath();
    if (rp && rp.length > 1) {
      const fr = ([x, y, z]) => (v.z <= 7 && z <= 7 ? [x - (v.z - z), y - (v.z - z)] : [x, y]);
      const at = (pt) => { const f = fr(pt); return [ox + (f[0] + 0.5) * s, oy + (f[1] + 0.5) * s]; };
      // How visible path entry i is: by its floor (routeAlpha), and on other floors only the way ahead (routeAhead,
      // user 2026-11-15: going down the Demona hole, the surface part behind you still showed). When the route
      // doesn't touch the floor you're looking at, all of it shows as before. The end dot always shows.
      const { ahead, onRoute } = routeAhead(rp, v.z);
      const alpha = (i) => {
        const z = rp[i][2];
        if (z === v.z) return 1;
        if (z <= 7 && v.z <= 7) return ROUTE_SURFACE_ALPHA; // the surface route always shows from the surface and above
        return (ROUTE_OTHER_FLOORS || !routePath.current) && (!onRoute || ahead[i]) ? routeAlpha(z, v.z) : 0;
      };
      // Runs of tiles walked on one floor (path indices). The line goes onto stairs, holes and forcefields ('onto'); a
      // ladder, grate or rope spot used from next to it ('use') gets a short dashed line from where you stand.
      const runs = [], uses = [];
      let run = [0];
      for (let i = 1; i < rp.length; i++) {
        const how = rp[i][3];
        if (how === 'walk' || how === 'diagonal' || how === 'onto' || how === 'lever') run.push(i);
        else if (how === 'use') uses.push(i);
        else { runs.push(run); run = [i]; }
      }
      runs.push(run);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const pass of [0, 1]) {
        for (const r of runs) {
          const here = rp[r[0]][2] === v.z, a = alpha(r[0]);
          if (r.length < 2 || !a || here !== (pass === 1)) continue;
          ctx.beginPath();
          r.forEach((pi, i) => { const [x, y] = at(rp[pi]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
          if (here) {
            ctx.setLineDash([]);
            ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 5 * k; ctx.stroke();
            ctx.strokeStyle = '#ffd700'; ctx.lineWidth = 3 * k; ctx.stroke();
          } else {
            ctx.globalAlpha = a;
            ctx.setLineDash(ROUTE_OTHER_DASH.map((d) => d * k));
            ctx.strokeStyle = ROUTE_OTHER_COLOR; ctx.lineWidth = ROUTE_OTHER_WIDTH * k; ctx.stroke();
            ctx.globalAlpha = 1;
          }
        }
      }
      for (const ui of uses) {
        const a = rp[ui - 1], b = rp[ui];
        const here = a[2] === v.z, al = alpha(ui - 1), [ax, ay] = at(a), [bx, by] = at(b);
        if (!al) continue;
        ctx.globalAlpha = al;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
        ctx.setLineDash([3 * k, 3 * k]);
        if (here) { ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 4 * k; ctx.stroke(); }
        ctx.strokeStyle = '#ffd700'; ctx.lineWidth = 2 * k; ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.setLineDash([]);
      // A dot on its floor's visibility (none on floors not shown).
      const dot = (pi, color, r, a = alpha(pi)) => {
        if (!a) return;
        const [x, y] = at(rp[pi]);
        ctx.globalAlpha = a;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = '#000'; ctx.fill();
        ctx.beginPath(); ctx.arc(x, y, r - k, 0, Math.PI * 2);
        ctx.fillStyle = color; ctx.fill();
        ctx.globalAlpha = 1;
      };
      // Passages (boat, carpet, the Oracle): an arc from where you talk to the NPC to where you arrive, curving to
      // the right of the direction of travel, solid when it starts or ends on this floor.
      for (let i = 1; i < rp.length; i++) {
        if (rp[i][3] !== 'npc') continue;
        const a = Math.max(alpha(i - 1), alpha(i));
        if (!a) continue;
        const [ax, ay] = at(rp[i - 1]), [bx, by] = at(rp[i]);
        const mx = (ax + bx) / 2, my = (ay + by) / 2, bend = 0.25;
        const cx = mx - (by - ay) * bend, cy = my + (bx - ax) * bend;
        const here = a === 1;
        ctx.globalAlpha = a;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(cx, cy, bx, by);
        ctx.setLineDash([8 * k, 5 * k]);
        if (here) { ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 5 * k; ctx.stroke(); }
        ctx.strokeStyle = '#7fd8ff'; ctx.lineWidth = (here ? 3 : 2) * k; ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.setLineDash([]);
      for (let i = 1; i < rp.length; i++) {
        const how = rp[i][3];
        if (how === 'walk' || how === 'diagonal' || how === 'onto' || how === 'use') continue;
        // Where the route pulls a lever (slice 20a): a gold dot.
        if (how === 'lever') { dot(i, '#e8c040', 6 * k); continue; }
        const up = rp[i][2] < rp[i - 1][2];
        // rp[i - 1] is the stairs, hole or ladder itself (5a), so the big dot sits on it.
        // Where you change floor (orange up, blue down), take a forcefield (purple) or a passage (light blue),
        // and a smaller dot where you arrive.
        const color = how === 'npc' ? '#7fd8ff' : how === 'teleport' ? '#b040ff' : up ? FLOOR_UP : FLOOR_DOWN;
        // A floor change gets an arrow (up or down) instead of the big dot.
        const a = alpha(i - 1);
        if (rp[i][2] !== rp[i - 1][2] && a) {
          const [x, y] = at(rp[i - 1]);
          ctx.globalAlpha = a;
          drawArrow(ctx, x, y, Math.max(12 * k, s * 0.5), up, k);
          // Climbs (slice 11, user): what you need there, a spellbook (exani hur) or a parcel, beside the arrow.
          const iconId = (how === 'levitate' || how === 'parcels') && world.links?.climbIcons?.[how];
          if (iconId) {
            const size = Math.max(16 * k, Math.round(s * 0.7));
            ctx.drawImage(world.iconCanvas(iconId), Math.round(x + Math.max(6 * k, s * 0.25)), Math.round(y - size + Math.max(4 * k, s * 0.1)), size, size);
          }
          ctx.globalAlpha = 1;
        } else if (rp[i][2] === rp[i - 1][2]) dot(i - 1, color, 5 * k);
        dot(i, color, 3 * k);
      }
      dot(0, '#30c030', 6 * k);
      const last = rp.length - 1;
      // The stops of the Route panel's route (slice 19a): each leg starts with a 'start' entry; an orange dot
      // with the stop's number, as in the panel.
      if (rp === routePath.current) {
        ctx.save();
        ctx.font = `bold ${Math.round(9 * k)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (let i = 1, n = 0; i < last; i++) {
          if (rp[i][3] !== 'start') continue;
          n++;
          const a = alpha(i);
          if (!a) continue;
          dot(i, '#ff9020', 7 * k, a);
          const [x, y] = at(rp[i]);
          ctx.globalAlpha = a; ctx.fillStyle = '#000'; ctx.fillText(String(n), x, y + 0.5 * k); ctx.globalAlpha = 1;
        }
        ctx.restore();
      }
      dot(last, '#e03030', 6 * k, alpha(last));
    }

    // Town names (Labels and markers) over the zoomed-out map (gone once the sprites show), centred on the temple,
    // white in the client's outlined font at whole screen pixels per font pixel (two client pixels each, so they
    // stand out).
    drawnTowns.current = [];
    if (v.zoom < SPRITES_FROM && showTownNamesRef.current) {
      const fs = 2 * k, drawn = [];
      ctx.imageSmoothingEnabled = false;
      for (const t of world.places) {
        if (t.k !== 'town') continue;
        const [tx, ty] = t.p;
        if (tx < left - 64 || tx > right + 64 || ty < top - 64 || ty > bottom + 64) continue;
        const w = textWidth(world.font, t.n) * fs, h = 12 * fs;
        const lx = Math.round(ox + (tx + 0.5) * s - w / 2), ly = Math.round(oy + (ty + 0.5) * s - 8 * fs);
        // Skip a name that would overlap one already drawn (far out); it shows again when zoomed in.
        if (drawn.some((d) => lx < d.x + d.w && d.x < lx + w && ly < d.y + d.h && d.y < ly + h)) continue;
        drawn.push({ x: lx, y: ly, w, h });
        drawnTowns.current.push({ t, x: lx, y: ly, w, h });
        ctx.save();
        ctx.translate(lx, ly);
        ctx.scale(fs, fs);
        drawText(ctx, world.font, t.n, 0, 0, '#ffffff');
        ctx.restore();
      }
    }
    // A film's dissolve (above): the frame before, over the new one, fading out. It's moved and scaled with the
    // camera (in floor 7's frame, so a floor change lines up), smoothly.
    if (cp?.fade) {
      const f = cp.fade, p = (performance.now() - f.t0) / f.ms;
      if (p >= 1) cp.fade = null;
      else {
        const sc = s / f.s, d = frameShift(v.z) - frameShift(f.z);
        ctx.imageSmoothingEnabled = true;
        ctx.globalAlpha = 1 - p * p * (3 - 2 * p);
        ctx.drawImage(cp.snap, ox + (d - f.ox / f.s) * s, oy + (d - f.oy / f.s) * s, W * sc, H * sc);
        ctx.globalAlpha = 1;
        more = true;
      }
    }
    // The shot's Blur while the film passes floors (cinema.js blurAt): the frame drawn again over itself, blurred, at
    // half size (the blur hides it); at the edges, where the blur thins out, the sharp frame shows through. Browsers
    // without canvas filters show it sharp.
    const br = cv ? cv.cam.blur * H * CINE_BLUR : 0;
    if (br >= 0.5 && 'filter' in ctx) {
      const bc = cp.blurCanvas || (cp.blurCanvas = document.createElement('canvas'));
      const bw = Math.ceil(W / 2), bh = Math.ceil(H / 2);
      if (bc.width !== bw || bc.height !== bh) { bc.width = bw; bc.height = bh; }
      const bx = bc.getContext('2d');
      bx.clearRect(0, 0, bw, bh);
      bx.filter = `blur(${(br / 2).toFixed(2)}px)`;
      bx.drawImage(canvas, 0, 0, bw, bh);
      bx.filter = 'none';
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(bc, 0, 0, W, H);
    }
    // The cinematic panel open: the frame a shot added now takes in, the rest of the map dimmed; and the shots
    // already added on this floor, as numbered dashed frames.
    const cg = cineGuide.current;
    if (cg) {
      const g = guideRect(W, H, coverPx(), cg.aspect);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.rect(g.x, g.y, g.w, g.h); ctx.fill('evenodd');
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = k;
      ctx.strokeRect(g.x - k / 2, g.y - k / 2, g.w + k, g.h + k);
      ctx.save();
      ctx.setLineDash([4 * k, 4 * k]);
      ctx.font = `bold ${Math.round(11 * k)}px Verdana, sans-serif`; ctx.textBaseline = 'top';
      cg.shots.forEach((sh, i) => {
        if (sh.z !== v.z) return;
        const hh = sh.th / 2, hw = hh * cg.aspect, cx = sh.x + frameShift(v.z), cy = sh.y + frameShift(v.z);
        if (cx + hw < left || cx - hw > right || cy + hh < top || cy - hh > bottom) return;
        const x = ox + (cx - hw) * s, y = oy + (cy - hh) * s;
        ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 3 * k; ctx.strokeRect(x, y, 2 * hw * s, 2 * hh * s);
        ctx.strokeStyle = '#f0c850'; ctx.lineWidth = k; ctx.strokeRect(x, y, 2 * hw * s, 2 * hh * s);
        ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(x, y, 18 * k, 15 * k);
        ctx.fillStyle = '#f0c850'; ctx.fillText(String(i + 1), x + 4 * k, y + 2 * k);
      });
      ctx.restore();
    }
    placeTalk(talkEl.current, talkRef.current, v, ox, oy, s, W, H);
    // The minimap follows every change of the map (and gets its images the same way). (Hidden while a film plays.)
    if (miniRef.current && !clean) mini.current = drawMini(miniRef.current, world, v, s, viewBox.current);
    if (more) frame.current = requestAnimationFrame(draw);
  }, []);

  // The town name drawn at canvas point p (zoomed out, Labels and markers), or null.
  const townAtPoint = (p) => drawnTowns.current.find((d) => p.x >= d.x && p.x < d.x + d.w && p.y >= d.y && p.y < d.y + d.h)?.t || null;
  // The shop drawn at canvas point p (its owner, the owner's tile or the shop's name), or null.
  const shopAtPoint = (p) => {
    const world = worldRef.current, c = canvasRef.current, v = view.current, s = anim.current.s, b = viewBox.current;
    if (!world || !c || !b || !showShopsRef.current) return null;
    const ox = Math.round(c.width / 2 - v.x * s), oy = Math.round(c.height / 2 - v.y * s);
    const k = Math.max(1, Math.round(window.devicePixelRatio || 1)), fs = Math.max(k, Math.round(s / 32));
    let hit = null;
    for (const { sh, f, r, label: l } of visibleShops(world, shopsRef.current, v, b.left, b.top, b.right, b.bottom, ox, oy, s, fs)) {
      const tx = ox + f[0] * s, ty = oy + f[1] * s;
      const inside = (x, y, w, h) => p.x >= x && p.x < x + w && p.y >= y && p.y < y + h;
      if (inside(r.x, r.y, r.w, r.h) || inside(tx, ty, s, s) || inside(l.x, l.y, l.w, l.h)) hit = sh;
    }
    return hit;
  };
  // The NPC drawn at canvas point p (its outfit, its tile or its name), or null. The front-most one wins.
  const npcAtPoint = (p) => {
    const world = worldRef.current, c = canvasRef.current, v = view.current, s = anim.current.s, b = viewBox.current;
    if (!world?.npcs || !c || !b) return null;
    const ox = Math.round(c.width / 2 - v.x * s), oy = Math.round(c.height / 2 - v.y * s);
    const k = Math.max(1, Math.round(window.devicePixelRatio || 1)), fs = Math.max(k, Math.round(s / 32));
    let hit = null;
    const popOut = creaturesPopOutRef.current;
    for (const { n, f } of visibleNpcs(world, v, b.left, b.top, b.right, b.bottom, popOut)) {
      const r = npcRect(n, f, ox, oy, s, popOut ? k : 0);
      const inPic = p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
      const tx = ox + f[0] * s, ty = oy + f[1] * s;
      const inTile = p.x >= tx && p.x < tx + s && p.y >= ty && p.y < ty + s;
      let inName = false;
      if (v.zoom >= NAMES_FROM && showNpcNamesRef.current) {
        const w = textWidth(world.font, n.n) * fs, ny = Math.min(r.y, r.cy - 16 * r.sc) - 14 * fs;
        inName = p.x >= r.cx - w / 2 && p.x < r.cx + w / 2 && p.y >= ny && p.y < ny + 14 * fs;
      }
      if (inPic || inTile || inName) hit = n; // later = drawn on top
    }
    return hit;
  };

  // The monster drawn at canvas point p (its outfit or its tile), or null: { kind, group, ... }. The front one wins.
  const monsterAtPoint = (p) => {
    const world = worldRef.current, c = canvasRef.current, v = view.current, s = anim.current.s, b = viewBox.current;
    if (!world?.monSheet || !c || !b) return null;
    const ox = Math.round(c.width / 2 - v.x * s), oy = Math.round(c.height / 2 - v.y * s);
    const k = Math.max(1, Math.round(window.devicePixelRatio || 1));
    let hit = null;
    const popOut = creaturesPopOutRef.current;
    for (const m of visibleMonsters(world, v, b.left, b.top, b.right, b.bottom, popOut)) {
      const kd2 = world.monKinds[m.kind];
      if (!kd2.img) continue;
      const r = npcRect(kd2, m.f, ox, oy, s, popOut ? k : 0);
      const tx = ox + m.f[0] * s, ty = oy + m.f[1] * s;
      if ((p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h) || (p.x >= tx && p.x < tx + s && p.y >= ty && p.y < ty + s)) hit = m;
    }
    return hit;
  };

  // The searched monster (6d) at canvas point p (inside its ring), or null. This floor's first, then the nearest.
  const searchedAtPoint = (p) => {
    const world = worldRef.current, c = canvasRef.current, v = view.current, s = anim.current.s, b = viewBox.current;
    if (monSearch.current == null || !world?.monSheet || !c || !b) return null;
    const ox = Math.round(c.width / 2 - v.x * s), oy = Math.round(c.height / 2 - v.y * s);
    const k = Math.max(1, Math.round(window.devicePixelRatio || 1));
    let best = null, bestD = Infinity;
    for (const m of searchedMonsters(world, v, monSearch.current, b.left, b.top, b.right, b.bottom)) {
      const kd2 = world.monKinds[m.kind];
      if (!kd2.img) continue;
      const r = searchedRect(kd2, m.f, ox, oy, s, k), d = Math.hypot(p.x - r.cx, p.y - r.cy);
      if (d > r.r) continue;
      const score = d - (m.here ? 1e6 : 0);
      if (score < bestD) { bestD = score; best = m; }
    }
    return best;
  };

  // The guide step marker at canvas point p, or null (the step you're on wins when they overlap).
  const stepAtPoint = (p) => {
    const world = worldRef.current, c = canvasRef.current, v = view.current, s = anim.current.s;
    if (!world || !c || !stepMarks.current || v.zoom < STEPS_FROM) return null;
    const ox = Math.round(c.width / 2 - v.x * s), oy = Math.round(c.height / 2 - v.y * s);
    const k = Math.max(1, Math.round(window.devicePixelRatio || 1));
    let best = null;
    for (const m of stepMarks.current.marks) {
      const f = npcFrame({ p: m.pos }, v.z, v.cut);
      if (!f) continue;
      const r = stepRing(f, ox, oy, s, k, m.state);
      if (Math.hypot(p.x - r.cx, p.y - r.cy) <= r.r && (!best || m.state === 'cur')) best = m;
    }
    return best;
  };


  // The reward chest at canvas point p (inside its ring), or null.
  const chestAtPoint = (p) => {
    const world = worldRef.current, c = canvasRef.current, v = view.current, s = anim.current.s, b = viewBox.current;
    if (!world?.questChests || !c || !b || !showQuestHintsRef.current) return null;
    const ox = Math.round(c.width / 2 - v.x * s), oy = Math.round(c.height / 2 - v.y * s);
    const k = Math.max(1, Math.round(window.devicePixelRatio || 1));
    for (const { c: ch, f } of visibleQuestChests(world, v, b.left, b.top, b.right, b.bottom, stepMarks.current?.marks)) {
      const r = questRing(f, ox, oy, s, k);
      if (Math.hypot(p.x - r.cx, p.y - r.cy) <= r.r) return ch;
    }
    return null;
  };

  // The locked door at canvas point p (its tile), or null (also with its key not shown: Door keys off).
  const doorAtPoint = (p) => {
    const world = worldRef.current, b = viewBox.current;
    if (!world?.doors || !b || !showDoorKeysRef.current) return null;
    const t = tileAt(p);
    return visibleDoors(world, view.current, b.left, b.top, b.right, b.bottom).find(({ f }) => f[0] === t.x && f[1] === t.y)?.d || null;
  };
  // The gate of expertise on the tile at canvas point p (user 2026-12-11: a click shows its level), from the zoom
  // the key icons show at.
  const levelDoorAtPoint = (p) => {
    const world = worldRef.current;
    if (!world?.levelDoorAt?.size || view.current.zoom < KEYS_FROM) return null;
    const t = tileAt(p);
    return world.levelDoorAt.get(`${t.x},${t.y},${t.z}`) || null;
  };

  const redraw = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(draw);
  }, [draw]);

  // Keep the view in the URL (shareable links), without flooding the history.
  const hashTimer = useRef(0);
  const viewChanged = useCallback(() => {
    redraw();
    const v = view.current;
    setUi((u) => (u.z === v.z && u.zoom === v.zoom && u.cut === v.cut ? u : { z: v.z, zoom: v.zoom, cut: v.cut }));
    if (!syncUrl) return;
    clearTimeout(hashTimer.current);
    hashTimer.current = setTimeout(() => {
      const h = `#${Math.floor(v.x)},${Math.floor(v.y)},${v.z},${+v.zoom.toFixed(2)}`;
      if (window.location.hash !== h) window.history.replaceState(window.history.state, '', h); // keeps the Back marker
    }, 250);
  }, [redraw, syncUrl]);

  // ---------- loading ----------
  useEffect(() => {
    // "ready" belongs to this World only: React may run this twice (StrictMode in development, or a new dataUrl),
    // and a ready flag left over from the first one must not make the panel use the second one half-loaded.
    // The map version as a number (15b: quests that came in later are hidden); a single dataUrl: no filter.
    const version = fixedUrl ? null : Number(maps.find((m) => m.url === dataUrl)?.label) || null;
    const world = new World(dataUrl, () => redraw(), { questDb: dbCfg, version });
    worldRef.current = world;
    setReady(false);
    world.load().then(() => {
      if (worldRef.current !== world) return; // replaced meanwhile
      const v = view.current;
      if (!world.floors.includes(v.z)) v.z = 7;
      if (DEBUG_WALK) world.loadWalk().then(() => redraw());
      world.loadLinks().catch(() => {}); // floor changes, for the hover preview (5d)
      world.isDoorOpen = (d) => doorOpen(doorsRef.current, d);
      setReady(true);
      viewChanged();
      // The editors' tile fixes for this map (14a); none without the database or before database step 15.
      if (dbCfg) {
        fetchTileFixes(dbCfg, world.mapName).then(({ passable: free, walkable }) => {
          if (worldRef.current !== world) return;
          walkFixesRef.current = walkable;
          setWalkFixesState(walkable);
          world.setTileFixes(free);
          fixesRef.current = free;
          setTileFixesState(free);
          world.doorsChanged();
          redraw();
        }, () => {});
      }
    }, (e) => { if (worldRef.current === world) setError(e.message); });
    return () => { worldRef.current = null; cancelAnimationFrame(frame.current); frame.current = 0; };
  }, [dataUrl, dbCfg, redraw, viewChanged]);

  // A link pasted into the same tab (only the hash changes) moves the view there.
  useEffect(() => {
    if (!syncUrl) return undefined;
    const onHash = () => {
      const h = readHash(), v = view.current;
      if (!h || (Math.floor(v.x) === Math.floor(h.x) && Math.floor(v.y) === Math.floor(h.y) && v.z === h.z && v.zoom === h.zoom)) return;
      Object.assign(v, withCut(h));
      anim.current = { s: h.zoom, anchor: null };
      viewChanged();
    };
    window.addEventListener('hashchange', onHash);
    // Back to an entry marked by pushBack: restore that place and its windows.
    const onPop = (e) => { if (e.state?.tmBack && backStack.current.length) restoreBackRef.current(); };
    window.addEventListener('popstate', onPop);
    return () => { window.removeEventListener('hashchange', onHash); window.removeEventListener('popstate', onPop); };
  }, [syncUrl, viewChanged]);

  // Canvas size follows the element, in device pixels. On a film's stage: the frame's shape, as large as fits,
  // centred (black around it).
  const sizeCanvas = useCallback(() => {
    const el = wrapRef.current, canvas = canvasRef.current;
    if (!el || !canvas) return;
    const r = window.devicePixelRatio || 1, cp = cine.current;
    let w = el.clientWidth, h = el.clientHeight;
    if (cp) {
      const b = frameBox(w, h, cp.aspect);
      Object.assign(canvas.style, { position: 'absolute', left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
      w = b.w; h = b.h;
    } else canvas.removeAttribute('style');
    canvas.width = Math.round(w * r);
    canvas.height = Math.round(h * r);
    redraw();
  }, [redraw]);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !canvasRef.current) return undefined;
    const ro = new ResizeObserver(sizeCanvas);
    ro.observe(el);
    return () => ro.disconnect();
  }, [sizeCanvas, ready]);

  // ---------- view changes ----------
  // sx, sy: the screen point zoomed around (default: the centre).
  // To any scale. A scale within 3% of a step lands on it (whole pixels per game pixel stay reachable).
  const zoomTo = useCallback((target, sx, sy) => {
    const v = view.current, canvas = canvasRef.current;
    target = Math.max(ZOOMS[0], Math.min(ZOOMS[ZOOMS.length - 1], target));
    const near = nearestZoom(target);
    if (Math.abs(Math.log(near / target)) < Math.log(1.03)) target = near;
    if (target === v.zoom) return;
    sx ??= canvas.width / 2; sy ??= canvas.height / 2;
    const s = anim.current.s;
    const wx = v.x + (sx - canvas.width / 2) / s, wy = v.y + (sy - canvas.height / 2) / s;
    anim.current.anchor = { sx, sy, wx, wy };
    const before = v.zoom;
    flight.current = null;
    v.zoom = target;
    mainLevel(before);
    viewChanged();
  }, [viewChanged]);

  // Buttons and keys: to the next zoom step (the zoom can be in between after the wheel).
  const zoomBy = useCallback((steps, sx, sy) => {
    const z = view.current.zoom;
    let j = steps > 0 ? ZOOMS.findIndex((zz) => zz > z * 1.001) : ZOOMS.findLastIndex((zz) => zz < z / 1.001);
    if (j < 0) return;
    j = Math.max(0, Math.min(ZOOMS.length - 1, j + steps - Math.sign(steps)));
    zoomTo(ZOOMS[j], sx, sy);
  }, [zoomTo]);

  // Changes the floor without moving what's on screen: a surface floor zz is drawn (v.z - zz) tiles up-left
  // (as in the client), so the view centre moves along by the difference (user 2026-11-19: Ctrl + wheel up
  // shifted the view a tile). Underground floors aren't shifted.
  const changeFloor = (z) => {
    const v = view.current, d = Math.min(v.z, 7) - Math.min(z, 7);
    v.x += d; v.y += d; v.z = z;
    const an = anim.current.anchor;
    if (an && d) { an.wx += d; an.wy += d; } // a zoom in progress keeps the same spot under the mouse
  };

  // Crossing MAIN_FROM: zooming in shows only the floor you're on; zooming out brings the roofs back.
  // Underground the floor is shown on its own anyway.
  const mainLevel = (before) => {
    const v = view.current;
    if (before < MAIN_FROM && v.zoom >= MAIN_FROM && v.z <= 7) v.cut = v.z;
    else if (before >= MAIN_FROM && v.zoom < MAIN_FROM && v.z <= 7) v.cut = 0;
  };

  // Depth (Ctrl + wheel, Ctrl + +/-): every step is one whole floor, forward = down, backward = up (user,
  // 2026-11-19: stepping through roof layers that barely showed felt like nothing happened). Roofs follow the
  // zoom as with the floor buttons: zoomed in this floor only, zoomed out with the floors above. Floors with
  // nothing on screen are skipped, so every step changes something.
  const layerBy = useCallback((dir) => {
    const v = view.current, world = worldRef.current, b = viewBox.current;
    if (!world || !b) return;
    const [x1, y1, x2, y2] = [b.left, b.top, b.right, b.bottom].map(Math.floor);
    const step = dir > 0 ? 1 : -1;
    for (let z = v.z + step; z >= 0 && z <= 15; z += step) {
      if (!world.floors.includes(z) || !world.hasData(z, x1, y1, x2, y2)) continue;
      changeFloor(z);
      v.cut = v.zoom >= MAIN_FROM ? z : 0;
      viewChanged();
      return;
    }
  }, [viewChanged]);

  const setFloor = useCallback((z) => {
    const world = worldRef.current;
    if (!world?.floors?.includes(z)) return; // also before the map has loaded
    changeFloor(z);
    view.current.cut = view.current.zoom >= MAIN_FROM ? z : 0; // zoomed in: this floor only
    viewChanged();
  }, [viewChanged]);

  const panBy = useCallback((dx, dy) => { // in device pixels
    const v = view.current, s = anim.current.s;
    flight.current = null;
    v.x -= dx / s; v.y -= dy / s;
    anim.current.anchor = null;
    viewChanged();
  }, [viewChanged]);

  // Flies the map to tile (x, y) on floor z at a zoom (default: at least FLY_ZOOM). Zoomed in on the surface it
  // shows that floor only, so the place isn't hidden under a roof; `cut` overrides that.
  const hashTimerFly = useRef(0);
  const goTo = useCallback((p, { zoom, cut } = {}) => {
    const v = view.current, a = anim.current, world = worldRef.current;
    const z1 = world?.floors.includes(p.z) ? p.z : v.z;
    const s1 = zoom ?? Math.max(v.zoom, FLY_ZOOM);
    const cut1 = cut ?? (s1 >= MAIN_FROM && z1 <= 7 ? z1 : 0);
    a.anchor = null;
    // The frog jump (flyPath), in the target floor's tiles (floors above 7 are drawn shifted, see changeFloor); the
    // floor switches halfway across, when zoomed out.
    const W = canvasRef.current?.width || 1000, H = canvasRef.current?.height || 800;
    // With the quest panel open the target lands in the middle of the part of the map you can see.
    const d = Math.min(v.z, 7) - Math.min(z1, 7), tx = p.x + 0.5 - coverPx() / 2 / s1, ty = p.y + 0.5;
    const path = flyPath(v.x + d, v.y + d, W / a.s, tx, ty, W / s1);
    const dur = Math.max(300, Math.min(2400, path.S * FLY_MS));
    flight.current = { path, t0: performance.now(), dur, W, d, z0: v.z, cut0: v.cut, z1, cut1, s1 };
    // Start loading where it lands, so it's there when the zoom-in ends.
    if (world) {
      const hw = W / s1 / 2 + 2, hh = H / s1 / 2 + 2, C = world.CHUNK;
      const ov = world.map.overview, level = ov.levels.find((l) => l >= s1) ?? ov.levels[ov.levels.length - 1], B = ov.px / level;
      const shift = z1 <= 7 ? 7 - z1 : 0, set = z1 <= 7 ? 'surface' : String(z1);
      for (let by = Math.floor((ty - hh - shift) / B); by <= Math.floor((ty + hh - shift) / B); by++)
        for (let bx = Math.floor((tx - hw - shift) / B); bx <= Math.floor((tx + hw - shift) / B); bx++) world.overview(set, level, bx, by);
      if (s1 >= SPRITES_FROM) {
        for (const zz of floorsFor(z1, 'above').filter((f) => f >= cut1))
          for (let cy = Math.floor((ty - hh) / C); cy <= Math.floor((ty + hh) / C); cy++)
            for (let cx = Math.floor((tx - hw) / C); cx <= Math.floor((tx + hw) / C); cx++) world.chunk(zz, cx, cy);
        // The sprite chunks it lands on, middle first: draw() builds them in the air, one a frame (user 2026-11-25:
        // "preload the end position while moving and have that ready by the time you come to it").
        const cells = [];
        for (let cy = Math.floor((ty - hh) / C); cy <= Math.floor((ty + hh) / C); cy++)
          for (let cx = Math.floor((tx - hw) / C); cx <= Math.floor((tx + hw) / C); cx++) cells.push([cx, cy]);
        cells.sort((m, n) => Math.hypot((m[0] + 0.5) * C - tx, (m[1] + 0.5) * C - ty) - Math.hypot((n[0] + 0.5) * C - tx, (n[1] + 0.5) * C - ty));
        flight.current.pre = { cells, ts: s1 >= 32 ? 32 : 16 };
      }
    }
    viewChanged();
    clearTimeout(hashTimerFly.current);
    hashTimerFly.current = setTimeout(viewChanged, dur + 50); // the URL once it has arrived
  }, [viewChanged]);

  // ---------- cinematic mode (engine/cinema.js, CinemaPanel) ----------
  const addShot = (shot) => setCinema((c) => ({
    ...c,
    shots: [...c.shots, { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, move: 'leap', dur: 4, hold: 2, ...shot }],
  }));
  // The frame on the map (guideRect): its box, the scale, its middle on the canvas (px, py) and in floor v.z's frame.
  const guideNow = () => {
    const c = canvasRef.current, v = view.current, s = anim.current.s;
    const g = guideRect(c.width, c.height, coverPx(), frameAspect(cinema.frame));
    const ox = Math.round(c.width / 2 - v.x * s), oy = Math.round(c.height / 2 - v.y * s), px = g.x + g.w / 2, py = g.y + g.h / 2;
    return { g, s, px, py, fx: (px - ox) / s, fy: (py - oy) / s };
  };
  // "Add this view": what's in the frame now, as it's drawn (floor, layers).
  const cineAdd = () => {
    const v = view.current, { g, s, fx, fy } = guideNow(), sh = frameShift(v.z);
    addShot({ x: fx - sh, y: fy - sh, z: v.z, cut: v.z > 7 ? 0 : v.cut, th: g.h / s });
  };
  // "Add game view" (or right-click "Game view here"): the game's view, 15 x 11 tiles around tile [x, y, z] (default:
  // the tile seen in the frame's middle), with the floors above drawn as the client would there (gameCut, once those
  // floors are loaded).
  const cineAddGame = async (tile) => {
    const world = worldRef.current;
    if (!world || !canvasRef.current) return;
    let t = tile;
    if (!t) { const { px, py } = guideNow(), st = seenTileAt({ x: px, y: py }); t = [st.x, st.y, st.z]; }
    const [x, y, z] = t, C = world.CHUNK, need = gameCutTiles(x, y, z);
    for (let i = 0; i < 100 && !need.every(([tx, ty, tz]) => world.chunkReady(tz, Math.floor(tx / C), Math.floor(ty / C))); i++) await sleep(50);
    const sh = frameShift(z);
    addShot({ x: x + 0.5 - sh, y: y + 0.5 - sh, z, cut: gameCut(world, x, y, z), th: GAME_H, game: true });
  };
  // "Go": the map shows the shot in the frame.
  const cineGo = (shot) => {
    const c = canvasRef.current, v = view.current, a = anim.current;
    if (!c) return;
    const g = guideRect(c.width, c.height, coverPx(), frameAspect(cinema.frame));
    const s = Math.max(ZOOMS[0], Math.min(ZOOMS[ZOOMS.length - 1], g.h / shot.th));
    flight.current = null;
    v.z = shot.z; v.cut = shot.cut; v.zoom = a.s = s; a.anchor = null;
    v.x = shot.x + frameShift(shot.z) - (g.x + g.w / 2 - c.width / 2) / s;
    v.y = shot.y + frameShift(shot.z) - (g.y + g.h / 2 - c.height / 2) / s;
    viewChanged();
  };
  // Loads the film's way before it plays, so nothing is black or blurry while it does: the overview images and map
  // data along it, then its sprite chunks in the order they're needed, as many as the cache keeps (the rest are
  // built ahead while it plays, see draw). cp.plan: every chunk it needs, { c: [z, cx, cy, ts, cut], first, last
  // (seconds), pre (drawn here) }. False when the film was stopped or started again meanwhile.
  const prepareCinema = async (cp, gen) => {
    const world = worldRef.current, live = () => cine.current === cp && cp.gen === gen;
    const plan = new Map(), ovs = new Map();
    for (let t = 0; t <= cp.tl.total + 1e-6; t += 0.02) {
      const cv = cineView(cp.tl, t, cp.W, cp.H);
      for (const o of cineOverviews(world, cv)) ovs.set(o.join(':'), o);
      for (const c of cineChunks(world, cv)) {
        const key = c.join(), e = plan.get(key);
        if (e) e.last = t; else plan.set(key, { c, first: t, last: t, pre: false });
      }
    }
    cp.plan = [...plan.values()];
    const ovList = [...ovs.values()], total = cp.plan.length + ovList.length;
    ovList.forEach((o) => world.overview(...o));
    for (;;) {
      if (!live()) return false;
      const left = cp.plan.filter((e) => !world.chunkInputs(e.c[0], e.c[1], e.c[2], 'above', e.c[4]).ready).length
        + ovList.filter((o) => world.overviewLoading(...o)).length;
      setCineBusy(`Loading the way: ${Math.round(100 * (1 - left / Math.max(1, total)))}%`);
      if (!left) break;
      await sleep(100);
    }
    const C = world.CHUNK, limit = CACHE_PIXELS * 0.7, all = cp.plan.reduce((n, e) => n + (C * e.c[3]) ** 2, 0);
    let used = 0, last = performance.now();
    for (const e of cp.plan) {
      const px = (C * e.c[3]) ** 2;
      if (used + px > limit) break;
      const c = world.chunkCanvas(e.c[0], e.c[1], e.c[2], 'above', e.c[3], { n: 1 }, e.c[4]);
      if (c) { used += px; e.pre = true; chunkShown.set(c, 0); }
      if (performance.now() - last > 40) {
        setCineBusy(`Drawing the way: ${Math.round((100 * used) / Math.max(1, Math.min(limit, all)))}%`);
        await sleep(0);
        if (!live()) return false;
        last = performance.now();
      }
    }
    return live();
  };
  // (Again) from the start: held on the first shot while the way loads, then the clock starts.
  const startCinema = async (cp) => {
    const gen = ++cp.gen;
    cp.t0 = null; cp.fade = null; cp.look = null; cp.last = null;
    redraw();
    // The floors a move passes depend on the minimap (cineCover): its images first (up to 2 s), then the timeline
    // again. (It holds on the first shot meanwhile, which the timeline doesn't change.)
    for (let i = 0; i < 40; i++) {
      const r = cp.timeline();
      cp.tl = r.tl;
      if (!r.unknown) break;
      await sleep(50);
      if (cine.current !== cp || cp.gen !== gen) return;
    }
    if (!(await prepareCinema(cp, gen))) return;
    setCineBusy(null);
    cp.t0 = performance.now();
    redraw();
  };
  // Play: the stage up (the map alone over the window, or the screen with "Full screen"), then startCinema, loaded
  // for the canvas it has there once that's settled. Space plays it again, Esc (or leaving full screen) ends it, back
  // to where the map was.
  const playCinema = () => {
    const world = worldRef.current, { shots } = cinema;
    if (!world?.map || !shots.length || cine.current) return;
    const aspect = frameAspect(cinema.frame);
    // The floors a move between floors passes: those with map data near where it goes (16 tiles around).
    const floorsOn = (z0, z1, x, y) => {
      const out = [z0], st = z1 > z0 ? 1 : -1;
      for (let z = z0 + st; z !== z1; z += st) {
        const X = Math.floor(x + frameShift(z)), Y = Math.floor(y + frameShift(z));
        if (world.floors.includes(z) && world.hasData(z, X - 16, Y - 16, X + 16, Y + 16)) out.push(z);
      }
      out.push(z1);
      return out;
    };
    // Of those, the ones that would show (almost) nothing in the frame when they come are left out (cineCover; while
    // the minimap is loading they count as shown, and timeline() says how many it couldn't tell yet).
    let unknown = 0;
    const shows = (z, x, y, th) => {
      const c = cineCover(world, z, x, y, th, aspect);
      if (c == null) unknown++;
      return c == null || c >= CINE_MIN_COVER;
    };
    const timeline = () => {
      unknown = 0;
      const tl = buildTimeline(shots, { delay: cinema.delay, fly: cineFly(aspect), floorsOn, shows });
      return { tl, unknown };
    };
    cancelAnimationFrame(glide.current);
    flight.current = null;
    setMenu(null); setHover(null); setHoverLink(null);
    const cp = { aspect, tl: timeline().tl, timeline, plan: [], t0: null, gen: 0, full: false, before: { view: { ...view.current }, s: anim.current.s } };    cine.current = cp;
    // (Full screen can be refused, or never answered, e.g. in a frame: then the stage fills the window.)
    const full = cinema.full && wrapRef.current?.requestFullscreen
      ? Promise.race([wrapRef.current.requestFullscreen().then(() => { cp.full = true; }, () => {}), sleep(1500)]) : Promise.resolve();
    setStaged(true);
    full.then(() => sleep(150)).then(() => { if (cine.current === cp && cp.t0 == null && !cp.gen) cineKeys.current.again(); });
  };
  const stopCinema = () => {
    const cp = cine.current;
    if (!cp) return;
    cine.current = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    Object.assign(view.current, cp.before.view);
    anim.current = { s: cp.before.s, anchor: null };
    setStaged(false); setCineBusy(null);
    sizeCanvas();
    viewChanged();
  };
  const cineKeys = useRef(null);
  cineKeys.current = {
    stop: stopCinema,
    again: () => {
      const cp = cine.current, c = canvasRef.current;
      if (!cp || !c) return;
      cp.W = c.width; cp.H = c.height;
      startCinema(cp);
    },
  };
  useEffect(() => {
    if (!staged) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); cineKeys.current.stop(); }
      else if (e.key === ' ') { e.preventDefault(); cineKeys.current.again(); }
    };
    const onFull = () => { if (!document.fullscreenElement && cine.current?.full) cineKeys.current.stop(); };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('fullscreenchange', onFull);
    return () => { window.removeEventListener('keydown', onKey, true); document.removeEventListener('fullscreenchange', onFull); };
  }, [staged]);
  useEffect(() => { sizeCanvas(); }, [staged, sizeCanvas]);

  // ---------- route ----------
  // Back (6c). pushBack: remember where you are now (before a jump). With the URL in sync, the current history entry
  // is marked and a new one added, so the browser's back key comes back here too.
  const pushBack = () => {
    const st = backStack.current;
    st.push({ view: { ...view.current }, npc: selected.current, mon: selectedMon.current, door: selectedDoor.current, quest: selectedQuest.current, item: itemRef.current, town: townRef.current });
    if (st.length > 50) st.shift();
    setBackCount(st.length);
    if (syncUrl) {
      window.history.replaceState({ ...(window.history.state || {}), tmBack: true }, '', window.location.hash);
      window.history.pushState({}, '', window.location.hash);
    }
  };
  // Returns to the last place remembered: the exact view and the windows that were open.
  const restoreBack = () => {
    const sn = backStack.current.pop();
    setBackCount(backStack.current.length);
    if (!sn) return;
    flight.current = null;
    Object.assign(view.current, sn.view);
    anim.current = { s: sn.view.zoom, anchor: null };
    selected.current = sn.npc; setNpc(sn.npc);
    selectedMon.current = sn.mon; setMon(sn.mon);
    selectedDoor.current = sn.door; setDoor(sn.door);
    selectedQuest.current = sn.quest || null; setQuestSel(sn.quest || null);
    if (sn.quest) setQuestsOpen(true);
    setItem(sn.item);
    setTown(sn.town || null);
    viewChanged();
  };
  restoreBackRef.current = restoreBack;
  const goBack = () => (syncUrl ? window.history.back() : restoreBack());
  // A jump that Back can undo.
  const jump = (p, opts) => { pushBack(); goTo(p, opts); };
  // Monster search (6d): fit the view to every spawn of that kind, on the surface (floor 7; user: not the floor where
  // most of them are, which was often underground). Those on other floors still show there, fainter, with their ring.
  const fitMonsters = (kind) => {
    const world = worldRef.current, c = canvasRef.current;
    const pts = world?.spawnPoints.filter((sp) => sp.kind === kind) || [];
    if (!pts.length || !c) { redraw(); return; }
    const xs = pts.map((sp) => sp.p[0]), ys = pts.map((sp) => sp.p[1]);
    const x1 = Math.min(...xs), x2 = Math.max(...xs), y1 = Math.min(...ys), y2 = Math.max(...ys);
    const fit = [...ZOOMS].reverse().find((zz) => zz <= MAIN_FROM && (x2 - x1 + 10) * zz <= (c.width - coverPx()) * 0.9 && (y2 - y1 + 10) * zz <= c.height * 0.9) ?? ZOOMS[0];
    const z = 7;
    jump({ x: Math.round((x1 + x2) / 2), y: Math.round((y1 + y2) / 2), z }, { zoom: fit, cut: fit >= MAIN_FROM && z <= 7 ? z : 0 });
  };

  // Home: the whole world on the surface (floor 7, all layers), at the closest zoom where it fits. Back undoes it.
  const goHome = () => {
    const b = worldRef.current?.bounds, c = canvasRef.current;
    if (!b || !c) return;
    const fit = [...ZOOMS].reverse().find((zz) => (b.x2 - b.x1) * zz <= c.width && (b.y2 - b.y1) * zz <= c.height) ?? ZOOMS[0];
    jump({ x: Math.round((b.x1 + b.x2) / 2), y: Math.round((b.y1 + b.y2) / 2), z: 7 }, { zoom: fit, cut: 0 });
  };

  // Shows the whole route: centred, at the closest zoom where it fits, on the floor it starts on.
  // Editors (14b): the walk data, so the right-click menu knows which tiles are blocked; and draw() marks fixes.
  const editorRef = useRef(false);
  editorRef.current = !!login.editor;
  useEffect(() => { if (login.editor && ready) worldRef.current?.loadWalk().then(() => redraw()); }, [login.editor, ready, redraw]);
  // Shops (user 2026-11-29): always shown, so the house list and the player outfits are loaded on every map version
  // that has the shop's house.
  useEffect(() => {
    const world = worldRef.current;
    shopsRef.current = [];
    if (!ready || !world) return undefined;
    let live = true;
    world.loadHouses().then((houses) => {
      if (!live || worldRef.current !== world) return;
      shopsRef.current = shopsOn(houses);
      if (shopsRef.current.length) world.loadPlayerOutfits().then(() => { if (live) redraw(); });
      // The average stars for the label (21b); without database step 34 just the name.
      if (dbCfg) {
        for (const sh of shopsRef.current) {
          fetchReviews(dbCfg, sh.id).then((r) => { if (live) { sh.rating = rating(r); redraw(); } }, () => {});
        }
      }
    });
    return () => { live = false; };
  }, [ready, dbCfg, redraw]);
  // Players in houses (17): only read while the setting is on, once per page load (17c: from Supabase).
  useEffect(() => {
    const world = worldRef.current;
    housePlayers.current = [];
    if (world) world.houseEntries = null;
    setHouseNote(null);
    if (!showHouses || !ready || !world) { redraw(); return undefined; }
    let live = true;
    world.loadPlayerOutfits().then(() => { if (live) redraw(); });
    Promise.all([world.loadHouses(), fetchHouseRenters(dbCfg)]).then(([houses, renters]) => {
      if (!live || worldRef.current !== world) return;
      if (!houses) { setHouseNote('This map version has no house list.'); redraw(); return; }
      // A shop owner in their shop (user 2026-11-29) stands behind the counter instead of on a random spot, in the
      // outfit from this table.
      for (const sh of shopsRef.current) {
        const r = renters.get(sh.house);
        if (r?.renter === sh.owner && r.outfit) sh.outfit = r.outfit;
      }
      housePlayers.current = houses.filter(([h]) => renters.has(h) && !isShopOwner(h, renters.get(h).renter)).map((row) => housePose(row, renters.get(row[0])));
      // Searchable by renter (17d, user 2026-11-25): picking one goes to their house (also a route end: place.go,
      // their front door, when there is one).
      world.houseEntries = [...housePlayers.current, ...shopsRef.current.map((sh) => ({ n: sh.owner, house: sh.house, p: sh.p }))]
        .map((pl) => ({ kind: 'House', name: pl.n, house: pl.house, place: pl.go ? { p: pl.p, go: pl.go } : { p: pl.p }, lower: pl.n.toLowerCase() }));
      redraw();
    }, (e) => { if (live) setHouseNote(`Could not load the house renters (${e.message || e}).`); });
    return () => { live = false; };
  }, [showHouses, ready, dbCfg, redraw]);
  // Refresh tiles (Settings): loaded the first time they're shown (also after a map version switch), then drawn.
  useEffect(() => {
    if (showRefresh && ready) worldRef.current?.loadRefresh().then(() => redraw());
    else redraw();
  }, [showRefresh, ready, redraw]);
  useEffect(() => { redraw(); }, [showLabels, showTownNames, showNpcNames, creaturesPopOut, showShops, showSpawnAmounts, showSpawnTimes, showQuestHints, showDoorKeys, redraw]);
  // The cinematic panel's frame and shots on the map (draw() reads cineGuide).
  useEffect(() => { redraw(); }, [cinemaOpen, cinema, staged, redraw]);
  const showRoute = useCallback((path) => {
    const c = canvasRef.current;
    if (!path?.length || !c) return;
    const xs = path.map((pt) => pt[0]), ys = path.map((pt) => pt[1]);
    const x1 = Math.min(...xs), x2 = Math.max(...xs), y1 = Math.min(...ys), y2 = Math.max(...ys);
    const fit = [...ZOOMS].reverse().find((z) => z <= FLY_ZOOM && (x2 - x1 + 6) * z <= (c.width - coverPx()) * 0.9 && (y2 - y1 + 6) * z <= c.height * 0.9) ?? ZOOMS[0];
    // The floor most of it is on (user 2026-11-21: a quest leg starts on the hole of the step before, so its first
    // tile's floor showed only the hole, not the way to the next step).
    const per = new Map();
    for (const pt of path) per.set(pt[2], (per.get(pt[2]) || 0) + 1);
    const z0 = [...per].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    goTo({ x: Math.round((x1 + x2) / 2), y: Math.round((y1 + y2) / 2), z: z0 }, { zoom: fit, cut: fit >= MAIN_FROM && z0 <= 7 ? z0 : 0 });
  }, [goTo]);

  // Sets the start, the stops and/or the destination (each { label, pos } or null; stops: a list) and finds the route
  // once both ends are set. keepView: search again without moving the view (doors unlocked, level changed).
  // Stops (slice 19a, user 2026-11-29): the route goes From -> each stop -> To in that order, one search per leg, and
  // the legs are joined into one route (each leg starts with a 'start' entry, which the map marks with its number).
  const routeSeq = useRef(0);
  const updateRoute = useCallback((change, keepView = false) => {
    setRoute((old) => {
      const r = { ...old, ...change, open: true };
      r.stops ||= [];
      // Pressure plates (slice 18): helpers = the other players this route may use (asked in a box, for this route
      // only); maxHelpers = the most it may still offer (a No lowers it). A new start, stop or destination asks again.
      // A shared route (slice 25) brings its answer along.
      if (('from' in change || 'to' in change || 'stops' in change) && !('helpers' in change)) { r.helpers = 0; r.maxHelpers = 2; }
      // A search again without moving the view (doors, level, ...) while the first one is still busy, e.g. the
      // editors' tile fixes coming in just after a shared link opened (slice 25), still flies to the route and keeps
      // a shared route's "cheapest".
      const first = !keepView || (old.busy && !!old.unshown);
      r.unshown = first;
      if (!('wantPick' in change) && !keepView) r.wantPick = 0;
      r.helpers ??= 0; r.maxHelpers ??= 2; r.offer = null;
      routePath.current = null;
      if (r.from && r.to) {
        const seq = ++routeSeq.current;
        r.busy = true; r.result = null;
        router.current ||= createRouter(dataUrl);
        const speed = speedOf(charRef.current); // the time shown is worked out again when the settings change
        const pts = [r.from, ...r.stops, r.to];
        // A shared route (slice 25) climbs and opens doors as its link says, not as this browser's settings do.
        const sh = r.shared;
        const doorsNow = sh?.doors ? { ...routeDoors(), all: sh.doors.all, open: sh.doors.open } : routeDoors();
        const climbNow = sh ? sh.climb : climbOf(charRef.current);
        const legArgs = (i) => [pts[i].pos, pts[i + 1].pos, speed, Number(charRef.current.level) || 1, doorsNow, climbNow];
        const stale = () => seq !== routeSeq.current; // a newer request
        // Every leg with this many helpers, one after another (the worker answers one at a time anyway).
        const searchLegs = async (helpers) => {
          const out = [];
          for (let i = 0; i < pts.length - 1; i++) {
            out.push(await router.current.route(...legArgs(i), helpers));
            if (stale()) return null;
          }
          return out;
        };
        r.cheapBusy = false;
        // The fastest route first, shown as soon as it's found; then, when it costs gold, the cheapest is searched
        // and added when it's cheaper. A newer request stops that search in the worker.
        (async () => {
          const list = await searchLegs(r.helpers);
          if (!list) return;
          const res = joinLegs(list, pts);
          // With more helpers (slice 18): offered when it's at least OFFER_MS faster, or the only way.
          let offer = null;
          if (r.helpers < r.maxHelpers) {
            const moreList = await searchLegs(r.maxHelpers);
            if (!moreList) return;
            const m = joinLegs(moreList, pts).routes?.[0], need = m ? Math.max(0, ...m.plates.map((p) => p.helpers)) : 0;
            if (need > r.helpers) {
              const t0 = res.routes ? routeTime(res.routes[0].path, speed) : null, t1 = routeTime(m.path, speed);
              if (t0 == null || t0 - t1 >= OFFER_MS) offer = { helpers: need, plates: m.plates.filter((p) => p.helpers > r.helpers), saves: t0 == null ? null : t0 - t1 };
            }
          }
          const path = res.routes?.[0].path || null;
          routePath.current = path;
          setRoute((cur) => ({ ...cur, busy: false, cheapBusy: !!res.cheaper, result: res, pick: 0, offer, unshown: false }));
          if (path && first) showRoute(path); else redraw();
          if (!res.cheaper) return;
          // The cheapest way of each leg that costs gold; the others stay as they are.
          const cheap = [];
          for (let i = 0; i < list.length; i++) {
            const fast = list[i].routes[0];
            if (!list[i].cheaper) { cheap.push(fast); continue; }
            const c = await router.current.cheapest(...legArgs(i), r.helpers);
            if (stale() || c.cancelled) return;
            cheap.push(c.path && c.gold < fast.gold ? c : fast);
          }
          const c = joinRoutes(cheap, 'Cheapest');
          setRoute((cur) => {
            const fast = cur.result?.routes?.[0];
            const routes = fast && c.gold < fast.gold ? [fast, c] : cur.result.routes;
            if (cur.wantPick === 1 && routes.length > 1) { // a shared link that showed the cheapest (slice 25)
              routePath.current = routes[1].path;
              redraw();
              return { ...cur, cheapBusy: false, result: { ...cur.result, routes }, pick: 1, wantPick: 0 };
            }
            return { ...cur, cheapBusy: false, result: { ...cur.result, routes } };
          });
        })();
      } else { r.busy = false; r.cheapBusy = false; r.result = null; }
      redraw();
      return r;
    });
  }, [dataUrl, redraw, showRoute]);
  // On unmount (also on a code reload while developing, which runs the cleanup and keeps the refs) the worker is
  // stopped and forgotten, so the next search makes a new one (user 2026-11-23: a stopped worker stayed in the ref
  // and every route search after it waited forever: quest routes and the Route panel).
  useEffect(() => () => { router.current?.terminate(); router.current = null; }, []);
  // Another map version (15a): its own router (the worker loads one map's walk data), made on the next search.
  const routerUrl = useRef(dataUrl);
  useEffect(() => {
    if (routerUrl.current === dataUrl) return;
    routerUrl.current = dataUrl;
    router.current?.terminate();
    router.current = null;
  }, [dataUrl]);
  // The pressure plate box (slice 18): Yes searches again with those helpers, No offers fewer (or none).
  const answerOffer = (yes) => {
    const o = route.offer;
    if (!o) return;
    updateRoute(yes ? { helpers: o.helpers } : { maxHelpers: o.helpers - 1 }, !!routePath.current);
  };
  // Shows the fastest or the cheapest route.
  const pickRoute = (i) => {
    const path = route.result?.routes?.[i]?.path;
    if (!path) return;
    routePath.current = path;
    setRoute((cur) => ({ ...cur, pick: i }));
    showRoute(path);
  };
  // The Oracle needs level 8: search again when the level crosses it.
  const oracleLevel = Number(char.level) >= 8;
  const climb = climbOf(char); // ... and when climbing is switched on or off
  const routeRef = useRef(route);
  routeRef.current = route;
  // ... and when doors are unlocked or locked.
  const doorsKey = `${doors.all}:${doors.open.join(';')}:${[...tileFixes].join(';')}:${[...walkFixes].join(';')}`;
  useEffect(() => {
    if (routeRef.current.from && routeRef.current.to) updateRoute({}, true);
  }, [oracleLevel, climb, doorsKey, updateRoute]); // (updateRoute changes with dataUrl: another map version searches again, 15a)
  // A shared route link (slice 25): opened once the map has loaded, then taken out of the address.
  const linkDone = useRef(false);
  useEffect(() => {
    if (!ready || linkDone.current) return;
    linkDone.current = true;
    const l = readRouteLink();
    clearRouteLink();
    if (!l) return;
    const p = l.points;
    updateRoute({ from: p[0], stops: p.slice(1, -1), to: p[p.length - 1], helpers: l.helpers, maxHelpers: l.helpers,
      wantPick: l.pick, shared: { climb: l.climb, doors: l.doors } });
  }, [ready, updateRoute]);
  // The Share button: the link to this route, with its choices.
  const shareLink = () => routeLink(route, {
    mapId: fixedUrl ? null : mapId,
    climb: route.shared ? route.shared.climb : climbOf(char),
    doors: route.shared?.doors || doors,
  });
  // The panel's ticks: a shared route's own climb, else this browser's (which a shared route leaves alone).
  const panelChar = route.shared ? { ...char, levitate: !!(route.shared.climb & CLIMB_SPELL), parcels: !!(route.shared.climb & CLIMB_PARCELS) } : char;
  const onPanelChar = (c) => {
    if (!route.shared) { setChar(c); return; }
    const climb = climbOf(c);
    setChar({ ...c, levitate: char.levitate, parcels: char.parcels });
    if (climb !== route.shared.climb) updateRoute({ shared: { ...route.shared, climb } }, true);
  };
  const clearRoute = () => { routeSeq.current++; router.current?.cancel(); routePath.current = null; setRoute({ open: false, from: null, stops: [], to: null, result: null, pick: 0, busy: false, shared: null }); redraw(); };

  // Opening a quest (from the list or search; was "I'm on this quest", user 2026-11-21): the view goes to its (last) Reward step,
  // else its last step with a spot, once the guide is loaded; the route through the current part is drawn as always.
  const flyToReward = useRef(null); // the quest's name, until it's flown to
  useEffect(() => {
    const name = flyToReward.current, world = worldRef.current;
    if (!name || !world) return;
    const q = world.quests?.find((x) => x.n === name && x.db);
    if (!q) { flyToReward.current = null; return; }
    const g = guides[q.db.id];
    if (!g) { loadGuide(q); return; }
    if (!g.guide && !g.error) return; // still loading
    flyToReward.current = null;
    const spots = (qg.forMap(world, g.guide)?.steps || []).map((t) => [t, qg.stepPos(world, t)]).filter(([, p]) => p);
    const end = [...spots].reverse().find(([t]) => t.kind === 'reward') || spots[spots.length - 1];
    if (end) jump({ x: end[1][0], y: end[1][1], z: end[1][2] });
  }, [questSel, guides]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- the quest route (13e) ----------
  // The legs of the guide on the map (markQ, as its markers): step to step through its current segment, steps
  // without a spot skipped. [{ step, n (its number, from 1), from, to: [x, y, z], state: 'done' | 'cur' | 'todo' }]
  const questLegs = useMemo(() => {
    const world = worldRef.current;
    if (!ready || !markQ || !markGuide?.steps.length || !world) return null;
    const steps = markGuide.steps, cur = qg.currentIndex(markGuide, markAt);
    const seg = markSeg;
    const legs = [];
    // The segment starts where the one before it ended (user 2026-11-21: its first step had no way to it).
    const first = steps.findIndex((t) => t.segment_id === seg);
    let prev = null, prevStep = null;
    for (let i = first - 1; i >= 0 && !prev; i--) { prev = qg.stepPos(world, steps[i]) || null; prevStep = steps[i]; }
    // After a Go step on another floor than the next spot where the map has no floor change (a hole you make with a
    // pick), the leg starts where you land: the same square on the floors below/above, the first one with a route
    // (user 2026-11-21, Alawar's Vault: from 32040,31636,8 you fall to floor 10).
    const startsFrom = (p, t, to) => {
      if (t?.kind !== 'go' || p[2] === to[2] || world.floorChangeAt(p[0], p[1], p[2])) return [p];
      const out = [p], d = Math.sign(to[2] - p[2]);
      for (let z = p[2] + d; z !== to[2] + d; z += d) out.push([p[0], p[1], z]);
      return out;
    };
    // Key steps (13l): from the step on (also from earlier parts), the door it unlocks is open for this quest's
    // legs; the leg to the step ends on the door square. The map's doors keep their keys.
    const open = [];
    steps.forEach((t, i) => {
      const kd = qg.keyDoor(world, t);
      if (kd && !open.includes(qg.doorUnit(kd))) open.push(qg.doorUnit(kd));
      const pos = t.segment_id === seg && qg.stepPos(world, t);
      if (!pos) return;
      if (prev) legs.push({ step: t, n: i + 1, from: prev, starts: startsFrom(prev, prevStep, pos), to: pos, open: [...open], state: i === cur ? 'cur' : i < cur ? 'done' : 'todo' });
      prev = pos; prevStep = t;
    });
    return { quest: markQ, legs };
  }, [ready, markQ, markGuide, markAt, markSeg]);
  // The legs found (fastest only), by where they go and what the router was told (as the panel searches again).
  // Asked one at a time, and only while the Route panel isn't searching: a leg's search in the shared worker would
  // stop the panel's cheapest search.
  const legBase = `${dataUrl}:${oracleLevel}:${climb}:${doorsKey}`; // (another map version: its own legs, 15a)
  const legKey = (l) => `${l.from}>${l.to}|${l.open.join(';')}|${legBase}`;
  const [legRes, setLegRes] = useState({}); // legKey -> { path } | { error, locked }
  const legBusy = useRef(false);
  const [legRetry, setLegRetry] = useState(0); // bumped when a leg's search was stopped, to ask again
  useEffect(() => {
    if (!questLegs || legBusy.current || route.busy || route.cheapBusy) return;
    const l = questLegs.legs.find((x) => !(legKey(x) in legRes));
    if (!l) return;
    const key = legKey(l), c = charRef.current;
    legBusy.current = true;
    router.current ||= createRouter(dataUrl);
    // No way without other players: then with up to two on pressure plates (slice 18); the step says who stands where.
    const ask = (from, helpers) => router.current.route(from, l.to, speedOf(c), Number(c.level) || 1, legDoors(l), climbOf(c), helpers);
    const tryFrom = ([from, ...more]) => ask(from, 0)
      .then((res) => (res.routes ? res : ask(from, 2).then((r2) => (r2.routes ? r2 : res))))
      .then((res) => (res.routes || !more.length ? res : tryFrom(more)));
    tryFrom(l.starts).then((res) => {
      legBusy.current = false;
      // The worker was stopped mid-search: not a real answer, so don't keep it; search again with a new worker.
      if (res.stopped) { setLegRetry((n) => n + 1); return; }
      setLegRes((all) => ({ ...all, [key]: res.routes ? { path: res.routes[0].path, plates: res.routes[0].plates } : { error: res.error || 'No route found.', locked: res.locked } }));
    });
  }, [questLegs, legRes, legBase, route.busy, route.cheapBusy, dataUrl, legRetry]); // eslint-disable-line react-hooks/exhaustive-deps
  // For draw(): the whole segment's legs, one after another, are drawn as the route (floor-change markers, boat arcs,
  // dashed lines on other floors, see-through; user 2026-11-21: was only the leg to the step you're on), unless the
  // Route panel has a route of its own: that one wins and the legs are plain bright lines.
  // The quest route never touches the Route panel (user 2026-11-20: filling it overwrote your own From/To).
  // A leg without a route leaves a gap (each leg starts with a 'start' entry, which ends a line).
  const questPaths = useRef(null); // [{ path, state }]
  const questCur = useRef(null); // the segment's legs as one path while it's drawn as the route
  useEffect(() => {
    const found = questLegs?.legs.filter((l) => legRes[legKey(l)]?.path).map((l) => ({ path: legRes[legKey(l)].path, state: l.state })) || [];
    questCur.current = found.length && !routePath.current ? found.flatMap((q) => q.path) : null;
    questPaths.current = questCur.current ? [] : found;
    redraw();
  }, [questLegs, legRes, legBase, route]); // eslint-disable-line react-hooks/exhaustive-deps
  // Per step of the guide's quest: the leg to it ({ time, show } | { error, locked } | { busy }; show fits the view to
  // it), the segment's total and Show route (fits the view to all of it).
  const speedNow = speedOf(char);
  const legInfo = questLegs && (() => {
    const byStep = {};
    let total = 0, all = true;
    for (const l of questLegs.legs) {
      const r = legRes[legKey(l)];
      byStep[l.step.id] = !r ? { busy: true } : r.path ? { time: routeTime(r.path, speedNow), show: () => showRoute(r.path), plates: r.plates } : { error: r.error, locked: r.locked };
      if (r?.path) total += byStep[l.step.id].time; else all = false;
    }
    const paths = questLegs.legs.map((l) => legRes[legKey(l)]?.path).filter(Boolean);
    return { quest: questLegs.quest, byStep, total, all, paths, show: paths.length ? () => showRoute(paths.flat()) : null };
  })();
  // The route the map draws as "the route": the Route panel's, else the quest's segment.
  const shownPath = () => routePath.current || questCur.current;

  // Opens an NPC's conversation next to it (or closes it: null).
  const openTalk = useCallback((n) => { talkRef.current = n; setTalkNpc(n); redraw(); }, [redraw]);
  const selectNpc = useCallback((n) => {
    if (n && talkRef.current && n !== talkRef.current) openTalk(null); // another NPC: its conversation closes
    selected.current = n;
    setNpc(n);
    if (n) { setItem(null); setTown(null); selectedDoor.current = null; setDoor(null); selectedMon.current = null; setMon(null); selectedShop.current = null; setShop(null); }
    redraw();
  }, [redraw, openTalk]);
  // Opens the monster window ({ kind | 'all', group }) or closes it (null).
  const selectMonster = useCallback((m) => {
    selectedMon.current = m;
    setMon(m);
    if (m) { setItem(null); setTown(null); selected.current = null; setNpc(null); selectedDoor.current = null; setDoor(null); selectedShop.current = null; setShop(null); }
    redraw();
  }, [redraw]);
  // Opens the quest window for a quest chest, or closes it (null).
  const selectQuest = useCallback((c) => {
    selectedQuest.current = c;
    setQuestSel(c);
    // The quest is in its own panel (13f-0): the right panel's windows stay; opening a quest opens the panel.
    if (c) setQuestsOpen(true);
    redraw();
  }, [redraw]); // eslint-disable-line react-hooks/exhaustive-deps
  // Folding the quest panel in (‹, user 2026-11-24) keeps the open quest: its guide stays on the map.
  const closeQuests = () => setQuestsOpen(false);
  // A Talk step's NPC (13f-0b): go to it, its window and its conversation.
  const talkTo = (n) => { jump({ x: n.p[0], y: n.p[1], z: n.p[2] }); selectNpc(n); openTalk(n); };
  // The development tools (slice 12 spot editing, named locations; only on the dev server) show only to a logged-in
  // editor (user 2026-11-20: players should see a clean quest panel).
  const devTools = !!login.editor;
  // A quest's window: on spot i (going there), or without a spot when it has none (slice 12).
  const goToQuest = useCallback((q) => { flyToReward.current = q.n; selectQuest({ quest: q }); }, [selectQuest]);
  const selectDoor = useCallback((d) => {
    selectedDoor.current = d;
    setDoor(d);
    if (d) { setItem(null); setTown(null); selected.current = null; setNpc(null); selectedMon.current = null; setMon(null); selectedShop.current = null; setShop(null); }
    redraw();
  }, [redraw]);
  // Opens a shop's window (user 2026-11-29), or closes it (null).
  const selectShop = useCallback((sh) => {
    if (sh && talkRef.current) openTalk(null);
    selectedShop.current = sh;
    setShop(sh);
    if (sh) { setItem(null); setTown(null); selected.current = null; setNpc(null); selectedDoor.current = null; setDoor(null); selectedMon.current = null; setMon(null); }
    redraw();
  }, [redraw, openTalk]);
  // Opens a town's window (best place to sell, user 2026-12-05); the NPC, monster, door, shop and item windows close.
  const openTown = (t) => {
    selectNpc(null); selectMonster(null); selectDoor(null); selectShop(null); setItem(null);
    setTown(t);
  };
  // Switching the map version (15a): the other data folder loads in place, the view stays. The NPC, monster, item and
  // door windows close (they show the old map's things); the quest panel, the quest you're on and the Route panel
  // stay and are searched again on the new map. Remembered in the browser and the link (?map=, the hash stays).
  const switchMap = (id) => {
    if (id === mapId) return;
    openTalk(null); selectNpc(null); selectMonster(null); selectDoor(null); selectShop(null); setItem(null); setTown(null);
    monSearch.current = null; hoverLink.current = null; setResults([]);
    setMapId(id);
    try { window.localStorage.setItem('tm-map', id); } catch { /* storage blocked: fine */ }
    if (syncUrl) {
      const u = new URL(window.location.href);
      u.searchParams.set('map', id);
      window.history.replaceState(window.history.state, '', u);
    }
  };
  // The open quest belongs to the old map's quest list: once the new one is loaded, the same quest (by name) there,
  // else the window closes (a quest that isn't on this map version).
  useEffect(() => {
    const world = worldRef.current;
    if (!ready || !world?.quests) return;
    const same = (q) => (q && !world.quests.includes(q) ? world.quests.find((x) => x.n === q.n) || null : q);
    if (questSel?.quest) { const q = same(questSel.quest); if (q !== questSel.quest) selectQuest(q ? { ...questSel, quest: q } : null); }
    if (guideQ) { const q = same(guideQ); if (q !== guideQ) setGuideQ(q); }
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  // Unlocking and locking: the doors are drawn again (open or closed) and the route searched again.
  const setDoors = (st) => {
    doorsRef.current = st;
    setDoorsState(st);
    try { window.localStorage.setItem('tm-doors', JSON.stringify(st)); } catch { /* storage blocked: fine */ }
    // A shared route's doors (slice 25) end here: the route goes on with this browser's doors.
    if (routeRef.current.shared?.doors) setRoute((cur) => (cur.shared ? { ...cur, shared: { ...cur.shared, doors: null } } : cur));
    worldRef.current?.doorsChanged();
    redraw();
  };
  const toggleDoor = (d) => {
    const u = doorUnit(d), st = doorsRef.current;
    setDoors({ ...st, open: st.open.includes(u) ? st.open.filter((x) => x !== u) : [...st.open, u] });
  };

  // ---------- pointer: drag to pan (with a little glide), wheel/pinch to zoom ----------
  const pointers = useRef(new Map());
  const drag = useRef(null);
  const glide = useRef(0);

  const toCanvas = (e) => {
    const r = canvasRef.current.getBoundingClientRect(), k = canvasRef.current.width / r.width;
    return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
  };
  const tileAt = (p) => {
    const v = view.current, s = anim.current.s, c = canvasRef.current;
    return { x: Math.floor(v.x + (p.x - c.width / 2) / s), y: Math.floor(v.y + (p.y - c.height / 2) / s), z: v.z };
  };
  // The tile you see at canvas point p (right-click menu, position readout). Looking at a surface floor above 7, the
  // floors below show through where it has nothing, each one tile further down-right; so it's the highest floor from
  // the view's down to 7 with something on that spot (user 2026-11-20: quest steps added while looking at floor 1
  // landed in the air on floor 1, 6 tiles off, and no route could reach them).
  const seenTileAt = (p) => {
    const t = tileAt(p), v = view.current, world = worldRef.current;
    if (world && v.z < 7) {
      for (let zz = v.z; zz <= 7; zz++) {
        const x = t.x + (v.z - zz), y = t.y + (v.z - zz);
        if (world.tile(x, y, zz) || (world.walk && world.speedAt(x, y, zz))) return { x, y, z: zz };
      }
    }
    return t;
  };

  const onPointerDown = (e) => {
    if (cine.current || (e.button !== 0 && e.pointerType === 'mouse')) return; // (a film playing: no input)
    cancelAnimationFrame(glide.current);
    flight.current = null;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, toCanvas(e));
    if (pointers.current.size === 1) drag.current = { last: toCanvas(e), start: toCanvas(e), moved: false, t: performance.now(), vx: 0, vy: 0 };
    else if (pointers.current.size === 2) {
      const [p, q] = [...pointers.current.values()];
      drag.current = { pinch: Math.hypot(p.x - q.x, p.y - q.y), s0: anim.current.s, zoom0: view.current.zoom };
    }
  };

  // The floor change (or magic forcefield) at canvas point p, for the hover preview and a click to that floor or to
  // where the forcefield leads (with or without a route), zoomed in far enough to see the sprites. Null otherwise.
  // A climb or drop of the shown route (exani hur, parcels; slice 11) that starts on tile (x, y, z), as a floor
  // change [x, y, z, tx, ty, tz, -1], so its arrow can be hovered and clicked like stairs (user). Kept per route.
  const climbCache = useRef({ path: null, list: [] });
  const routeClimbAt = (x, y, z) => {
    const rp = shownPath();
    if (!rp) return null;
    if (climbCache.current.path !== rp) {
      const list = [];
      for (let i = 1; i < rp.length; i++) if (rp[i][3] === 'levitate' || rp[i][3] === 'parcels') list.push([...rp[i - 1].slice(0, 3), ...rp[i].slice(0, 3), -1]);
      climbCache.current = { path: rp, list };
    }
    return climbCache.current.list.find((l) => l[0] === x && l[1] === y && l[2] === z) || null;
  };
  const floorChangeAtPoint = (p) => {
    const world = worldRef.current, v = view.current;
    if (!world?.links || v.zoom < SPRITES_FROM) return null;
    const t = tileAt(p);
    const l = world.floorChangeAt(t.x, t.y, v.z) || world.teleportAt(t.x, t.y, v.z) || routeClimbAt(t.x, t.y, v.z);
    return l && world.floors.includes(l[5]) ? l : null;
  };
  const setHoverLink = (l) => {
    if (l === hoverLink.current) return;
    hoverLink.current = l;
    redraw();
  };

  const onPointerMove = (e) => {
    if (cine.current) return;
    const p = toCanvas(e);
    if (!pointers.current.has(e.pointerId)) {
      const seen = seenTileAt(p);
      setHover(seen);
      plateTipAt(e, seen);
      const l = floorChangeAtPoint(p);
      setHoverLink(l);
      if (e.pointerType === 'mouse') e.currentTarget.style.cursor = stepAtPoint(p) || chestAtPoint(p) || townAtPoint(p) || shopAtPoint(p) || npcAtPoint(p) || searchedAtPoint(p) || monsterAtPoint(p) || doorAtPoint(p) || levelDoorAtPoint(p) || l ? 'pointer' : '';
      return;
    }
    setHoverLink(null);
    pointers.current.set(e.pointerId, p);
    const d = drag.current;
    if (!d) return;
    if (d.pinch && pointers.current.size === 2) {
      // Pinch: follow the fingers smoothly; snap to the nearest zoom step when they lift.
      const [a, b] = [...pointers.current.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const s = Math.max(ZOOMS[0], Math.min(ZOOMS[ZOOMS.length - 1], d.s0 * Math.hypot(a.x - b.x, a.y - b.y) / d.pinch));
      const v = view.current, c = canvasRef.current, old = anim.current.s;
      const wx = v.x + (mid.x - c.width / 2) / old, wy = v.y + (mid.y - c.height / 2) / old;
      anim.current.s = s; v.zoom = s;
      v.x = wx - (mid.x - c.width / 2) / s; v.y = wy - (mid.y - c.height / 2) / s;
      d.mid = mid;
      redraw();
    } else if (!d.pinch) {
      const now = performance.now(), dt = Math.max(1, now - d.t);
      const dx = p.x - d.last.x, dy = p.y - d.last.y;
      if (Math.hypot(p.x - d.start.x, p.y - d.start.y) > 6) d.moved = true;
      d.vx = 0.8 * (dx / dt) + 0.2 * d.vx; d.vy = 0.8 * (dy / dt) + 0.2 * d.vy;
      d.last = p; d.t = now;
      panBy(dx, dy);
    }
  };

  const onPointerUp = (e) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (d?.pinch) {
      const v = view.current, c = canvasRef.current, mid = d.mid || { x: c.width / 2, y: c.height / 2 };
      const s = anim.current.s;
      anim.current.anchor = { sx: mid.x, sy: mid.y, wx: v.x + (mid.x - c.width / 2) / s, wy: v.y + (mid.y - c.height / 2) / s };
      const before = d.zoom0 ?? v.zoom;
      v.zoom = nearestZoom(s);
      mainLevel(before);
      drag.current = null;
      viewChanged();
      return;
    }
    drag.current = null;
    if (d && !d.moved) {
      // MapView: the page may take the click (see the props).
      if (onTileClickRef.current?.(tileAt(toCanvas(e)), e)) return;
      // An exiva waiting for its answer: a click picks the zone you clicked in (user 2026-11-25).
      const waiting = exiva.current.findIndex((r) => !r.ans);
      if (waiting >= 0) {
        const t = seenTileAt(toCanvas(e)), p = exiva.current[waiting].p;
        setExiva(exiva.current.map((r, j) => (j === waiting ? { ...r, ans: exivaAnswer(p[0], p[1], t.x, t.y) } : r)));
        return;
      }
      // A click: open the NPC there, else the monster, else the locked door, else go to the floor a hole, stairs or
      // ladder leads to, else close.
      // A guide step marker (13d-2) is on top of everything: it opens the guide's quest.
      // A hole, stairs or ladder: go to the floor it leads to; a forcefield: to where it leads (Back returns).
      const takeLink = (l) => {
        setHoverLink(null);
        if (worldRef.current.isTeleport(l)) jump({ x: l[3], y: l[4], z: l[5] }, { zoom: view.current.zoom });
        else setFloor(l[5]);
      };
      const st = stepAtPoint(toCanvas(e));
      if (st) {
        const q = stepMarks.current.quest;
        if (selectedQuest.current?.quest !== q) selectQuest({ quest: q });
        // A Talk step's marker sits on its NPC: open the conversation too (13f-0b).
        const sn = st.step.kind === 'talk' && st.step.npc && worldRef.current.npcs?.find((x) => x.n.toLowerCase() === st.step.npc.toLowerCase());
        if (sn) { selectNpc(sn); openTalk(sn); return; }
        // A step marker on another floor (the surface floors show through) only opens the quest: its floor change
        // isn't clickable from here (user 2026-11-23).
        if (st.pos[2] !== view.current.z) return;
        // A step on a hole or stairs (13j drafts put "go down" steps there): the click takes it too (user 2026-11-21).
        const sl = floorChangeAtPoint(toCanvas(e));
        if (sl) { takeLink(sl); return; }
        // No floor change on the clicked tile, but the marker covers its neighbours: a floor change of the drawn
        // route right next to the step (the route ends beside a hole), else, when the step's next spot is on another
        // floor, one floor towards it (a hole you make with a pick isn't on the map: Alawar's Vault, user 2026-11-21).
        const [sx, sy, sz] = st.pos, rp = shownPath();
        if (rp) for (let i = 1; i < rp.length; i++) {
          const a = rp[i - 1];
          if (rp[i][2] !== a[2] && a[2] === sz && Math.abs(a[0] - sx) <= 1 && Math.abs(a[1] - sy) <= 1 && worldRef.current.floors.includes(rp[i][2])) { setHoverLink(null); setFloor(rp[i][2]); return; }
        }
        const marks = stepMarks.current.marks, next = marks.slice(marks.indexOf(st) + 1).find((m) => m.pos);
        if (st.step.kind === 'go' && next && next.pos[2] !== sz) {
          const z = sz + Math.sign(next.pos[2] - sz);
          if (worldRef.current.floors.includes(z)) setFloor(z);
        }
        return;
      }
      const p = toCanvas(e), ch = chestAtPoint(p);
      if (ch) { if (selectedQuest.current?.quest !== ch.quest) selectQuest({ quest: ch.quest }); else setQuestsOpen(true); return; }
      const tw = townAtPoint(p);
      if (tw) { openTown(tw); return; }
      const sh = shopAtPoint(p);
      if (sh) { selectShop(sh); return; }
      const n = npcAtPoint(p), sm = !n && searchedAtPoint(p);
      const m = !n && !sm && monsterAtPoint(p);
      const dr = !n && !sm && !m && (doorAtPoint(p) || levelDoorAtPoint(p)), l = !n && !sm && !m && !dr && floorChangeAtPoint(p);
      // An NPC of the quest you're on opens its conversation straight away (13f-0b, user); others their window.
      if (n) { selectNpc(n); if (questNpcs.current.has(n.n.toLowerCase())) openTalk(n); }
      else if (sm) {
        // A searched monster: on another floor, go to it there (Back returns); then its window.
        if (!sm.here) jump({ x: sm.p[0], y: sm.p[1], z: sm.p[2] }, { zoom: Math.max(view.current.zoom, MAIN_FROM) });
        selectMonster({ kind: sm.kind, group: sm.group });
      }
      else if (m) selectMonster({ kind: m.kind, group: m.group });
      else if (l) takeLink(l);
      else { selectNpc(null); selectMonster(null); selectShop(null); selectDoor(dr || null); }
      return;
    }
    if (d && performance.now() - d.t < 80) {
      // Glide on after a flick, slowing down.
      let { vx, vy } = d, t = performance.now();
      const step = () => {
        const now = performance.now(), dt = now - t; t = now;
        vx *= Math.pow(0.994, dt); vy *= Math.pow(0.994, dt);
        if (Math.hypot(vx, vy) < 0.05) return;
        panBy(vx * dt, vy * dt);
        glide.current = requestAnimationFrame(step);
      };
      glide.current = requestAnimationFrame(step);
    }
  };

  // Wheel: x1.1 a notch, faster when spun (trackpads add up small deltas); Ctrl + wheel: one floor per notch
  // (forward = down). Not passive, so the page neither scrolls nor zooms. Over the minimap too (Ryndean 2026-12-05:
  // "zooming towards where your cursor is on the minimap, like it does for the visual window"): the map zooms around
  // the spot under the mouse there. The minimap follows the map's zoom, so that spot stays under the mouse on the
  // minimap as it does on the map; zoomed all the way out the minimap stands still and the map's frame on it shrinks
  // towards the mouse.
  const wheelAcc = useRef({ v: 0, ctrl: false });
  useEffect(() => {
    const c = canvasRef.current, mc = miniRef.current;
    if (!c) return undefined;
    // around(e): the point on the map's canvas the zoom keeps still (null: the centre).
    const wheel = (around) => (e) => {
      e.preventDefault();
      if (cine.current) return;
      const acc = wheelAcc.current;
      if (acc.ctrl !== e.ctrlKey) { acc.v = 0; acc.ctrl = e.ctrlKey; }
      acc.v += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
      if (Math.abs(acc.v) < 50) return;
      const dir = acc.v < 0 ? 1 : -1;
      acc.v = 0;
      if (e.ctrlKey) { layerBy(dir); return; }
      // Zoom speeds up with the wheel (user 2026-11-27): a slow notch is a fine x1.1; each notch within
      // WHEEL_FAST_MS of the one before (same way) adds 10%, up to x2 a notch.
      const now = performance.now();
      acc.run = acc.dir === dir && now - (acc.t || 0) < WHEEL_FAST_MS ? acc.run + 1 : 0;
      acc.dir = dir; acc.t = now;
      const f = Math.min(2, 1.1 * 1.1 ** acc.run);
      const p = around(e);
      zoomTo(view.current.zoom * f ** dir, p?.x, p?.y);
    };
    const onWheel = wheel(toCanvas);
    // The spot under the mouse on the minimap, where it is on the map's canvas (often outside it).
    const onMiniWheel = wheel((e) => {
      const m = mini.current;
      if (!m) return null;
      const r = mc.getBoundingClientRect(), k = mc.width / r.width, v = view.current, s = anim.current.s;
      const wx = ((e.clientX - r.left) * k - m.ox) / m.sm, wy = ((e.clientY - r.top) * k - m.oy) / m.sm;
      return { x: c.width / 2 + (wx - v.x) * s, y: c.height / 2 + (wy - v.y) * s };
    });
    c.addEventListener('wheel', onWheel, { passive: false });
    mc?.addEventListener('wheel', onMiniWheel, { passive: false });
    return () => {
      c.removeEventListener('wheel', onWheel);
      mc?.removeEventListener('wheel', onMiniWheel);
    };
  }, [zoomTo, layerBy, ready]);

  const onKeyDown = (e) => {
    if (e.target.tagName === 'INPUT' || cine.current) return;
    const c = canvasRef.current, step = Math.min(c.width, c.height) / 4;
    if (e.ctrlKey && ['+', '=', '-'].includes(e.key)) { // Ctrl + +/-: depth, like Ctrl + wheel (not the page zoom)
      e.preventDefault();
      layerBy(e.key === '-' ? -1 : 1);
      return;
    }
    const keys = {
      ArrowLeft: () => panBy(step, 0), ArrowRight: () => panBy(-step, 0),
      ArrowUp: () => panBy(0, step), ArrowDown: () => panBy(0, -step),
      '+': () => zoomBy(1), '=': () => zoomBy(1), '-': () => zoomBy(-1),
      PageUp: () => setFloor(view.current.z - 1), PageDown: () => setFloor(view.current.z + 1),
      Home: goHome,
    };
    if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
  };

  // The minimap: a click moves the map there (same floor and zoom), a drag pulls the map along like dragging the map
  // itself (faster, as the minimap is further out). Hovering shows the position under the mouse.
  const miniDrag = useRef(null);
  const miniPoint = (e) => {
    const c = miniRef.current, r = c.getBoundingClientRect(), k = c.width / r.width;
    return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
  };
  const miniTile = (p) => {
    const m = mini.current;
    return { x: Math.floor((p.x - m.ox) / m.sm), y: Math.floor((p.y - m.oy) / m.sm), z: view.current.z };
  };
  const onMiniDown = (e) => {
    if ((e.button !== 0 && e.pointerType === 'mouse') || !mini.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    cancelAnimationFrame(glide.current);
    const p = miniPoint(e);
    miniDrag.current = { start: p, last: p, moved: false };
  };
  const onMiniMove = (e) => {
    if (!mini.current) return;
    const p = miniPoint(e), d = miniDrag.current;
    setHover(miniTile(p));
    if (!d) return;
    if (!d.moved && Math.hypot(p.x - d.start.x, p.y - d.start.y) < 3 * Math.max(1, Math.round(window.devicePixelRatio || 1))) return;
    d.moved = true;
    const v = view.current, sm = mini.current.sm;
    flight.current = null;
    anim.current.anchor = null;
    v.x -= (p.x - d.last.x) / sm; v.y -= (p.y - d.last.y) / sm;
    d.last = p;
    viewChanged();
  };
  const onMiniUp = (e) => {
    const d = miniDrag.current;
    miniDrag.current = null;
    if (!d || d.moved || e.type === 'pointercancel' || !mini.current) return;
    const v = view.current;
    goTo(miniTile(miniPoint(e)), { zoom: v.zoom, cut: v.cut });
  };

  // ---------- search ----------
  // The Route button (user 2026-12-05: people search a place, or move the map to it, then open the route window to
  // plan from where they are): an empty route gets a destination, the last searched place if it's still on screen,
  // else the tile in the middle of the map you see (not zoomed far out: that middle is just somewhere).
  const lastPlace = useRef(null); // { label, pos } of the last search pick with a place
  const openRoute = () => {
    const r = routeRef.current;
    if (r.open || r.from || r.to || r.stops?.length) { setRoute((cur) => ({ ...cur, open: true })); return; }
    const c = canvasRef.current, v = view.current, s = anim.current.s, left = coverPx();
    const lp = lastPlace.current;
    let to = null;
    if (c && lp) {
      const [x, y, z] = lp.pos, d = Math.min(v.z, 7) - Math.min(z, 7); // surface floors are drawn shifted
      const px = (x - d + 0.5 - v.x) * s + c.width / 2, py = (y - d + 0.5 - v.y) * s + c.height / 2;
      const sameFloor = z === v.z || (z <= 7 && v.z <= 7);
      if (sameFloor && px >= left && px <= c.width && py >= 0 && py <= c.height) to = lp;
    }
    if (!to && c && v.zoom >= SPRITES_FROM) {
      const t = seenTileAt({ x: (left + c.width) / 2, y: c.height / 2 });
      to = { label: [t.x, t.y, t.z].join(', '), pos: [t.x, t.y, t.z] };
    }
    if (to) updateRoute({ to });
    else setRoute((cur) => ({ ...cur, open: true }));
  };
  const onQuery = (text) => {
    setQuery(text);
    if (!text.trim() && monSearch.current != null) { monSearch.current = null; redraw(); } // clearing the search ends it
    setResults(worldRef.current ? worldRef.current.search(text) : []);
    setActive(0);
  };
  // Opens a search result: flies there (and opens the NPC), or opens the item window.
  const pick = (r) => {
    if (!r) return;
    setResults([]);
    setQuery(r.name);
    // Remembered for the Route button: an empty Route panel gets it as its destination (user 2026-12-05).
    const p = r.pos ? [r.pos.x, r.pos.y, r.pos.z] : r.npc?.p || r.place?.go || r.place?.p;
    lastPlace.current = p && r.kind !== 'Item' && r.kind !== 'Monster' && r.kind !== 'Quest' ? { label: r.name.slice(0, 60), pos: p } : null;
    monSearch.current = r.kind === 'Monster' ? r.mon : null;
    if (r.kind === 'Monster') { fitMonsters(r.mon); return; }
    if (r.kind === 'Quest') { goToQuest(r.quest); return; }
    redraw();
    if (r.kind === 'Position') jump(r.pos);
    else if (r.kind === 'NPC' || r.kind === 'Bank') { jump({ x: r.npc.p[0], y: r.npc.p[1], z: r.npc.p[2] }); selectNpc(r.npc); }
    else if (r.kind === 'Depot' || r.kind === 'Location' || r.kind === 'House') jump({ x: r.place.p[0], y: r.place.p[1], z: r.place.p[2] });
    else if (r.kind === 'Item') { selectNpc(null); selectDoor(null); setItem(r.item); }
    else {
      // A town or place: an overview with the roofs on, from its temple (the surface, unless it's underground).
      const [x, y, z] = r.place.p;
      jump({ x, y, z: z > 7 ? z : 7 }, { zoom: 16, cut: 0 });
      if (r.place.k === 'town') openTown(r.place);
    }
  };
  const onSearchKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(results.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Escape') setResults([]);
  };
  const onSearch = (e) => {
    e.preventDefault();
    pick(results[active] || worldRef.current?.search(query)[0]);
  };

  const world = ready ? worldRef.current : null; // only once loaded: a half-loaded map has no floors, places, ... yet
  const skin = { '--tm-stone': `url(${dataUrl}/stone.png)`, '--tm-gui': `url(${dataUrl}/gui.png)` };
  if (error) return <div className="tm tm-loading" style={{ height }}>Could not load the map: {error}</div>;

  return (
    <div className="tm" style={{ ...skin, height }}>
      {/* The quest panel (13f-0): the quest list and the open quest, left of the map (the right panel is too narrow
          for steps and dialogs). Open until closed; the map gets narrower. Folded in, a › tab on the left edge folds
          it out (user 2026-11-24: replaces the Quests button). */}
      {/* Spells (slice 22b) next to it; the one that is open has its ‹ in its title instead. */}
      {!(questsOpen || spellsOpen || cinemaOpen) && ready && (
        <div className="tm-fold-outs" style={{ zoom: uiScale / dpr }}>
          <button type="button" className="tm-fold-out" onClick={() => setQuestsOpen(true)}
            title={questSel ? `Quests: ${questSel.quest.n}` : 'Quests'} aria-label="Fold the quest panel out">Quests ›</button>
          <button type="button" className="tm-fold-out" onClick={openSpells} title="Spellbook: which spells you can learn, where and for how much" aria-label="Open the spellbook">Spells ›</button>
          {cinemaOn && <button type="button" className="tm-fold-out" onClick={openCinema} title="Cinematic mode: camera moves over the map to record, for films (turned off in Settings)" aria-label="Open the cinematic mode">Cinema ›</button>}
        </div>
      )}
      {cinemaOpen && world && (
        <div className="tm-side tm-left" ref={leftRef} style={{ zoom: uiScale / dpr }}>
          <CinemaPanel
            world={world} cinema={cinema} onChange={setCinema} onAdd={cineAdd} onAddGame={() => cineAddGame()} onGo={cineGo}
            onPlay={playCinema} busy={cineBusy} onClose={() => setCinemaOpen(false)}
          />
        </div>
      )}
      {spellsOpen && world && (
        <div className="tm-side tm-left" style={{ zoom: uiScale / dpr }}>
          <SpellBook world={world} onClose={() => setSpellsOpen(false)} onNpc={(n) => { jump({ x: n.p[0], y: n.p[1], z: n.p[2] }); selectNpc(n); }} />
        </div>
      )}
      {questsOpen && (
        <div className="tm-side tm-left" ref={leftRef} style={{ zoom: uiScale / dpr }}>
          {world && ready && !questSel && (
            <QuestList
              world={world} selected={questSel?.quest} done={done} onPick={goToQuest} onClose={closeQuests}
              chars={charList} onCharPick={(id) => charDo(chars.setCurrentChar, id)} onCharAdd={() => charDo(chars.addChar)}
              onCharRename={(id, name) => charDo(chars.renameChar, id, name)} onCharDelete={(id) => charDo(chars.deleteChar, id)}
              login={dbCfg ? login : null} onLogIn={() => logIn(dbCfg)} onLogOut={() => logOut(dbCfg)}
            />
          )}
          {questSel && world && (
            <QuestWindow
              key={charList.cur} charName={charList.list.length > 1 ? charList.list.find((x) => x.id === charList.cur)?.name : null}
              world={world} chest={questSel} isDone={done.has(questDoneKey(questSel.quest))} onDone={() => toggleDone(questSel.quest)}
              onSave={login.editor ? saveDbQuest : null} onDelete={login.editor ? deleteDbQuest : null}
              guide={dbCfg && questSel.quest.db ? {
                guide: guide?.quest === questSel.quest ? qg.forMap(world, guide.guide) : null, error: guide?.quest === questSel.quest ? guide.error : null,
                versions: fixedUrl ? [] : maps.map((m) => m.label), mapLabel, otherLabel,
                ed: guideEd, editStep, setEditStep, onGo: (p) => jump({ x: p[0], y: p[1], z: p[2] }),
                at: atOf(questSel.quest.db.id), setAt: (id) => { setViewSeg(null); setAt(questSel.quest.db.id, id); },
                // The segment on the map (only for the guide on the map), and a click on a step shows its segment.
                seg: markQ?.db.id === questSel.quest.db.id ? markSeg : null,
                onSeg: (seg) => setViewSeg({ q: questSel.quest.db.id, seg }),
                legs: legInfo?.quest.db.id === questSel.quest.db.id ? legInfo : null,
                // "Route here": the Route panel's To becomes the step (your own From stays), only when asked (13e).
                onRouteTo: (label, pos) => updateRoute({ to: { label: label.slice(0, 60), pos } }),
              onTalk: talkTo,
              } : null}
              onItem={(id) => setItem({ id, fluid: null })} onClose={closeQuests} onBack={() => selectQuest(null)}
            />
          )}
        </div>
      )}
      <div className={`tm-map${staged ? ' tm-stage' : ''}`} ref={wrapRef} tabIndex={0} onKeyDown={onKeyDown}>
        <canvas
          ref={canvasRef} className="tm-canvas"
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
          onPointerLeave={(e) => { setHover(null); setHoverLink(null); plateTipAt(e, null); }}
          onContextMenu={(e) => {
            e.preventDefault();
            if (cine.current) return;
            const r = wrapRef.current.getBoundingClientRect(), t = seenTileAt(toCanvas(e));
            setMenu({ x: e.clientX - r.left, y: e.clientY - r.top, tile: [t.x, t.y, t.z] });
          }}
        />
        {!ready && <div className="tm-loading">Loading map...</div>}
        {staged && cineBusy && <div className="tm-cine-loading">{cineBusy}</div>}
        {plateTip && (() => {
          const { p, onPlate } = plateTip;
          // On a plate: where it opens the way; elsewhere: the plate (its first, for Demon Helmet's two).
          const there = (onPlate ? (p.links[0] || p.walk[0]) : p.lever || p.plates[0]).slice(0, 3);
          const go = () => { plateTipHold.current = false; setPlateTip(null); jump({ x: there[0], y: there[1], z: there[2] }, { zoom: Math.max(view.current.zoom, SPRITES_FROM) }); };
          const route = () => { plateTipHold.current = false; setPlateTip(null); updateRoute({ to: { label: `${p.n} (${onPlate ? 'way' : p.lever ? 'lever' : 'plate'})`, pos: there } }); };
          return (
            <div className="tm-menu-at" style={{ left: plateTip.x + 12, top: plateTip.y + 12 }}>
              <div
                className="tm-menu tm-plate-tip" style={{ zoom: uiScale / dpr }}
                onMouseEnter={() => { plateTipHold.current = true; clearTimeout(plateTipTimer.current); plateTipTimer.current = 0; }}
                onMouseLeave={() => { plateTipHold.current = false; setPlateTip(null); }}
              >
                <div className="tm-plate-tip-name">{p.n}</div>
                <div>{p.lever ? (onPlate
                  ? <>Lever: pulling it opens the way at {there.join(', ')}.</>
                  : <>Opened by pulling the lever at {there.join(', ')}.</>) : onPlate
                  ? <>Pressure plate: {p.helpers === 2 ? 'with someone on both plates' : 'while someone stands here'}, the way opens at {there.join(', ')}.</>
                  : <>Only open with {plateText(p).replace(/ \([^)]*\)$/, '')}.</>}</div>
                <div className="tm-route-actions">
                  <button type="button" className="tm-btn" onClick={go}>{onPlate ? 'Go to the way' : p.lever ? 'Go to the lever' : 'Go to the plate'}</button>
                  <button type="button" className="tm-btn" onClick={route}>Route there</button>
                </div>
              </div>
            </div>
          );
        })()}
        {/* Exiva zones on: a close button in the map's top-right corner, at every zoom (user 2026-11-25). */}
        {exivas.length > 0 && (
          <div className="tm-exiva-bar" style={{ zoom: uiScale / dpr }}>
            <div className="tm-exiva-head">
              <span>Exiva{exivaMask.current?.land && exivas.some((r) => r.ans) ? ` · about ${roundTiles(exivaMask.current.tiles)} tiles left` : ''}</span>
              <button type="button" className="tm-close" onClick={clearExiva} title="Clear exiva" aria-label="Clear exiva">×</button>
            </div>
            {/* Each cast: its answer (picked here, or by clicking its zone on the map), and a x to drop it. */}
            {/* Two short lists instead of one of 25 (user 2026-11-26): distance first, then the direction. A
                distance without a direction yet is kept in `band` and the cast still waits for its answer. */}
            {exivas.map((r, i) => {
              const band = r.ans ? r.ans.band : r.band ?? '';
              const set = (patch) => setExiva(exivas.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
              <div key={i} className="tm-exiva-row">
                <span className="tm-exiva-n">{i + 1}</span>
                <select
                  className="tm-input" value={band} aria-label="Distance"
                  onChange={(e) => {
                    const b = +e.target.value;
                    if (b === 0) set({ band: 0, ans: { band: 0, dir: -1 } });
                    else set({ band: b, ans: r.ans && r.ans.dir >= 0 ? { band: b, dir: r.ans.dir } : null });
                  }}
                >
                  {band === '' && <option value="">Distance</option>}
                  {EXIVA_DISTANCES.map((d, k) => <option key={k} value={k}>{d}</option>)}
                </select>
                {band !== 0 && (
                  <select
                    className="tm-input" value={r.ans ? r.ans.dir : ''} aria-label="Direction" disabled={band === ''}
                    onChange={(e) => set({ ans: { band, dir: +e.target.value } })}
                  >
                    {!r.ans && <option value="">Direction</option>}
                    {EXIVA_DIRS.map((d, k) => <option key={k} value={k}>{d}</option>)}
                  </select>
                )}
                <button type="button" className="tm-close" onClick={() => setExiva(exivas.filter((_, j) => j !== i))} title="Drop this exiva" aria-label="Drop this exiva">×</button>
              </div>
              );
            })}
            {exivas.some((r) => r.ans) && exivaMask.current?.left === 0 && (
              <div className="tm-exiva-note">No place fits every answer. Did they move?</div>
            )}
            {/* Slice 2: where to cast next, best first, with the share of the lit area it should leave. */}
            {exivaNext.length > 0 && (
              <div className="tm-exiva-next">
                <div>Next exiva from:</div>
                {exivaNext.map(({ stop, left, rides, gold }) => (
                  <button type="button" key={stop.p.join()} className="tm-btn" onClick={() => startExiva(stop.p)} title={`Go there and exiva: ${stop.p.join(', ')}${gold ? ` (${gold} gold by boat/carpet)` : ''}`}>
                    {stop.name} <span className="tm-exiva-left">~{Math.max(1, Math.round(left * 100))}% · {rides == null ? 'no boat' : rides === 0 ? 'walk' : `${rides} ride${rides > 1 ? 's' : ''}`}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {talkNpc && world && <NpcTalk world={world} npc={talkNpc} raw={!!login.editor} elRef={talkEl} zoom={uiScale / dpr} onResize={redraw} onClose={() => openTalk(null)} />}
        {menu && (
          <>
            <div className="tm-menu-catcher" onPointerDown={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} />
            <div className="tm-menu-at" style={{ left: menu.x, top: menu.y }}>
            <div className="tm-menu" style={{ zoom: uiScale / dpr }}>
              {menu.adding ? (
                // A name for this square: Enter or Add saves it, Escape cancels.
                <form className="tm-menu-add" onSubmit={(e) => { e.preventDefault(); if (locName.trim()) saveLocation({ add: { n: locName.trim(), p: menu.tile } }); setMenu(null); }}>
                  <input
                    className="tm-input" autoFocus value={locName} maxLength={60} placeholder="Name of this location"
                    onChange={(e) => setLocName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setMenu(null); }}
                  />
                  <button type="submit" className="tm-btn" disabled={!locName.trim()}>Add</button>
                </form>
              ) : [
                ['Route from here', () => updateRoute({ from: { label: menu.tile.join(', '), pos: menu.tile } })],
                ['Route to here', () => updateRoute({ to: { label: menu.tile.join(', '), pos: menu.tile } })],
                // With a quest open (user 2026-11-24): from here to the quest's first step with a spot (a Talk step: its
                // NPC), e.g. you're idling in Edron and want to get to the start of the Fanfare Quest.
                ...(() => {
                  const start = markGuide?.steps.map((t) => qg.stepPos(world, t)).find(Boolean);
                  if (!start) return [];
                  const name = markQ.n.replace(/ Quest$/, '');
                  return [[`Route to the start of ${name}`, () => updateRoute({
                    from: { label: menu.tile.join(', '), pos: menu.tile },
                    to: { label: `Start of ${name}`.slice(0, 60), pos: start },
                  })]];
                })(),
                // Stops (slice 19a): the destination becomes the last stop and this square the new destination.
                ...(route.from && route.to && route.stops.length < MAX_STOPS
                  ? [['Add destination here', () => updateRoute({ stops: [...route.stops, route.to], to: { label: menu.tile.join(', '), pos: menu.tile } })]] : []),
                ...(route.from || route.to ? [['Clear route', clearRoute]] : []),
                // Exiva zones (user 2026-11-25): zoomed out so the "to the" squares and a bit of "far" fit.
                // With exivas on it adds one (user 2026-11-27: it looked like it started over; a friend's exiva is added the same way).
                // One still waiting for its answer is moved, not added to (user 2026-11-27).
                [exivas.some((r) => !r.ans) ? 'Move exiva here' : exivas.length ? 'Add exiva here' : 'Exiva here', () => startExiva(menu.tile)],
                // Cinematic mode open: a shot of the game's view from this tile.
                ...(cinemaOpen ? [['Game view here', () => cineAddGame(menu.tile)]] : []),
                ...(exivas.length ? [['Clear exiva', clearExiva]] : []),
                // Editors (14a): a locked door on the map that just opens is marked "Not locked" for everyone.
                ...(login.editor && dbCfg && world?.allDoorAt?.has(menu.tile.join(','))
                  ? (tileFixes.has(menu.tile.join(','))
                    ? [['Locked again', () => markPassable(menu.tile, false)]]
                    : [['Not locked', () => markPassable(menu.tile, true)]])
                  : []),
                // Editors (14b): a blocked tile (water where a lever bridge goes, a wall...) becomes walkable for routes.
                ...(login.editor && dbCfg && world?.walk && !world?.allDoorAt?.has(menu.tile.join(','))
                  ? (walkFixes.has(menu.tile.join(','))
                    ? [['Not walkable again', () => markWalkable(menu.tile, false)]]
                    : (!world.speedAt(...menu.tile) ? [['Make walkable', () => markWalkable(menu.tile, true)]] : []))
                  : []),
                ...(devTools && world?.customEditable ? [['Add location here', () => { setLocName(''); setMenu({ ...menu, adding: true }); }, true]] : []),
                ...(guideEd && !guide.guide.missing ? [[`Add step here (${guide.quest.n.replace(/ Quest$/, '')})`, () => addGuideStep({ kind: 'go', x: menu.tile[0], y: menu.tile[1], z: menu.tile[2] })]] : []),
                // A Reward step (database step 6): the chest's spot; the object is the item on that tile when there is one.
                // A Key step (13l, database step 16) on a locked door: "Use key N on the door"; the quest route goes through it from then on.
                ...(guideEd && !guide.guide.missing && world?.allDoorAt?.has(menu.tile.join(',')) ? [['Add key step here', () => addGuideStep({ kind: 'key', x: menu.tile[0], y: menu.tile[1], z: menu.tile[2] })]] : []),
                ...(guideEd && !guide.guide.missing ? [['Add reward step here', () => addGuideStep({ kind: 'reward', x: menu.tile[0], y: menu.tile[1], z: menu.tile[2], object: topItemAt(menu.tile) })]] : []),
                ...(guideEd && editStep ? [['Move step here', () => moveEditStep(menu.tile)]] : []),
                ...(devTools && world?.customEditable ? world.customAt(...menu.tile).map((n) => [`Remove '${n}'`, () => saveLocation({ remove: { n, p: menu.tile } })]) : []),
              ].map(([label, act, keepOpen]) => (
                <button type="button" key={label} className="tm-menu-item" onClick={() => { if (!keepOpen) setMenu(null); act(); }}>{label}</button>
              ))}
            </div>
            </div>
          </>
        )}
      </div>
      <div className="tm-side" style={{ zoom: uiScale / dpr }}>
        <div className="tm-panel tm-mini-panel">
          <canvas
            ref={miniRef} className="tm-mini" width={MINI_W * uiScale} height={MINI_H * uiScale} style={{ width: MINI_W, height: MINI_H }}
            title="Minimap: click to go there, drag to move the map"
            onPointerDown={onMiniDown} onPointerMove={onMiniMove} onPointerUp={onMiniUp} onPointerCancel={onMiniUp}
            onPointerLeave={() => setHover(null)}
          />
          <div className="tm-mini-row">
            <div className="tm-nav">
              <button type="button" className="tm-gbtn tm-gbtn-zoomout" onClick={() => zoomBy(-1)} disabled={ui.zoom === ZOOMS[0]} title="Zoom out (-)" aria-label="Zoom out" />
              <button type="button" className="tm-gbtn tm-gbtn-up" onClick={() => setFloor(ui.z - 1)} disabled={!world?.floors?.includes(ui.z - 1)} title="Floor up (Page Up)" aria-label="Floor up" />
              <button type="button" className="tm-gbtn tm-gbtn-zoomin" onClick={() => zoomBy(1)} disabled={ui.zoom === ZOOMS[ZOOMS.length - 1]} title="Zoom in (+)" aria-label="Zoom in" />
              <button type="button" className="tm-gbtn tm-gbtn-down" onClick={() => setFloor(ui.z + 1)} disabled={!world?.floors?.includes(ui.z + 1)} title="Floor down (Page Down)" aria-label="Floor down" />
            </div>
            <div className="tm-info">
              <div>Floor {ui.z}{ui.z === 7 ? ' (ground)' : ui.z < 7 ? ` (+${7 - ui.z})` : ` (-${ui.z - 7})`}</div>
              <div title="Ctrl + mouse wheel (or Ctrl + +/-): a floor down (forward) or up (backward)">
                {ui.z > 7 || ui.cut >= ui.z ? 'This floor only' : ui.cut ? `Layers from floor ${ui.cut}` : 'All layers'}
              </div>
              <div className="tm-pos">{hover ? `${hover.x}, ${hover.y}, ${hover.z}` : ' '}</div>
            </div>
          </div>
          {/* Back and Home under the minimap (user 2026-11-24; were in the search box) */}
          <div className="tm-mini-btns">
            <button type="button" className="tm-btn" onClick={goBack} disabled={!backCount} title="Back to where you were (or the browser's back key)">Back</button>
            <button type="button" className="tm-btn" onClick={goHome} title="Show the whole world (Home key)">Home</button>
          </div>
        </div>
        <form className="tm-panel tm-goto" onSubmit={onSearch} role="search">
          <div className="tm-search-head">
            <label htmlFor="tm-search">Search</label>
          </div>
          <input
            id="tm-search" className="tm-input" value={query} placeholder="Town, NPC, bank, item or x, y, z"
            onChange={(e) => onQuery(e.target.value)} onKeyDown={onSearchKey} onBlur={() => setTimeout(() => setResults([]), 150)}
            onFocus={() => query && onQuery(query)} spellCheck={false} autoComplete="off"
          />
          {results.length > 0 && (
            <div className="tm-results" role="listbox">
              {results.map((r, i) => (
                <button
                  type="button" key={`${r.kind}:${r.name}:${i}`} role="option" aria-selected={i === active}
                  className={i === active ? 'tm-result tm-active' : 'tm-result'}
                  onMouseDown={(e) => { e.preventDefault(); pick(r); }} onMouseEnter={() => setActive(i)}
                >
                  <span className="tm-offer-name">{r.name}</span>
                  <span className="tm-result-kind" title={r.house}>{r.kind}</span>
                </button>
              ))}
            </div>
          )}
          {/* Route and Quests on their own row: with Back and Home they don't fit the panel's width */}
          <div className="tm-goto-tools">
            <button type="button" className="tm-btn" onClick={openRoute} title="Plan a route (or right-click the map). An empty route starts with the place you searched or are looking at as To">Route</button>
            <button type="button" className="tm-btn" onClick={() => setSettingsOpen(true)} title="Settings: the map version and what the map shows">Settings</button>
            <button type="button" className="tm-btn tm-help-btn" onClick={() => setHelpOpen((o) => !o)} title="Help: a short tour of what the map can do" aria-label="Help">?</button>
          </div>
        </form>
        {locNote && <div className="tm-panel tm-error">{locNote}</div>}
        {route.open && world && (
          <RoutePanel
            world={world} route={route} char={panelChar} onChar={onPanelChar} onShare={shareLink}
            onFrom={(pt) => updateRoute({ from: pt })} onTo={(pt) => updateRoute({ to: pt })}
            onSwap={() => updateRoute({ from: route.to, stops: [...route.stops].reverse(), to: route.from })}
            onPoints={(pts) => updateRoute({ from: pts[0], stops: pts.slice(1, -1), to: pts[pts.length - 1] })}
            onShow={() => showRoute(route.result?.routes?.[route.pick]?.path)} onPick={pickRoute}
            onClose={clearRoute} doorsAll={route.shared?.doors ? route.shared.doors.all : doors.all} onDoorsAll={(all) => setDoors({ ...doors, all })} onOffer={answerOffer}
          />
        )}
        {mon && world && (
          <MonsterWindow
            world={world} sel={mon} onPick={(kind) => selectMonster({ ...mon, kind })}
            onItem={(id) => setItem({ id, fluid: null })} onClose={() => selectMonster(null)}
          />
        )}
        {door && world && (
          <DoorWindow
            world={world} door={door} open={doorOpen(doors, door)} all={doors.all}
            same={door.key ? world.doors.filter((x) => x.key === door.key).length : 1}
            onToggle={() => toggleDoor(door)} onAll={(all) => setDoors({ ...doors, all })} onClose={() => selectDoor(null)}
          />
        )}
        {npc && world && (
          <NpcWindow
            world={world} npc={npc} onClose={() => selectNpc(null)} onTravel={(t) => jump({ x: t[2], y: t[3], z: t[4] })}
            onRoute={() => updateRoute({ to: { label: npc.n, pos: npc.p } })} onTalk={() => openTalk(npc)}
            addStepTo={guideEd && !guide.guide.missing ? guide.quest.n : null} onAddStep={() => addGuideStep({ kind: 'talk', npc: npc.n, x: npc.p[0], y: npc.p[1], z: npc.p[2] })}
          />
        )}
        {shop && (
          <ShopWindow
            shop={shop} cfg={dbCfg} editor={!!login.editor} onClose={() => selectShop(null)}
            onRoute={() => updateRoute({ to: { label: shop.name, pos: shop.p } })}
            onRating={(rt) => { shop.rating = rt; const sh = shopsRef.current.find((x) => x.id === shop.id); if (sh) sh.rating = rt; redraw(); }}
          />
        )}
        {town && world && (
          <TownWindow
            world={world} town={town} notLoot={notLoot} onNotLoot={login.editor ? markNotLoot : null} onClose={() => setTown(null)} onItem={(id) => setItem({ id, fluid: null })}
            onNpc={(n) => { jump({ x: n.p[0], y: n.p[1], z: n.p[2] }); selectNpc(n); }}
          />
        )}
        {item && world && (
          <ItemWindow
            world={world} item={item} onClose={() => setItem(null)} notLoot={notLoot} onNotLoot={login.editor ? markNotLoot : null}
            onNpc={(n) => { jump({ x: n.p[0], y: n.p[1], z: n.p[2] }); selectNpc(n); }}
          />
        )}
      </div>
      {/* Settings (user 2026-11-24): a popup over the map; the map version moved here from under the minimap
          (players hardly switch). A click outside or × closes it. */}
      {helpOpen && <HelpWindow style={{ zoom: uiScale / dpr }} onClose={() => setHelpOpen(false)} />}
      {settingsOpen && (
        <>
          <div className="tm-menu-catcher" onPointerDown={() => setSettingsOpen(false)} />
          <div className="tm-panel tm-window tm-settings" style={{ zoom: uiScale / dpr }} role="dialog" aria-label="Settings"
            onKeyDown={(e) => { if (e.key === 'Escape') setSettingsOpen(false); }}>
            <div className="tm-window-title">
              <span className="tm-window-name">Settings</span>
            </div>
            <div className="tm-window-body">
              {!fixedUrl && maps.length > 1 ? (
                <div className="tm-section">
                  <div className="tm-section-title">Map version</div>
                  <div className="tm-ver" role="group" aria-label="Map version">
                    {maps.map((m) => (
                      <button
                        key={m.id} type="button" className={`tm-btn${m.id === mapId ? ' tm-btn-on' : ''}`} aria-pressed={m.id === mapId}
                        onClick={() => switchMap(m.id)} title={`Show the Tibia ${m.label} map`}
                      >{m.label}</button>
                    ))}
                  </div>
                  <div className="tm-muted">Quests, NPCs and monsters follow the version.</div>
                </div>
              ) : null}
              <div className="tm-section">
                <div className="tm-section-title">Show on the map</div>
                <label className="tm-check" title="What the map draws over the game world: names, NPCs popping out, shops, spawn amounts and timers, quest hints, door keys. Turn it off to see the world as the game shows it, e.g. to record it; what's ticked below is kept.">
                  <input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} />
                  <span>Labels and markers</span>
                  <button
                    type="button" className="tm-fold-btn" aria-expanded={labelsOpen}
                    title={labelsOpen ? 'Fold the settings under it closed' : 'Fold the settings under it open'}
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); setLabelsOpen((o) => !o); }}
                  >{labelsOpen ? '▾' : '▸'}</button>
                </label>
                {labelsOpen && (<>
                <label className={`tm-check tm-check-sub${showLabels ? '' : ' tm-check-off'}`} title="Town names over the zoomed-out map">
                  <input type="checkbox" checked={showTownNames} disabled={!showLabels} onChange={(e) => setShowTownNames(e.target.checked)} />
                  <span>Town names</span>
                </label>
                <label className={`tm-check tm-check-sub${showLabels ? '' : ' tm-check-off'}`} title="Each NPC's name above it">
                  <input type="checkbox" checked={showNpcNames} disabled={!showLabels} onChange={(e) => setShowNpcNames(e.target.checked)} />
                  <span>NPC names</span>
                </label>
                <label className={`tm-check tm-check-sub${showLabels ? '' : ' tm-check-off'}`} title="NPCs and monsters drawn larger than in the game when zoomed out, NPCs over roofs and faded from other floors, one monster for several. Off: only where the game would show them, each on its own tile at its real size.">
                  <input type="checkbox" checked={creaturesPopOut} disabled={!showLabels} onChange={(e) => setCreaturesPopOut(e.target.checked)} />
                  <span>Creatures pop out</span>
                </label>
                <label className={`tm-check tm-check-sub${showLabels ? '' : ' tm-check-off'}`} title="Player shops: the owner behind the counter, with the shop's name and rating">
                  <input type="checkbox" checked={showShops} disabled={!showLabels} onChange={(e) => setShowShops(e.target.checked)} />
                  <span>Shops</span>
                </label>
                <label className={`tm-check tm-check-sub${showLabels ? '' : ' tm-check-off'}`} title="How many monsters a spawn marker stands for (3x)">
                  <input type="checkbox" checked={showSpawnAmounts} disabled={!showLabels} onChange={(e) => setShowSpawnAmounts(e.target.checked)} />
                  <span>Spawn amounts</span>
                </label>
                <label className={`tm-check tm-check-sub${showLabels ? '' : ' tm-check-off'}`} title="How long a killed monster takes to come back, in seconds, from the map's spawn file, above the monsters">
                  <input type="checkbox" checked={showSpawnTimes} disabled={!showLabels} onChange={(e) => setShowSpawnTimes(e.target.checked)} />
                  <span>Spawn timers</span>
                </label>
                <label className={`tm-check tm-check-sub${showLabels ? '' : ' tm-check-off'}`} title="Pressure plates and levers that open a way (gold rings, and an arrow with a star where a way opens), and a pick on hidden mud holes">
                  <input type="checkbox" checked={showQuestHints} disabled={!showLabels} onChange={(e) => setShowQuestHints(e.target.checked)} />
                  <span>Quest hints</span>
                </label>
                <label className={`tm-check tm-check-sub${showLabels ? '' : ' tm-check-off'}`} title="The key a locked door needs, over the door (click it for the door)">
                  <input type="checkbox" checked={showDoorKeys} disabled={!showLabels} onChange={(e) => setShowDoorKeys(e.target.checked)} />
                  <span>Door keys</span>
                </label>
                </>)}
                <label className="tm-check" title="Tiles with the map's refresh flag: restored at server save, so items left there are cleared. Items stay on tiles without the colour.">
                  <input type="checkbox" checked={showRefresh} onChange={(e) => setShowRefresh(e.target.checked)} />
                  <span>Refresh tiles</span>
                </label>
                {showRefresh && world && world.refresh === null && <div className="tm-muted">This map version has no refresh data.</div>}
                <label className="tm-check" title="Who rents each house on Project Fibula, shown in the house (from the Project Fibula stats API, updated once a day)">
                  <input type="checkbox" checked={showHouses} onChange={(e) => setShowHouses(e.target.checked)} />
                  <span>Players in houses</span>
                </label>
                {showHouses && houseNote && <div className="tm-muted">{houseNote}</div>}
                <div className="tm-muted">Coloured tiles are reset at server save; items stay on the others.{world?.map?.refreshBorrowed ? ' This map has none of its own and borrows them from another version.' : ''}</div>
              </div>
              <div className="tm-section">
                <div className="tm-section-title">Films</div>
                <label className="tm-check" title="Camera moves over the map (pans, frog leaps, dives through floors) played in a clean frame to record with OBS">
                  <input type="checkbox" checked={cinemaOn} onChange={(e) => setCinemaOn(e.target.checked)} />
                  <span>Cinematic mode</span>
                </label>
                <div className="tm-muted">Experimental. While it's on, a Cinema tab next to Quests and Spells opens it.</div>
              </div>
            </div>
            <div className="tm-settings-buttons">
              <button type="button" className="tm-btn" onClick={() => setSettingsOpen(false)}>Ok</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

