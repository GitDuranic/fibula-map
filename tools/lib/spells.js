// Spells (slice 22a): what each spell is (TVP data/scripts/spells/**/*.lua) and which NPCs teach it for how much
// (the .npc behaviour scripts: a rule `Vocation,"words" -> String="Spell Name", Price=N, ...` in a script that has
// TeachSpell(String)).
//
// Output (spells.json): [{ n name, w words, ml magic level (to cast; for a rune: to make it), mana, soul,
//   v [vocations: 'knight' | 'paladin' | 'sorcerer' | 'druid'], pr true (only promoted: Royal Paladin, ...),
//   rune (client id of the rune it makes), icon (client id), t [[npc index in npcs.json, price, [vocations],
//   promoted (0/1)]] }]
// An NPC's vocations: the ones on the rule; a rule without any takes the vocations of the NPC's "spell" rules (an
// NPC that sells only to knights says so there); none at all = everyone. Always cut down to the spell's own
// vocations. "Premium" is ignored (everyone is premium).
import fs from 'node:fs';
import path from 'node:path';
import { splitTop, arrowAt, scriptLines } from './talk.js';

const VOCS = ['knight', 'paladin', 'sorcerer', 'druid'];
const BASE = { knight: 'knight', 'elite knight': 'knight', paladin: 'paladin', 'royal paladin': 'paladin',
  sorcerer: 'sorcerer', 'master sorcerer': 'sorcerer', druid: 'druid', 'elder druid': 'druid' };

// An item for each spell that isn't a rune (slice 22a proposal, to review with the user in the browser): by item
// name in TVP items.xml. A spell missing here (or whose item isn't found) gets the spellbook.
export const SPELL_ICONS = {
  'Light': 'torch', 'Great Light': 'candelabrum', 'Ultimate Light': 'oil lamp',
  'Haste': 'boots of haste', 'Strong Haste': 'time ring', 'Levitate': 'ladder', 'Magic Rope': 'rope',
  'Light Healing': 'life ring', 'Intense Healing': 'ring of healing', 'Ultimate Healing': 'white pearl',
  'Heal Friend': 'ring of healing', 'Mass Healing': 'life crystal', 'Antidote': 'white mushroom',
  'Food': 'ham', 'Conjure Arrow': 'arrow', 'Poisoned Arrow': 'poison arrow', 'Explosive Arrow': 'burst arrow',
  'Conjure Bolt': 'bolt', 'Conjure Power Bolt': 'power bolt', 'Enchant Staff': 'enchanted staff',
  'Magic Shield': 'energy ring', 'Invisibility': 'stealth ring', 'Cancel Invisibility': 'telescope',
  'Find Person': 'crystal ball', 'Creature Illusion': 'mirror', 'Summon Creature': 'bone',
  'Undead Legion': 'skull', 'Wild Growth': 'branch', 'Challenge': 'steel shield', 'Berserk': 'battle axe',
  'Energy Strike': 'small amethyst', 'Flame Strike': 'small ruby', 'Force Strike': 'small diamond',
  'Fire Wave': 'fire sword', 'Energy Beam': 'small amethyst', 'Great Energy Beam': 'violet gem',
  'Energy Wave': 'violet gem', 'Poison Storm': 'small emerald', 'Ultimate Explosion': 'red gem',
};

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
