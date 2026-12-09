// The route panel in the side panel: From / To fields (using the search) and the route found.
import React, { useState } from 'react';
import { routeTime, routeLegs, LEVITATE_MANA, routeTools, CLIMB_SPELL, CLIMB_PARCELS } from './engine/router.js';

// The character's speed (the client's speed value), from the TVP server (see the design doc, run times):
// base = 70 + (level - 1); haste adds base * 30 / 100, strong haste base * 70 / 100 (whole numbers);
// boots of haste add 20; speed = 2 * (base + extra) + 80.
export function speedOf({ level, haste, boh }) {
  const base = 70 + Math.max(0, (level || 1) - 1);
  const extra = (haste === 'haste' ? Math.floor(base * 30 / 100) : haste === 'strong' ? Math.floor(base * 70 / 100) : 0) + (boh ? 20 : 0);
  return 2 * (base + extra) + 80;
}
// Haste spells (TVP data/scripts/spells/support): how long they last and what they cost.
export const HASTE = { haste: { name: 'Haste', ms: 60000, mana: 60 }, strong: { name: 'Strong haste', ms: 42500, mana: 100 } };

// What the character may climb and drop with (the router's "climb" option): exani hur and/or 3 parcels.
export const climbOf = (c) => (c.levitate ? CLIMB_SPELL : 0) | (c.parcels ? CLIMB_PARCELS : 0);

// Stops between From and To (slice 19a): up to 10 destinations in all (user 2026-11-29: "up to say... 10?").
export const MAX_STOPS = 9;

// A place for a route (from a search result): { label, pos: [x, y, z] }, or null for results without a spot.
// A quest is its reward chest on this map version (user 2026-12-06: picking Double Hero Quest as To did nothing).
// A house renter is their front door (place.go): routes don't go into houses.
export function routePoint(r, world) {
  if (r.kind === 'Position') return { label: r.name, pos: [r.pos.x, r.pos.y, r.pos.z] };
  if (r.kind === 'NPC') return { label: r.npc.n, pos: r.npc.p };
  if (r.place) return { label: r.name, pos: r.place.go || r.place.p };
  if (r.kind === 'Quest') {
    const c = world?.questChests().chests.find((x) => x.quest === r.quest);
    return c ? { label: r.name, pos: c.p } : null;
  }
  return null;
}

// children: buttons after the field (a stop's move and remove). autoFocus + onCancel: the new destination's field,
// gone again when left without picking a place.
function RouteField({ world, label, point, onPick, placeholder, children, autoFocus, onCancel }) {
  const [text, setText] = useState(null); // null: show the chosen point's label
  const [results, setResults] = useState([]);
  const [active, setActive] = useState(0);
  const value = text ?? point?.label ?? '';
  const search = (t) => {
    setText(t);
    setResults(world.search(t, 20).filter((r) => r.kind !== 'Item' && routePoint(r, world)).slice(0, 10)); // only what has a spot
    setActive(0);
  };
  const pick = (r) => {
    const p = r && routePoint(r, world);
    if (!p) return;
    setText(null);
    setResults([]);
    onPick(p);
  };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(results.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(results[active] || world.search(value, 20).find((r) => r.kind !== 'Item' && routePoint(r, world))); }
    else if (e.key === 'Escape') { setText(null); setResults([]); onCancel?.(); }
  };
  return (
    <div className="tm-route-field">
      <span className="tm-route-label">{label}</span>
      <div className="tm-route-input">
        <input
          className="tm-input" value={value} placeholder={placeholder} spellCheck={false} autoComplete="off"
          onChange={(e) => search(e.target.value)} onKeyDown={onKey} autoFocus={autoFocus}
          onBlur={() => setTimeout(() => { setResults([]); setText(null); onCancel?.(); }, 150)}
        />
        {results.length > 0 && (
          <div className="tm-results tm-results-float" role="listbox">
            {results.map((r, i) => (
              <button
                type="button" key={`${r.kind}:${r.name}:${i}`} role="option" aria-selected={i === active}
                className={i === active ? 'tm-result tm-active' : 'tm-result'}
                onMouseDown={(e) => { e.preventDefault(); pick(r); }} onMouseEnter={() => setActive(i)}
              >
                <span className="tm-offer-name">{r.name}</span>
                <span className="tm-result-kind">{r.kind}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

export const fmtTime = (ms) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Pressure plates that need other players (slice 18): who stands where, e.g. "a friend on the plate at 32468, 32119, 14
// (Mintwallin sewers)" or "two friends on the plates at ... and ... (Demon Helmet)".
export const plateText = (p) => `${p.helpers === 2 ? 'two friends' : 'a friend'} on the plate${p.plates.length > 1 ? 's' : ''} at ${p.plates.map((q) => q.join(', ')).join(' and ')} (${p.n})`;
// What a passage asks of you, for the route's lines: pull a lever (slice 20a) or a friend on a plate.
export const needText = (p) => (p.lever ? `Pull the lever at ${p.lever.join(', ')} (${p.n})` : `Needs ${plateText(p)}`);
const gp = (n) => (n ? `${n} gp` : 'free');

// One leg of the route: a walk, or a passage with an NPC.
function legText(l) {
  if (l.kind === 'npc') return <><b>{l.npc}</b>: to {l.dest}, {gp(l.price)}</>;
  const extra = [l.floors && plural(l.floors, 'floor change'), l.teleports && plural(l.teleports, 'forcefield'),
    l.levitate && `${l.levitate}× exani hur`, l.parcels && `${l.parcels}× parcels`].filter(Boolean);
  return <>Walk {plural(l.steps, 'step')}{extra.length ? `, ${extra.join(', ')}` : ''} ({fmtTime(l.time)})</>;
}

const LegList = ({ legs }) => (
  <ol className="tm-route-legs">
    {legs.map((l, i) => <li key={i} className={l.kind === 'npc' ? 'tm-leg-npc' : undefined}>{legText(l)}</li>)}
  </ol>
);

// route.offer (slice 18): a way through pressure plates that needs other players, faster than the route shown or the
// only one: { helpers, plates, saves (ms) | null (the only way) }; onOffer(yes) answers the box (for this route only).
// onPoints(list): From, the stops and To as one list, after a stop is moved, removed or added (slice 19a).
// onShare(): the link to this route (slice 25), copied by the Share button.
export default function RoutePanel({ world, route, char, onChar, onFrom, onTo, onPoints, onSwap, onClose, onShow, onPick, doorsAll, onDoorsAll, onOffer, onShare }) {
  const routes = route.result?.routes || [];
  const r = routes[route.pick] || routes[0];
  const speed = speedOf(char);
  const time = r ? routeTime(r.path, speed) : 0;
  const spell = HASTE[char.haste];
  const casts = spell && time ? Math.ceil(time / spell.ms) : 0; // recast the moment it runs out (user's choice)
  const legs = r ? routeLegs(r.path, speed) : [];
  const levitates = r ? r.path.filter((e) => e[3] === 'levitate').length : 0;
  const parcelClimbs = r ? r.path.filter((e) => e[3] === 'parcels').length : 0;
  const tools = r ? routeTools(r.path) : [];
  const stops = route.stops || [];
  const pts = [route.from, ...stops, route.to];
  const [adding, setAdding] = useState(false); // the empty field for one more destination
  // Share (slice 25): 'copied' for 2 s, or the link itself when the browser won't copy (shown to copy by hand).
  const [shared, setShared] = useState(null);
  const share = async () => {
    const link = onShare();
    try {
      // A browser may leave it waiting (no focus, a permission): after 1 s the link is shown instead.
      await Promise.race([navigator.clipboard.writeText(link), new Promise((_, no) => setTimeout(no, 1000))]);
      setShared('copied');
      setTimeout(() => setShared((x) => (x === 'copied' ? null : x)), 2000);
    } catch { setShared(link); }
  };
  const canAdd = !!(route.from && route.to) && stops.length < MAX_STOPS;
  // Move place i one up or down, or take it out.
  const move = (i, d) => { const l = [...pts]; [l[i], l[i + d]] = [l[i + d], l[i]]; onPoints(l); };
  const remove = (i) => onPoints(pts.filter((_, j) => j !== i));
  // Its buttons, once there are stops.
  const stopBtns = (i) => stops.length > 0 && (
    <span className="tm-route-stop-btns">
      <button type="button" className="tm-btn tm-route-mini" onClick={() => move(i, -1)} disabled={i === 0} title="Earlier" aria-label="Move up">↑</button>
      <button type="button" className="tm-btn tm-route-mini" onClick={() => move(i, 1)} disabled={i === pts.length - 1} title="Later" aria-label="Move down">↓</button>
      <button type="button" className="tm-btn tm-route-mini" onClick={() => remove(i)} title="Take this place out of the route" aria-label="Remove">×</button>
    </span>
  );
  return (
    <div className="tm-panel tm-route">
      <div className="tm-window-title">
        <span className="tm-window-name">Route</span>
        <button type="button" className="tm-close" onClick={onClose} title="Close the route" aria-label="Close the route">×</button>
      </div>
      <div className="tm-route-body">
        <RouteField world={world} label="From" point={route.from} onPick={onFrom} placeholder="Town, NPC or x, y, z">{stopBtns(0)}</RouteField>
        {stops.map((p, i) => (
          <RouteField
            key={i} world={world} label={String(i + 1)} point={p} placeholder="Town, NPC or x, y, z"
            onPick={(q) => onPoints(pts.map((x, j) => (j === i + 1 ? q : x)))}
          >{stopBtns(i + 1)}</RouteField>
        ))}
        <RouteField world={world} label="To" point={route.to} onPick={onTo} placeholder="Town, NPC or x, y, z">{stopBtns(pts.length - 1)}</RouteField>
        {adding && canAdd && (
          <RouteField
            world={world} label="Then" point={null} placeholder="One more destination" autoFocus onCancel={() => setAdding(false)}
            onPick={(q) => { setAdding(false); onPoints([...pts, q]); }}
          />
        )}
        {/* Under the places (user 2026-11-29: they were in a weird spot down by Show) */}
        <div className="tm-route-actions tm-route-place-btns">
          <button type="button" className="tm-btn" onClick={() => setAdding(true)} disabled={!canAdd || adding} title={`One more destination after To (up to ${MAX_STOPS + 1} in all)`}>Add destination</button>
          <button type="button" className="tm-btn" onClick={onSwap} disabled={!route.from && !route.to} title="Reverse the route: start and destination (and the stops) swap">Swap</button>
        </div>
        <div className="tm-route-char">
          <label className="tm-route-level">Level
            <input
              className="tm-input" type="number" min={1} max={999} value={char.level}
              onChange={(e) => onChar({ ...char, level: e.target.value === '' ? '' : Math.max(1, Math.min(999, parseInt(e.target.value, 10) || 1)) })}
            />
          </label>
          <select className="tm-input tm-select" value={char.haste} onChange={(e) => onChar({ ...char, haste: e.target.value })} title="Haste spell, recast whenever it runs out">
            <option value="none">No haste</option>
            <option value="haste">Haste</option>
            <option value="strong">Strong haste</option>
          </select>
        </div>
        <label className="tm-check">
          <input type="checkbox" checked={char.boh} onChange={(e) => onChar({ ...char, boh: e.target.checked })} /> Boots of haste
          <span className="tm-speed">speed {speed}</span>
        </label>
        <label className="tm-check" title="Go a floor up or down with exani hur up / exani hur down, 50 mana each">
          <input type="checkbox" checked={!!char.levitate} onChange={(e) => onChar({ ...char, levitate: e.target.checked })} /> Exani hur (levitate)
        </label>
        <label className="tm-check" title="Climb with 3 parcels under you, or drop down onto 3 parcels thrown down first">
          <input type="checkbox" checked={!!char.parcels} onChange={(e) => onChar({ ...char, parcels: e.target.checked })} /> 3 parcels
        </label>
        <label className="tm-check" title="Locked doors block routes; unlock them one by one by clicking them on the map, or all at once here">
          <input type="checkbox" checked={doorsAll} onChange={(e) => onDoorsAll(e.target.checked)} /> Open all locked doors
        </label>
        <div className="tm-route-actions">
          <button type="button" className="tm-btn" onClick={share} disabled={!route.from || !route.to} title="Copy a link to this route, to send to someone">{shared === 'copied' ? 'Link copied' : 'Share'}</button>
          <button type="button" className="tm-btn" onClick={onShow} disabled={!r} title="Show the whole route">Show</button>
        </div>
        {shared && shared !== 'copied' && (
          <input className="tm-input tm-route-link" readOnly value={shared} autoFocus onFocus={(e) => e.target.select()} onBlur={() => setShared(null)} aria-label="Link to this route" />
        )}
        <div className="tm-route-result">
          {route.busy && 'Finding the way...'}
          {!route.busy && route.result?.error && !route.offer && <span className="tm-error">{route.result.error}</span>}
          {!route.busy && route.offer && (
            <div className="tm-route-ask">
              <div>
                {route.offer.saves == null ? 'The only way here needs ' : `${fmtTime(route.offer.saves)} faster with `}
                {route.offer.plates.map(plateText).join(', and ')}.
              </div>
              <div>Do you have {route.offer.helpers === 2 ? 'two players' : 'a second player'} to stand there?</div>
              <div className="tm-route-actions">
                <button type="button" className="tm-btn" onClick={() => onOffer(true)}>Yes</button>
                <button type="button" className="tm-btn" onClick={() => onOffer(false)}>No</button>
              </div>
            </div>
          )}
          {!route.busy && route.result?.locked && (
            <div className="tm-route-locked">
              Locked doors are in the way: {route.result.locked.map((d) => (d.key ? `key ${d.key}` : `a door at ${d.p.join(', ')} (key unknown)`)).join(', ')}.
              Unlock them on the map, or tick "Open all locked doors".
            </div>
          )}
          {!route.busy && routes.length > 1 && (
            <div className="tm-route-choice" role="tablist">
              {routes.map((x, i) => (
                <button
                  type="button" key={x.name} role="tab" aria-selected={x === r}
                  className={x === r ? 'tm-btn tm-route-pick tm-pressed' : 'tm-btn tm-route-pick'} onClick={() => onPick(i)}
                >
                  <span>{x.name}</span><span>{fmtTime(routeTime(x.path, speed))}, {gp(x.gold)}</span>
                </button>
              ))}
            </div>
          )}
          {!route.busy && route.cheapBusy && <div className="tm-route-note">Looking for a cheaper way...</div>}
          {!route.busy && r && (
            <>
              <div className="tm-route-time">{fmtTime(time)}{r.gold ? `, ${r.gold} gp` : ''}</div>
              {tools.length > 0 && <div className="tm-route-tools">Bring: {tools.join(', ')}</div>}
              {spell && <div>{spell.name}: {plural(casts, 'cast')}, {casts * spell.mana} mana</div>}
              {levitates > 0 && <div>Exani hur: {plural(levitates, 'cast')}, {levitates * LEVITATE_MANA} mana</div>}
              {parcelClimbs > 0 && <div>Parcels: 3 each time, {3 * parcelClimbs} in all (they stay behind)</div>}
              {r.plates?.map((p, i) => <div key={i} className="tm-route-plate">{needText(p)}</div>)}
              {r.segs?.length > 1 ? r.segs.map((seg, si) => (
                // With stops: the legs per destination, under its number (as on the map) and name.
                <div key={si} className="tm-route-seg">
                  <div className="tm-route-seg-name">{si + 1 < r.segs.length ? `${si + 1}. ` : 'To: '}{pts[si + 1]?.label} ({fmtTime(routeTime(seg, speed))})</div>
                  <LegList legs={routeLegs(seg, speed)} />
                </div>
              )) : <LegList legs={legs} />}
            </>
          )}
          {!route.busy && !route.result && 'Right-click the map, or fill in both fields.'}
        </div>
      </div>
    </div>
  );
}
