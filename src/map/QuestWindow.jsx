// The quest window in the quest panel (slices 10, 12, 13): a quest, its reward, "I'm on this quest" and its guide.
// The slice 10/12 spots section was removed (user 2026-11-20: replaced by the steps); the spots themselves stay in
// the data until 13i turns them into steps.
import React, { useState } from 'react';
import { ItemIcon } from './NpcWindow.jsx';
import QuestGuide from './QuestGuide.jsx';

// An item search field: type a name, pick an item (onPick(id)).
export function ItemPicker({ world, placeholder, onPick }) {
  const [text, setText] = useState('');
  const [results, setResults] = useState([]);
  const [active, setActive] = useState(0);
  const pick = (r) => { if (!r) return; setText(''); setResults([]); onPick(r.id); };
  return (
    <div className="tm-route-input tm-quest-picker">
      <input
        className="tm-input" value={text} placeholder={placeholder} spellCheck={false} autoComplete="off"
        onChange={(e) => { setText(e.target.value); setResults(world.searchItems(e.target.value)); setActive(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(results.length - 1, a + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
          else if (e.key === 'Enter') { e.preventDefault(); pick(results[active]); }
          else if (e.key === 'Escape') { setText(''); setResults([]); }
        }}
        onBlur={() => setTimeout(() => setResults([]), 150)}
      />
      {results.length > 0 && (
        <div className="tm-results tm-results-float" role="listbox">
          {results.map((r, i) => (
            <button
              type="button" key={r.id} role="option" aria-selected={i === active}
              className={i === active ? 'tm-result tm-quest-pick tm-active' : 'tm-result tm-quest-pick'}
              onMouseDown={(e) => { e.preventDefault(); pick(r); }} onMouseEnter={() => setActive(i)}
            >
              <div className="tm-slot"><ItemIcon world={world} id={r.id} count={1} /></div>
              <span className="tm-offer-name">{r.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// The editors' form (slice 13c): name, level, area, rewards, notes and the checked status of a quest's database row.
// onSave(changes) saves it (throws with a message when it can't). onDelete(): deletes the quest and its guide, after
// a second click to confirm (steps: how many it has, for the question).
function QuestEdit({ world, row, onSave, onDone, onDelete, hasSteps, steps }) {
  const [asking, setAsking] = useState(false); // "Delete quest" pressed: confirm or not
  const [f, setF] = useState(() => ({
    name: row.name, level: row.level == null ? '' : String(row.level), area: row.area || '', rewards: row.rewards || '',
    notes: row.notes || '', checked: row.status === 'checked', items: row.reward_items || [],
    cameIn: row.wiki_version || '', goneIn: row.gone_in || '',
  }));
  const hasItems = row.reward_items !== undefined; // database step 4 run (0004_map_quest_reward_items.sql)
  const hasGone = row.gone_in !== undefined; // database step 25 run (0025_map_quest_versions.sql, slice 15d)
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async () => {
    const name = f.name.trim();
    if (!name) { setErr('The quest needs a name.'); return; }
    const level = f.level.trim() === '' ? null : parseInt(f.level, 10);
    if (level != null && !(level > 0 && level < 1000)) { setErr('Level: a number, or empty for none.'); return; }
    const blank = (s) => s.trim() || null;
    // Came in / gone in (15b, 15d): a version like 7.2 or 7.24; "came in" may also be a range ("6.61-6.97").
    const cameIn = blank(f.cameIn), goneIn = blank(f.goneIn);
    if (cameIn && !/^\d+(\.\d+)?(-\d+(\.\d+)?)?$/.test(cameIn)) { setErr('Came in: a version like 7.2, or empty.'); return; }
    if (goneIn && !/^\d+(\.\d+)?$/.test(goneIn)) { setErr('Gone in: a version like 7.2, or empty.'); return; }
    setBusy(true); setErr(null);
    try {
      await onSave({
        name, level, area: blank(f.area), rewards: blank(f.rewards), notes: blank(f.notes), wiki_version: cameIn,
        ...(hasGone ? { gone_in: goneIn } : {}),
        ...(hasItems ? { reward_items: f.items } : {}), ...(hasSteps ? {} : { status: f.checked ? 'checked' : 'not checked' }),
      });
      onDone();
    } catch (e) { setErr(e.message || String(e)); setBusy(false); }
  };
  return (
    <div className="tm-quest-edit">
      <label className="tm-quest-field">Name<input className="tm-input" value={f.name} onChange={set('name')} maxLength={80} spellCheck={false} /></label>
      <div className="tm-quest-fields">
        <label className="tm-quest-field tm-quest-level">Level<input className="tm-input" value={f.level} onChange={set('level')} inputMode="numeric" maxLength={3} /></label>
        <label className="tm-quest-field">Area<input className="tm-input" value={f.area} onChange={set('area')} maxLength={60} spellCheck={false} /></label>
      </div>
      <div className="tm-quest-fields">
        <label className="tm-quest-field" title="The version the quest came in: hidden on maps before it (7.24 counts as 7.2). Empty: on every map.">
          Came in<input className="tm-input" value={f.cameIn} onChange={set('cameIn')} maxLength={20} placeholder="e.g. 7.2" spellCheck={false} />
        </label>
        <label className="tm-quest-field" title={hasGone ? 'The version from which the quest is gone: hidden on that map and later ones. Empty: still there.' : 'Run database step 25 (0025_map_quest_versions.sql) first'}>
          Gone in<input className="tm-input" value={f.goneIn} onChange={set('goneIn')} maxLength={10} placeholder="e.g. 7.2" spellCheck={false} disabled={!hasGone} />
        </label>
      </div>
      <label className="tm-quest-field">Rewards<textarea className="tm-input" rows={2} value={f.rewards} onChange={set('rewards')} maxLength={500} placeholder="e.g. Choice of two of these rewards:" /></label>
      {row.wiki_reward && <div className="tm-muted" title="For reference: TibiaWiki describes today's Tibia, often not 7.x">TibiaWiki: {row.wiki_reward}</div>}
      {hasItems ? (
        <div className="tm-quest-field">Reward items (shown as icons under the text)
          {f.items.map(([id, count], j) => (
            <div className="tm-offer tm-quest-item" key={`${id}:${j}`}>
              <div className="tm-slot"><ItemIcon world={world} id={id} count={count} /></div>
              <span className="tm-offer-name">{world.itemName(id)}</span>
              <input
                className="tm-input tm-quest-count" type="number" min={1} max={10000} value={count} title="How many"
                onChange={(e) => { const n = Math.max(1, Math.min(10000, parseInt(e.target.value, 10) || 1)); setF({ ...f, items: f.items.map((it, k) => (k === j ? [it[0], n] : it)) }); }}
              />
              <button type="button" className="tm-close tm-quest-remove" onClick={() => setF({ ...f, items: f.items.filter((_, k) => k !== j) })} title="Remove this item" aria-label="Remove this item">×</button>
            </div>
          ))}
          <ItemPicker world={world} placeholder="Add a reward item" onPick={(id) => setF({ ...f, items: [...f.items, [id, 1]] })} />
        </div>
      ) : <div className="tm-quest-error">Run database step 4 (0004_map_quest_reward_items.sql) to add reward items.</div>}
      <label className="tm-quest-field">Notes<textarea className="tm-input" rows={3} value={f.notes} onChange={set('notes')} maxLength={2000} /></label>
      {!hasSteps && (
        <label className="tm-check" title="Someone went through this quest and the information is right (a quest with steps is checked when all its steps are)">
          <input type="checkbox" checked={f.checked} onChange={set('checked')} /> Checked
        </label>
      )}
      {err && <div className="tm-quest-error">{err}</div>}
      <div className="tm-quest-edit-buttons">
        <button type="button" className="tm-btn" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="tm-btn" onClick={onDone} disabled={busy}>Cancel</button>
        {onDelete && !asking && <button type="button" className="tm-btn" onClick={() => setAsking(true)} disabled={busy} title="Delete this quest and its guide for everyone">Delete quest</button>}
      </div>
      {asking && (
        <div className="tm-quest-confirm">
          <div className="tm-quest-error">
            Delete {row.name}{steps ? ` and its ${steps} step${steps === 1 ? '' : 's'}` : ''} for everyone? (It stays in the history, so it can be put back by hand.)
          </div>
          <div className="tm-quest-edit-buttons">
            <button
              type="button" className="tm-btn" disabled={busy}
              onClick={async () => { setBusy(true); setErr(null); try { await onDelete(); } catch (e) { setErr(e.message || String(e)); setBusy(false); setAsking(false); } }}
            >{busy ? 'Deleting…' : 'Yes, delete'}</button>
            <button type="button" className="tm-btn" onClick={() => setAsking(false)} disabled={busy}>No</button>
          </div>
        </div>
      )}
    </div>
  );
}

// chest: { quest } (the open quest). onItem(id): the item window (a reward item's icon).
// isDone, onDone(): the Done button (user 2026-11-24): ticks the quest off in the list (kept in this browser).
// onSave(quest, changes): an editor is logged in (13c), so the quest's database row can be edited; onDelete(quest):
// deletes it with its guide.
// guide: the props for QuestGuide (13d) when this quest has a database row, else null.
// onBack: back to the quest list (the quest panel shows the list OR a quest, 13f-0b).
// charName: the character profile the Done tick is kept for (only when there is more than one profile).
export default function QuestWindow({ world, chest, onItem, onClose, onBack, isDone, onDone, onSave, onDelete, guide, charName }) {
  const [editing, setEditing] = useState(null); // the quest whose form is open (13c)
  const q = chest.quest;
  const d = q.db; // the quest database's row (13b), if there is one
  const level = d ? d.level : q.level, area = d ? d.area : q.area, version = d?.wiki_version || q.v;
  const info = [level ? `Level ${level}` : null, area || null, version ? `came in ${version}` : null].filter(Boolean).join(' · ');
  const rewards = d ? d.rewards : q.reward, wiki = d ? d.wiki_reward : q.wiki;
  const doneButton = (
    <button type="button" className={`tm-btn tm-quest-follow${isDone ? ' tm-pressed' : ''}`} onClick={onDone}
      title={isDone ? 'Not done after all' : `Tick this quest off in the quest list${charName ? ` for ${charName}` : ''} (saved in this browser)`}
    >{isDone ? 'Done ✓' : 'Done'}{charName ? ` (${charName})` : ''}</button>
  );
  return (
    <div className="tm-panel tm-window tm-quest">
      <div className="tm-window-title">
        {onBack && <button type="button" className="tm-link tm-quest-back" onClick={onBack} title="Back to all quests">◂ All quests</button>}
        <span className="tm-window-name">{q.n}</span>
        <button type="button" className="tm-close" onClick={onClose} title="Fold the quest panel in" aria-label="Fold in">‹</button>
      </div>
      <div className="tm-window-body">
        {editing === q && d && onSave ? <QuestEdit world={world} row={d} onSave={(changes) => onSave(q, changes)} onDone={() => setEditing(null)} hasSteps={!!guide?.guide?.steps.length}
          steps={guide?.guide?.steps.length || 0} onDelete={onDelete ? () => onDelete(q) : null} /> : (
        <>
        {info && <div className="tm-muted">{info}</div>}
        {/* The reward with the quest's information at the top (user 2026-11-20). */}
        {/* Free text with the items as icons under it (user 2026-11-20); TibiaWiki's reward (today's Tibia) only for
            editors, as a reference. */}
        <div className="tm-quest-reward"><span className="tm-quest-reward-label">Reward:</span> {rewards || (d ? (d.reward_items?.length ? '' : 'not known') : wiki || 'not known')}</div>
        {d?.reward_items?.length > 0 && (
          <div className="tm-quest-reward-items">
            {d.reward_items.map(([id, count], j) => (
              <button type="button" className="tm-slot tm-quest-reward-item" key={j} onClick={() => onItem(id)} title={`${count > 1 ? `${count} ` : ''}${world.itemName(id)}: who buys it`}>
                <ItemIcon world={world} id={id} count={count} />
              </button>
            ))}
          </div>
        )}
        {onSave && wiki && <div className="tm-muted" title="Only editors see this: TibiaWiki describes today's Tibia">TibiaWiki: {wiki}</div>}
        {d && d.status !== 'checked' && <div className="tm-quest-draft" title="Nobody has gone through this quest's guide yet: it may be wrong">Not checked yet</div>}
        {q.listed && onDone && doneButton}
        {d?.notes && <div className="tm-quest-notes">{d.notes}</div>}
        {d && onSave && <button type="button" className="tm-btn tm-quest-follow" onClick={() => setEditing(q)} title="Change this quest (saved for everyone)">Edit</button>}
        {guide && <QuestGuide world={world} {...guide} />}
        {/* Again at the bottom, where you are when you finish the quest (user 2026-11-28). */}
        {guide && q.listed && onDone && doneButton}
        </>
        )}
      </div>
    </div>
  );
}
