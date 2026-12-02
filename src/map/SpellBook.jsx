// The spellbook (slice 22b): every spell a vocation can learn, in the left panel instead of the quests (only one of
// the two is open). Like the game's spellbook window (user 2026-11-30): a grey client window with the spellbook
// picture in the corner. Tabs for the four vocations (remembered in the browser), a search over names and words,
// and a row per spell: its icon (the rune, or an item that fits), name, words, magic level and mana.
// Clicking a spell (22c) folds out under its row the NPCs who teach it to the chosen vocation, grouped by town with
// the price; clicking an NPC shows it on the map (onNpc). Clicking the row again folds it in; one open at a time.
import React, { useEffect, useRef, useState } from 'react';
import { ItemIcon } from './NpcWindow.jsx';

const VOCS = [['knight', 'Knight'], ['paladin', 'Paladin'], ['sorcerer', 'Sorcerer'], ['druid', 'Druid']];
const readVoc = () => { try { return localStorage.getItem('tm-spell-voc') || 'knight'; } catch { return 'knight'; } };

const VOC_NAME = Object.fromEntries(VOCS);
const PROMOTED = { knight: 'Elite Knight', paladin: 'Royal Paladin', sorcerer: 'Master Sorcerer', druid: 'Elder Druid' };
// Only for the promoted vocation (user 2026-12-01: at the bottom under a header, e.g. "Elder Druid"): the spell itself
// (Wild Growth, Enchant Staff, Conjure Power Bolt), or every NPC that teaches it to this vocation wants promotion
// (Challenge: knights can cast it, but Eremo teaches it only to promoted knights).
const promotedFor = (s, voc) => s.pr || (s.t.some((t) => t.v.includes(voc)) && s.t.filter((t) => t.v.includes(voc)).every((t) => t.pr));

// A spell's picture: its frames in spell-icons.png (s.fx: an effect animation, looping at the client's 100 ms a
// phase, or Grumplet's outfit; user 2026-12-02), else its item (the rune, or the item from SPELL_ICONS).
const FRAME_MS = 100;
function SpellIcon({ world, spell: s }) {
  const ref = useRef(null);
  const [sheet, setSheet] = useState(null);
  useEffect(() => { let live = true; if (s.fx) world.spellIcons().then((img) => { if (live) setSheet(img); }); return () => { live = false; }; }, [world, s.fx]);
  useEffect(() => {
    if (!s.fx || !sheet) return undefined;
    const [first, frames] = s.fx;
    let f = 0;
    const draw = () => {
      const ctx = ref.current?.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, 32, 32);
      ctx.drawImage(sheet, (first + f) * 32, 0, 32, 32, 0, 0, 32, 32);
      f = (f + 1) % frames;
    };
    draw();
    if (frames < 2) return undefined;
    const id = setInterval(draw, FRAME_MS);
    return () => clearInterval(id);
  }, [sheet, s.fx]);
  if (!s.fx || !sheet) return <ItemIcon world={world} id={s.icon} count={1} />;
  return <canvas ref={ref} className="tm-icon" width={32} height={32} />;
}

// A spell's fold-out (22c; a fold-out under its row since 2026-12-02, user: "nicer if the sell people are a foldout,
// rather than a deeper menu you have to go back from"). What the row doesn't say (rune, soul, promotion), then the NPCs who teach it to the vocation of the open tab, grouped by town (towns A-Z, cheapest first).
function SpellFold({ world, spell: s, voc, onNpc }) {
  const teachers = s.t.filter((t) => t.v.includes(voc));
  const towns = new Map();
  for (const t of teachers) {
    const town = world.townOf(t.npc.p) || 'Elsewhere';
    if (!towns.has(town)) towns.set(town, []);
    towns.get(town).push(t);
  }
  const facts = [
    s.rune ? `Magic level ${s.ml} to make the rune` : null,
    s.soul ? `${s.soul} soul` : null,
    promotedFor(s, voc) ? `Only for ${PROMOTED[voc] ? `${PROMOTED[voc]}s` : 'promoted vocations'}` : null,
  ].filter(Boolean); // no "Also for paladins, druids" (user 2026-12-02: not needed)
  return (
    <div className="tm-spell-fold">
      {facts.length > 0 && <div className="tm-muted">{facts.join(' · ')}</div>}
      {!teachers.length && <div className="tm-muted">No NPC teaches it to {VOC_NAME[voc].toLowerCase()}s.</div>}
      {[...towns.keys()].sort().map((town) => (
        <div key={town} className="tm-spell-town">
          <div className="tm-spell-town-name">{town}</div>
          {towns.get(town).sort((a, b) => a.price - b.price || a.npc.n.localeCompare(b.npc.n)).map((t) => (
            <button type="button" className="tm-travel" key={t.npc.n + t.npc.p.join(',')} onClick={() => onNpc(t.npc)} title={`Show ${t.npc.n} on the map`}>
              <span className="tm-offer-name">{t.npc.n}{t.pr ? <span className="tm-town"> (promoted only)</span> : null}</span>
              <span className="tm-offer-price">{t.price} gp</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

export default function SpellBook({ world, onClose, onNpc }) {
  const [spells, setSpells] = useState(null); // null while loading
  const [voc, setVocState] = useState(readVoc);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(null); // the name of the spell folded out (22c), or null
  useEffect(() => { let live = true; world.spells().then((s) => { if (live) setSpells(s); }); return () => { live = false; }; }, [world]);
  const setVoc = (v) => { try { localStorage.setItem('tm-spell-voc', v); } catch { /* private mode */ } setVocState(v); };
  const t = text.trim().toLowerCase();
  const mine = (spells || []).filter((s) => s.v.includes(voc));
  const shown = mine.filter((s) => !t || s.n.toLowerCase().includes(t) || s.w.includes(t));
  const book = world.links?.climbIcons?.levitate; // the spellbook item (client id)
  return (
    <div className="tm-panel tm-window tm-spellbook">
      <div className="tm-window-title">
        <span className="tm-window-name">Spellbook</span>
        <button type="button" className="tm-close" onClick={onClose} title="Fold the spellbook in" aria-label="Fold in">‹</button>
      </div>
      <div className="tm-window-body">
        <div className="tm-spell-head">
          {book ? <div className="tm-slot"><ItemIcon world={world} id={book} count={1} /></div> : null}
          <div className="tm-spell-tabs">
            {VOCS.map(([v, label]) => (
              <button key={v} type="button" className={`tm-btn${voc === v ? ' tm-btn-on' : ''}`} onClick={() => setVoc(v)}>{label}</button>
            ))}
          </div>
        </div>
        <input className="tm-input tm-quest-search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Find a spell or its words" spellCheck={false} />
        {spells && !spells.length && <div className="tm-muted">No spells in this map's data yet (convert it again).</div>}
        {spells && spells.length > 0 && <div className="tm-muted">{mine.length} spells for {VOCS.find((x) => x[0] === voc)[1].toLowerCase()}s</div>}
        <div className="tm-quest-rows tm-spell-rows">
          {!spells && <div className="tm-muted">Loading...</div>}
          {[...shown.filter((s) => !promotedFor(s, voc)), null, ...shown.filter((s) => promotedFor(s, voc))].map((s, i, all) => (s === null
            ? (i < all.length - 1 ? <div key="promoted" className="tm-quest-section">{PROMOTED[voc]}</div> : null) : (
            <React.Fragment key={s.n}>
              <div className={`tm-spell-row${open === s.n ? ' tm-spell-row-open' : ''}`} onClick={() => setOpen(open === s.n ? null : s.n)} title={`${s.n}: ${s.w}\nMagic level ${s.ml}, ${s.mana} mana${s.soul ? `, ${s.soul} soul` : ''}${s.pr ? '\nOnly after promotion' : ''}`}>
                <div className="tm-slot"><SpellIcon world={world} spell={s} /></div>
                <div className="tm-spell-text">
                  <div className="tm-spell-name">{s.n}</div>
                  <div className="tm-spell-words">{s.w}</div>
                </div>
                <div className="tm-spell-nums">
                  <div title="Magic level">ml {s.ml}</div>
                  <div title="Mana">{s.mana} mana</div>
                </div>
              </div>
              {open === s.n && <SpellFold world={world} spell={s} voc={voc} onNpc={onNpc} />}
            </React.Fragment>
          )))}
          {spells && spells.length > 0 && !shown.length && <div className="tm-muted">None.</div>}
        </div>
      </div>
    </div>
  );
}
