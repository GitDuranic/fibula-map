// Spells (slice 22a): what each spell is (TVP data/scripts/spells/**/*.lua) and which NPCs teach it for how much
// (the .npc behaviour scripts: a rule `Vocation,"words" -> String="Spell Name", Price=N, ...` in a script that has
// TeachSpell(String)).
//
// Output (spells.json): [{ n name, w words, ml magic level (to cast; for a rune: to make it), mana, soul,
//   v [vocations: 'knight' | 'paladin' | 'sorcerer' | 'druid'], pr true (only promoted: Royal Paladin, ...),
//   rune (client id of the rune it makes), icon (client id), fx [first cell, frames] in spell-icons.png (drawn
//   instead of the icon item: an animation or an outfit, see SPELL_PICTURES), t [[npc index in npcs.json, price,
//   [vocations], promoted (0/1)]] }]
// An NPC's vocations: the ones on the rule; a rule without any takes the vocations of the NPC's "spell" rules (an
// NPC that sells only to knights says so there); none at all = everyone. Always cut down to the spell's own
// vocations. "Premium" is ignored (everyone is premium).
import fs from 'node:fs';
import path from 'node:path';
import { splitTop, arrowAt, scriptLines } from './talk.js';
import { spriteIndex } from './dat.js';
import { renderOutfit } from './npcs.js';

const VOCS = ['knight', 'paladin', 'sorcerer', 'druid'];
const BASE = { knight: 'knight', 'elite knight': 'knight', paladin: 'paladin', 'royal paladin': 'paladin',
  sorcerer: 'sorcerer', 'master sorcerer': 'sorcerer', druid: 'druid', 'elder druid': 'druid' };

// An item for each spell that isn't a rune (slice 22a proposal, to review with the user in the browser): by item
// name in TVP items.xml. A spell missing here (or whose item isn't found) gets the spellbook.
export const SPELL_ICONS = {
  'Light': 'torch', 'Great Light': 'candelabrum', 'Ultimate Light': 'oil lamp',
  'Haste': 'leather boots', 'Strong Haste': 'boots of haste', 'Levitate': 'ladder', 'Magic Rope': 'rope',
  'Light Healing': 'life ring', 'Intense Healing': 'ring of healing', 'Ultimate Healing': 'white pearl',
  'Heal Friend': 'ring of healing', 'Mass Healing': 'life crystal', 'Antidote': 'white mushroom',
  'Food': 'ham', 'Conjure Arrow': 'arrow', 'Poisoned Arrow': 'poison arrow', 'Explosive Arrow': 'burst arrow',
  'Conjure Bolt': 'bolt', 'Conjure Power Bolt': 'power bolt', 'Enchant Staff': 'enchanted staff',
  'Magic Shield': 'energy ring', 'Invisibility': 'stealth ring', 'Cancel Invisibility': 'telescope',
  'Find Person': 'crystal ball', 'Creature Illusion': 'mirror', 'Summon Creature': 'bone',
  'Undead Legion': 'skull', 'Wild Growth': 'branch', 'Challenge': 'steel shield', 'Berserk': 'battle axe',
  'Energy Strike': 'small amethyst', 'Flame Strike': 'small ruby', 'Force Strike': 'small diamond',
  'Fire Wave': 'fire', 'Energy Beam': 'small amethyst', 'Great Energy Beam': 'violet gem',
  'Energy Wave': 'energy field', 'Poison Storm': 'small emerald', 'Ultimate Explosion': 'red gem',
};

// Pictures that aren't items (user 2026-12-02), drawn from the client into spell-icons.png (spellPictures below):
// - effect: the magic effect the spell shows, played as an animation ("the exori spells all have an animation we can
//   use, same for exura, exura gran, exura vita, exura sio"). The number is the server's CONST_ME_ (TVP src/const.h),
//   which is the client's effect id; taken from each spell's lua (COMBAT_PARAM_EFFECT). Heal Friend shows green on
//   the friend (blue only on yourself), so green. Mass Healing (exura gran mas res) wasn't asked for: keeps its item.
// - outfit: a player outfit facing south, [looktype, head, body, legs, feet]. Find Person is the player Grumplet's
//   outfit (user: "a small icon of the player grumplet's outfit"; from the house renters table, 2026-12-02).
// - plus: the effect five times, one in the middle and four around (user 2026-12-02: Ultimate Explosion "same as
//   flame strike but 5 of them"), each half a tile apart, drawn on 2x2 tiles and shrunk to one; still animated.
// - stack: an item stacked N times as in the game (each one higher by the item's elevation), shrunk to fit a tile
//   when it doesn't (user 2026-12-02: Levitate "can be 3 stacked parcels").
// Fire Wave and Energy Wave are plain items in SPELL_ICONS: the fire and the energy field from the map (same day).
export const SPELL_PICTURES = {
  'Berserk': { effect: 10 }, // exori: CONST_ME_HITAREA
  'Energy Strike': { effect: 11 }, // exori vis: CONST_ME_TELEPORT
  'Flame Strike': { effect: 7 }, // exori flam: CONST_ME_FIREAREA
  'Force Strike': { effect: 18 }, // exori mort: CONST_ME_MORTAREA
  'Light Healing': { effect: 13 }, // exura: CONST_ME_MAGIC_BLUE
  'Intense Healing': { effect: 13 }, // exura gran
  'Ultimate Healing': { effect: 13 }, // exura vita
  'Heal Friend': { effect: 15 }, // exura sio: CONST_ME_MAGIC_GREEN (on the friend)
  'Find Person': { outfit: [128, 116, 10, 68, 0] }, // Grumplet
  'Ultimate Explosion': { effect: 7, plus: true }, // the Flame Strike fire, 5 times
  'Levitate': { stack: 'parcel', count: 3 },
};

// spell-icons.png: one row of 32x32 cells; sets s.fx = [first cell, frames] on the spells in SPELL_PICTURES.
// Effects: every phase, pattern 0; things bigger than a tile keep their bottom-right 32x32 (the tile they're on).
// Outfits: standing, facing south, cut the same way. Returns { width, height, data } (RGBA), or null without any.
// itemByName(name) -> the item's dat thing (for stack).
export function spellPictures(spells, { dat, spr, itemByName = () => null, log = () => {} }) {
  const cells = [];
  const cut = (img) => { // bottom-right 32x32 of an RGBA image
    const out = new Uint8Array(32 * 32 * 4), ox = img.width - 32, oy = img.height - 32;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const sx = ox + x, sy = oy + y;
      if (sx < 0 || sy < 0) continue;
      const a = (sy * img.width + sx) * 4, b = (y * 32 + x) * 4;
      for (let k = 0; k < 4; k++) out[b + k] = img.data[a + k];
    }
    return out;
  };
  const effectFrame = (t, phase) => {
    const W = t.width * 32, H = t.height * 32, data = new Uint8Array(W * H * 4);
    for (let h = 0; h < t.height; h++) for (let w = 0; w < t.width; w++) for (let l = 0; l < t.layers; l++) {
      const px = spr.get(t.sprites[spriteIndex(t, w, h, l, 0, 0, 0, phase)]);
      if (!px) continue;
      const ox = (t.width - 1 - w) * 32, oy = (t.height - 1 - h) * 32;
      for (let p = 0; p < 1024; p++) {
        if (!px[p * 4 + 3]) continue;
        const d = ((oy + (p >> 5)) * W + ox + (p & 31)) * 4;
        for (let k = 0; k < 4; k++) data[d + k] = px[p * 4 + k];
      }
    }
    return { width: W, height: H, data };
  };
  // Draws src over dst (both RGBA images) with src's top-left at (dx, dy).
  const paint = (dst, src, dx, dy) => {
    for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
      const a = (y * src.width + x) * 4, tx = dx + x, ty = dy + y;
      if (!src.data[a + 3] || tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
      const b = (ty * dst.width + tx) * 4;
      for (let k = 0; k < 4; k++) dst.data[b + k] = src.data[a + k];
    }
  };
  const blank = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
  // The part (x, y, w, h) of img, shrunk to fit 32x32 if bigger (averaging, see-through pixels left out), centred.
  const fit = (img, x0, y0, w, h) => {
    const sc = Math.max(1, Math.max(w, h) / 32), ow = Math.round(w / sc), oh = Math.round(h / sc);
    const out = new Uint8Array(32 * 32 * 4), ox = (32 - ow) >> 1, oy = (32 - oh) >> 1;
    for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
      const sx0 = Math.floor(x0 + x * sc), sx1 = Math.max(sx0 + 1, Math.floor(x0 + (x + 1) * sc));
      const sy0 = Math.floor(y0 + y * sc), sy1 = Math.max(sy0 + 1, Math.floor(y0 + (y + 1) * sc));
      let n = 0, all = 0; const c = [0, 0, 0];
      for (let sy = sy0; sy < sy1; sy++) for (let sx = sx0; sx < sx1; sx++) {
        all++;
        const a = (sy * img.width + sx) * 4;
        if (!img.data[a + 3]) continue;
        n++; for (let k = 0; k < 3; k++) c[k] += img.data[a + k];
      }
      if (n * 2 < all) continue; // mostly see-through: leave it so
      const b = ((oy + y) * 32 + ox + x) * 4;
      for (let k = 0; k < 3; k++) out[b + k] = Math.round(c[k] / n);
      out[b + 3] = 255;
    }
    return out;
  };
  const bbox = (img) => {
    let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3]) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    return x1 < 0 ? [0, 0, img.width, img.height] : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
  };
  for (const s of spells) {
    const pic = SPELL_PICTURES[s.n];
    if (!pic) continue;
    const first = cells.length;
    if (pic.effect) {
      const t = dat.effects[pic.effect - 1];
      if (!t) { log(`Spell picture: no effect ${pic.effect} in the client (${s.n})`); continue; }
      for (let f = 0; f < t.phases; f++) {
        if (!pic.plus) { cells.push(cut(effectFrame(t, f))); continue; }
        const one = { width: 32, height: 32, data: cut(effectFrame(t, f)) }, img = blank(64, 64);
        for (const [dx, dy] of [[16, 0], [0, 16], [32, 16], [16, 32], [16, 16]]) paint(img, one, dx, dy); // the middle last
        cells.push(fit(img, 0, 0, 64, 64)); // the whole 2x2 every frame, so it doesn't jump
      }
    } else if (pic.outfit) {
      const t = dat.outfits[pic.outfit[0] - 1];
      if (!t) { log(`Spell picture: no outfit ${pic.outfit[0]} in the client (${s.n})`); continue; }
      cells.push(cut(renderOutfit(spr, t, 2, pic.outfit.slice(1))));
    } else if (pic.stack) {
      const t = itemByName(pic.stack);
      if (!t) { log(`Spell picture: no item "${pic.stack}" (${s.n})`); continue; }
      const one = effectFrame(t, 0), e = t.flags.ELEVATION || 0, img = blank(96, 96);
      for (let i = 0; i < pic.count; i++) paint(img, one, 96 - one.width - i * e, 96 - one.height - i * e);
      cells.push(fit(img, ...bbox(img)));
    }
    s.fx = [first, cells.length - first];
  }
  if (!cells.length) return null;
  const width = cells.length * 32, data = new Uint8Array(width * 32 * 4);
  cells.forEach((c, i) => { for (let y = 0; y < 32; y++) data.set(c.subarray(y * 128, y * 128 + 128), (y * width + i * 32) * 4); });
  log(`Spell pictures: ${Object.keys(SPELL_PICTURES).length} spells, ${cells.length} cells`);
  return { width, height: 32, data };
}

// The spells from the lua files (only those with a name: the house spells have none).
export function loadSpells(dataDir) {
  const out = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.lua')) {
        const src = fs.readFileSync(p, 'latin1');
        const get = (k) => new RegExp(`spell:${k}\\(([^)]*)\\)`).exec(src)?.[1];
        const name = /"([^"]*)"/.exec(get('name') || '')?.[1];
        if (!name) continue;
        const words = (/"([^"]*)"/.exec(get('words') || '')?.[1] || '').replace(/,(?! )/g, '').replace(/, /g, ' ');
        const vocsRaw = [...(get('vocation') || '').matchAll(/"([^"]*)"/g)].map((m) => m[1].toLowerCase());
        const v = VOCS.filter((b) => vocsRaw.some((r) => BASE[r] === b));
        const promotedOnly = v.every((b) => !vocsRaw.includes(b));
        const rune = /runeId\((\d+)\)/.exec(src)?.[1];
        out.push({
          n: name, w: words, ml: +(get('magicLevel') || 0), mana: +(get('mana') || 0), soul: +(get('soul') || 0),
          v, ...(promotedOnly ? { pr: true } : {}), ...(rune ? { runeSid: +rune } : {}), file: path.relative(dataDir, p),
        });
      }
    }
  };
  walk(path.join(dataDir, 'scripts', 'spells'));
  return out.sort((a, b) => a.ml - b.ml || a.n.localeCompare(b.n));
}

// Names shown in the book where the game says something else than the spell script (user 2026-12-01: the NPCs say
// 'Invisible', the lua says "Invisibility"). Applied after matching, so the NPC rules still find the spell.
export const DISPLAY_NAMES = { Invisibility: 'Invisible' };

const key = (s) => s.toLowerCase().replace(/[^a-z]/g, '');

// What one behaviour script teaches: [{ name (as the NPC says it), price, vocs (null = everyone), promoted }].
export function scriptSpells(file) {
  const lines = scriptLines(file);
  if (!lines.some((l) => /TeachSpell\s*\(/i.test(l))) return [];
  const rules = [];
  for (const line of lines) {
    const a = arrowAt(line);
    if (a < 0) continue;
    const right = line.slice(a + 2).trim();
    // "*" = the previous rule's actions (Puffels: `"force","strike",Sorcerer -> *` after the druid line)
    rules.push({ left: splitTop(line.slice(0, a)), right: right === '*' && rules.length ? rules[rules.length - 1].right : right });
  }
  const vocsOf = (left) => VOCS.filter((v) => left.some((t) => t.toLowerCase() === v));
  const spellRuleVocs = [...new Set(rules.filter((r) => r.left.some((t) => /^"spells?\$?"$/i.test(t))).flatMap((r) => vocsOf(r.left)))];
  const out = [];
  for (const r of rules) {
    const s = /String\s*=\s*"([^"]+)"/i.exec(r.right), p = /Price\s*=\s*(\d+)/i.exec(r.right);
    if (!s || !p) continue;
    const own = vocsOf(r.left);
    const vocs = own.length ? own : spellRuleVocs.length ? spellRuleVocs : null;
    const promoted = r.left.some((t) => /^promoted$/i.test(t));
    out.push({ name: s[1], price: +p[1], vocs, promoted });
  }
  return out;
}

// spells.json: spells with their teachers. npcs: npcs.json entries (with .script = the behaviour file path).
export function buildSpells({ dataDir, npcs, toClient, itemSidByName, log = () => {} }) {
  const spells = loadSpells(dataDir);
  const byKey = new Map();
  for (const s of spells) byKey.set(key(s.n), s);
  // "Intense Healing" is the instant spell, "Intense Healing Rune" the rune: an exact name wins; a name without
  // " Rune" finds the rune only when there is no spell by that name (lookup below).
  const unknown = new Set();
  const cache = new Map();
  for (const [i, n] of npcs.entries()) {
    if (!n.script) continue;
    if (!cache.has(n.script)) cache.set(n.script, scriptSpells(n.script));
    for (const t of cache.get(n.script)) {
      const s = byKey.get(key(t.name)) || byKey.get(key(t.name + ' rune'));
      if (!s) { unknown.add(t.name); continue; }
      const vocs = (t.vocs || s.v).filter((v) => s.v.includes(v));
      if (!vocs.length) continue;
      s.t ||= [];
      const same = s.t.find((x) => x[0] === i && x[1] === t.price && !!x[3] === t.promoted);
      if (same) { for (const v of vocs) if (!same[2].includes(v)) same[2].push(v); } else s.t.push([i, t.price, vocs, t.promoted ? 1 : 0]);
    }
  }
  const missingIcons = [];
  for (const s of spells) {
    if (s.runeSid) s.rune = toClient(s.runeSid);
    const iconName = SPELL_ICONS[s.n];
    const iconSid = s.runeSid || (iconName && itemSidByName(iconName));
    if (!s.runeSid && !iconSid) missingIcons.push(`${s.n}${iconName ? ` (${iconName})` : ''}`);
    s.icon = toClient(iconSid || 2175); // the spellbook
    delete s.runeSid; delete s.file;
    if (DISPLAY_NAMES[s.n]) s.n = DISPLAY_NAMES[s.n];
    s.t ||= [];
  }
  log(`Spells: ${spells.length}, ${spells.filter((s) => s.t.length).length} taught by ${new Set(spells.flatMap((s) => s.t.map((t) => t[0]))).size} NPCs`);
  if (unknown.size) log(`Spells NPCs sell that aren't in the spell scripts: ${[...unknown].join(', ')}`);
  if (missingIcons.length) log(`Spells without an icon item (spellbook used): ${missingIcons.join(', ')}`);
  return spells;
}
