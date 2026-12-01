// The spellbook (slice 22b): every spell a vocation can learn, in the left panel instead of the quests (only one of
// the two is open). Like the game's spellbook window (user 2026-11-30): a grey client window with the spellbook
// picture in the corner. Tabs for the four vocations (remembered in the browser), a search over names and words,
// and a row per spell: its icon (the rune, or an item that fits), name, words, magic level and mana.
import React, { useEffect, useState } from 'react';
import { ItemIcon } from './NpcWindow.jsx';

const VOCS = [['knight', 'Knight'], ['paladin', 'Paladin'], ['sorcerer', 'Sorcerer'], ['druid', 'Druid']];
const readVoc = () => { try { return localStorage.getItem('tm-spell-voc') || 'knight'; } catch { return 'knight'; } };

export default function SpellBook({ world, onClose }) {
  const [spells, setSpells] = useState(null); // null while loading
  const [voc, setVocState] = useState(readVoc);
  const [text, setText] = useState('');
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
          {shown.map((s) => (
            <div key={s.n} className="tm-spell-row" title={`${s.n}: ${s.w}\nMagic level ${s.ml}, ${s.mana} mana${s.soul ? `, ${s.soul} soul` : ''}${s.pr ? '\nOnly after promotion' : ''}`}>
              <div className="tm-slot"><ItemIcon world={world} id={s.icon} count={1} /></div>
              <div className="tm-spell-text">
                <div className="tm-spell-name">{s.n}{s.pr ? <span className="tm-muted"> (promoted)</span> : null}</div>
                <div className="tm-spell-words">{s.w}</div>
              </div>
              <div className="tm-spell-nums">
                <div title="Magic level">ml {s.ml}</div>
                <div title="Mana">{s.mana} mana</div>
              </div>
            </div>
          ))}
          {spells && spells.length > 0 && !shown.length && <div className="tm-muted">None.</div>}
        </div>
      </div>
    </div>
  );
}
