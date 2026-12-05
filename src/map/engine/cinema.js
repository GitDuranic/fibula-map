// Cinematic mode (Ryndean 2026-12-04, for film makers): a list of shots the camera moves through, played back in a
// clean frame to record with OBS. "The possibility to pan from one place to another and frog leap onto a location
// where the film maker would switch into a game video recording", through floors too ("dive into caves and
// anywhere"). The films are of the game window only (equipment and such left out), so a shot can frame the game's
// own view, 15 x 11 tiles, to cut to the game footage on.
//
// A shot: { x, y: its centre, in floor 7's frame (see frameShift); z: the floor; cut: the top layer drawn (as the
//   view's cut, 0: every layer); th: how many tiles it shows top to bottom; move: how the camera gets there from the
//   shot before, 'cut' | 'pan' | 'leap'; dur: seconds the move takes; hold: seconds it stays; game: true for the
//   game's view (th GAME_H, centred on a tile, cut as the client hides roofs); blur: true to blur the frame while
//   the move passes floors (Ryndean 2026-12-04: diving through several floors "does get a bit flickery") }.

export const GAME_W = 15, GAME_H = 11;

// The frame's shape (width / height): 16:9 video, the game window (15:11), or the screen's own.
export const FRAMES = [['16:9', '16:9'], ['game', 'Game 15:11'], ['screen', 'Screen']];
export function frameAspect(id) {
  if (id === 'game') return GAME_W / GAME_H;
  if (id === 'screen' && typeof window !== 'undefined' && window.screen?.height) return window.screen.width / window.screen.height;
  return 16 / 9;
}
// The largest box of that shape in a w x h area, centred: { x, y, w, h }.
export function frameBox(w, h, aspect) {
  const bw = Math.min(w, h * aspect), bh = bw / aspect;
  return { x: (w - bw) / 2, y: (h - bh) / 2, w: bw, h: bh };
}

// Floors 0-6 are drawn up-left of floor 7, a tile per floor (as the client does), so a shot's centre is kept in floor
// 7's frame: on floor z the view's centre is x + frameShift(z). A move between floors then doesn't jump.
export const frameShift = (z) => 7 - Math.min(z, 7);

// Cubic ease in and out, as the fly-to (TibiaMap draw).
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

// The shortest time a floor passed in a move is shown (seconds). A shorter move leaves some floors out.
const MIN_FLOOR = 0.25;

// Where the camera is u (0..1) through a pan or leap: [x, y, th].
function camAt(seg, u) {
  const { a, b } = seg, e = ease(Math.min(1, Math.max(0, u)));
  if (seg.kind === 'leap') { const [x, y, th] = seg.path(e); return [x, y, th]; }
  return [a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e, a.th * (b.th / a.th) ** e];
}

// The part of a move (0..1 of its time) the floors it passes go by in, [w0, w1]. A leap passes them where it moves
// their way: going down, while it comes down from the top of the jump (its frame tallest), the floor it lands on
// there just before it lands; going up, while it rises, the last one there at the top. Ryndean 2026-12-04: from
// the ground floor to a cave close by, "the floors below" showed "before the frog leap had started descending"
// (they went by in the middle half, and a leap from a wide shot to a game view is still rising at 40%). A leap that
// only zooms in or only out has no top in the middle: going down from 15% (or the last 40% if it only zooms out),
// going up until 40% (or the top). A pan: 15-90%.
function floorPart(seg) {
  if (seg.kind !== 'leap') return [0.15, 0.9];
  let top = 0, th = -1;
  for (let i = 0; i <= 50; i++) { const h = camAt(seg, i / 50)[2]; if (h > th + 1e-9) { th = h; top = i / 50; } }
  return seg.b.z > seg.a.z ? [Math.min(0.6, Math.max(0.15, top)), 0.95] : [0.05, Math.min(0.95, Math.max(0.4, top))];
}

// The layer cut on floor z: underground every floor is drawn alone, so 0 there (one chunk canvas per chunk).
const cutOn = (z, cut) => (z > 7 ? 0 : cut);

// The client's view of floor z from tile (x, y): every floor above is drawn unless one has something right above
// the tile, or where it's drawn over the tile (one tile up-left per floor); then only the floors under the lowest
// such floor (as standing under a roof in the game). Needs those floors' chunks loaded (gameCutTiles).
export function gameCut(world, x, y, z) {
  if (z > 7) return 0;
  for (let zz = z - 1; zz >= 0; zz--) {
    const d = z - zz;
    if (world.tile(x, y, zz)?.items.length || world.tile(x + d, y + d, zz)?.items.length) return zz + 1;
  }
  return 0;
}
// The tiles gameCut looks at: [x, y, z].
export function gameCutTiles(x, y, z) {
  const out = [];
  if (z <= 7) for (let zz = z - 1; zz >= 0; zz--) out.push([x, y, zz], [x + z - zz, y + z - zz, zz]);
  return out;
}

// The timeline of a shot list: { segs, total } in seconds. delay: seconds the first shot is held before anything
// moves (so a recording starts on a still frame). fly: the fly-to path (flyPath in TibiaMap: x0, y0, w0, x1, y1, w1,
// the w in tiles); floorsOn(z0, z1, x, y): the floors a move from z0 to z1 passes, z0 and z1 included (only floors
// with map data near where it goes).
//
// A move between floors passes them one after another in a part of the move (floorPart), evenly in time, each floor
// dissolving into the next until the next comes (draw), so a dive is one smooth blend; the floor it lands on shows
// fully at the part's end. Evenly in the eased progress, as at first, bunched them where the move is fastest: 7 to
// 15 in a 4 s leap changed floor every 64 ms, and the floors flickered (Ryndean 2026-12-04). A floor is shown at
// least MIN_FLOOR; in a move too short for all of them some floors in between are left out, evenly (the one it
// lands on always stays). shows(z, x, y, th), if given: false for a floor that would show (almost) nothing in the
// frame where the camera is when that floor shows fully (as the next one starts to come); such a floor is left out
// too (it only blinked black, Ryndean 2026-12-04). A move that changes only the layer cut switches in the middle.
export function buildTimeline(shots, { delay = 0, fly, floorsOn, shows }) {
  const segs = [];
  if (!shots.length) return { segs, total: 0 };
  let t = 0;
  const hold = (shot, extra = 0) => {
    const d = Math.max(0, (shot.hold || 0) + extra);
    segs.push({ kind: 'hold', t0: t, t1: t + d, shot });
    t += d;
  };
  hold(shots[0], delay);
  for (let i = 1; i < shots.length; i++) {
    const a = shots[i - 1], b = shots[i];
    const dur = b.move === 'cut' ? 0 : Math.max(0.2, b.dur || 0);
    if (dur > 0) {
      const seg = { kind: b.move === 'leap' ? 'leap' : 'pan', t0: t, t1: t + dur, a, b, switches: [] };
      if (seg.kind === 'leap') seg.path = fly(a.x, a.y, a.th, b.x, b.y, b.th);
      let passed = a.z === b.z ? [] : floorsOn(a.z, b.z, b.x, b.y).slice(1);
      const [w0, w1] = floorPart(seg);
      const spread = (n) => Array.from({ length: n }, (_, k) => w0 + ((w1 - w0) * k) / n);
      if (shows && passed.length > 1) {
        // (Each where it shows fully, when the next one comes.)
        const u = spread(passed.length);
        passed = passed.filter((z, k) => k === passed.length - 1 || shows(z, ...camAt(seg, u[k + 1])));
      }
      const room = Math.max(1, Math.floor((dur * (w1 - w0)) / MIN_FLOOR)); // how many switches fit
      if (passed.length > room) passed = Array.from({ length: room }, (_, k) => passed[Math.round(((passed.length - 1) * (k + 1)) / room)]);
      const n = passed.length;
      const only = a.cut && a.cut >= a.z; // "this floor only" before the move: the floors passed show alone too
      const at = n ? spread(n) : (a.cut !== b.cut ? [0.5] : []);
      // Each dissolves until the next switch, the last until the part's end; only the layers: as long as before.
      const fade = Math.min(0.7, n ? (dur * (w1 - w0)) / n : dur * 0.4);
      at.forEach((e, k) => {
        const z = n ? passed[k] : a.z, lastOne = k === at.length - 1;
        seg.switches.push({ t: t + dur * e, z, cut: cutOn(z, lastOne ? b.cut : only ? z : 0), fade });
      });
      seg.blur = !!(b.blur && n); // the shot's Blur, while floors pass (blurAt)
      segs.push(seg);
      t += dur;
    }
    hold(b);
  }
  return { segs, total: t };
}

// How blurred a move with the shot's Blur is at time t, 0..1: around each floor switch, easing in just before it,
// full while it dissolves, easing out after (each ease as long as the dissolve, at most 0.4 s). Switches close
// together, as in a dive through several floors, run into one blur; far apart, it's sharp between them. Eased in
// and out at the move's ends too, so it never jumps.
const smooth = (x) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };
function blurAt(seg, t) {
  if (!seg.blur) return 0;
  let b = 0;
  for (const sw of seg.switches) {
    const r = Math.min(0.4, sw.fade);
    if (r > 0) b = Math.max(b, Math.min(smooth((t - sw.t + r) / r), smooth((sw.t + sw.fade + r - t) / r)));
  }
  return b * smooth((t - seg.t0) / 0.3) * smooth((seg.t1 - t) / 0.3);
}

// The camera at time t (seconds): { x, y (floor 7's frame), th, z, cut, fade (seconds the last switch dissolves;
// 0 for a cut), blur (0..1, the shot's Blur while floors pass), moving (in a pan or leap, not holding), done }.
export function sampleCamera(tl, t) {
  const seg = tl.segs.find((s) => t < s.t1) || tl.segs[tl.segs.length - 1];
  const done = t >= tl.total;
  if (seg.kind === 'hold') {
    const s = seg.shot;
    return { x: s.x, y: s.y, th: s.th, z: s.z, cut: cutOn(s.z, s.cut), fade: 0, blur: 0, moving: false, done };
  }
  const { a } = seg, [x, y, th] = camAt(seg, (t - seg.t0) / (seg.t1 - seg.t0));
  let z = a.z, cut = cutOn(a.z, a.cut), fade = 0;
  for (const sw of seg.switches) if (sw.t <= t) ({ z, cut, fade } = sw);
  return { x, y, th, z, cut, fade, blur: blurAt(seg, t), moving: true, done };
}

// Shots kept in the browser, with the frame and start settings (one list for every map version: places are the same).
const KEY = 'tm-cinema';
export function loadCinema() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (c && Array.isArray(c.shots)) return { frame: '16:9', delay: 3, full: true, ...c };
  } catch { /* none, or private mode */ }
  return { frame: '16:9', delay: 3, full: true, shots: [] };
}
export function saveCinema(c) {
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* private mode */ }
}
