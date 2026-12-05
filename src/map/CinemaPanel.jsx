// Cinematic mode's panel (Ryndean 2026-12-04, see engine/cinema.js): in the left panel like the spellbook. The shot
// list, each shot with how the camera gets there (cut, pan or leap), how long that takes and how long it stays; the
// frame's shape; and Play, which loads the way and plays the shots in a clean frame (TibiaMap's stage) to record
// with OBS. A frame on the map shows what a shot added now takes in.
import React from 'react';
import { FRAMES } from './engine/cinema.js';

const MOVES = [['leap', 'Leap'], ['pan', 'Pan'], ['cut', 'Cut']];

// A number field in seconds (half seconds), empty or negative read as 0.
function Secs({ value, onChange, title }) {
  return (
    <input
      type="number" className="tm-input tm-cine-secs" min={0} step={0.5} value={value} title={title}
      onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
    />
  );
}

export default function CinemaPanel({ world, cinema, onChange, onAdd, onAddGame, onGo, onPlay, busy, onClose }) {
  const { shots } = cinema;
  const set = (patch) => onChange({ ...cinema, ...patch });
  const setShot = (i, patch) => set({ shots: shots.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const move = (i, d) => {
    const n = [...shots];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    set({ shots: n });
  };
  const place = (s) => { const t = world.townOf([s.x + 7 - Math.min(s.z, 7), s.y + 7 - Math.min(s.z, 7), s.z]); return t ? `near ${t}` : 'shot'; };
  const floor = (z) => (z === 7 ? 'ground' : z < 7 ? `+${7 - z}` : `-${z - 7}`);
  return (
    <div className="tm-panel tm-window tm-cinema">
      <div className="tm-window-title">
        <span className="tm-window-name">Cinematic mode</span>
        <button type="button" className="tm-close" onClick={onClose} title="Fold the cinematic mode in" aria-label="Fold in">‹</button>
      </div>
      <div className="tm-window-body">
        <div className="tm-cine-row">
          <span>Frame</span>
          {FRAMES.map(([id, label]) => (
            <button key={id} type="button" className={`tm-btn${cinema.frame === id ? ' tm-btn-on' : ''}`} onClick={() => set({ frame: id })}>{label}</button>
          ))}
        </div>
        <div className="tm-muted">The light frame on the map is what a shot added now takes in.</div>
        <div className="tm-cine-row">
          <button type="button" className="tm-btn" onClick={onAdd} title="Add a shot of what's in the frame">Add this view</button>
          <button type="button" className="tm-btn" onClick={onAddGame} title="Add the game's view (15 x 11 tiles, roofs as in the game) centred on the tile in the middle of the frame. Or right-click a tile: Game view here.">Add game view</button>
        </div>
        <div className="tm-quest-rows tm-cine-shots">
          {!shots.length && <div className="tm-muted">No shots yet. Go to where the film starts and add it, then the next place.</div>}
          {shots.map((s, i) => (
            <div key={s.id} className="tm-cine-shot">
              <div className="tm-cine-row">
                <span className="tm-cine-name" title={`${Math.floor(s.x + 7 - Math.min(s.z, 7))}, ${Math.floor(s.y + 7 - Math.min(s.z, 7))}, ${s.z}`}>
                  {i + 1}. {place(s)}, floor {floor(s.z)}{s.game ? ', game view' : ''}
                </span>
                <button type="button" className="tm-btn tm-cine-small" onClick={() => onGo(s)} title="Show this shot on the map">Go</button>
                <button type="button" className="tm-btn tm-cine-small" disabled={!i} onClick={() => move(i, -1)} title="Earlier">▲</button>
                <button type="button" className="tm-btn tm-cine-small" disabled={i === shots.length - 1} onClick={() => move(i, 1)} title="Later">▼</button>
                <button type="button" className="tm-btn tm-cine-small" onClick={() => set({ shots: shots.filter((_, j) => j !== i) })} title="Remove this shot">×</button>
              </div>
              <div className="tm-cine-row">
                {i ? (
                  <>
                    <select className="tm-select tm-cine-move" value={s.move} onChange={(e) => setShot(i, { move: e.target.value })} title="How the camera gets here from the shot before">
                      {MOVES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </select>
                    {s.move !== 'cut' && <><Secs value={s.dur} onChange={(dur) => setShot(i, { dur })} title="Seconds the move takes" /><span>s</span></>}
                    {s.move !== 'cut' && s.z !== shots[i - 1].z && (
                      <button
                        type="button" className={`tm-btn tm-cine-small tm-cine-blur${s.blur ? ' tm-btn-on' : ''}`}
                        onClick={() => setShot(i, { blur: !s.blur })} aria-pressed={!!s.blur}
                        title="Blur the picture while the camera passes the floors on the way here (softens a dive through several floors)"
                      >Blur</button>
                    )}
                  </>
                ) : <span className="tm-cine-move">Start</span>}
                <span className="tm-cine-hold">hold</span>
                <Secs value={s.hold} onChange={(hold) => setShot(i, { hold })} title="Seconds the camera stays here" />
                <span>s</span>
              </div>
            </div>
          ))}
        </div>
        <div className="tm-cine-row">
          <span>Wait</span>
          <Secs value={cinema.delay} onChange={(delay) => set({ delay })} title="Seconds the first shot stays still before the film starts, to start recording" />
          <span>s first</span>
          <label className="tm-check" title="Play in full screen (Esc leaves it)">
            <input type="checkbox" checked={cinema.full} onChange={(e) => set({ full: e.target.checked })} />
            <span>Full screen</span>
          </label>
        </div>
        <button type="button" className="tm-btn tm-cine-play" disabled={!shots.length || !!busy} onClick={onPlay}>{busy || 'Play'}</button>
        <div className="tm-muted">While it plays: Space plays it again from the start, Esc ends it.</div>
      </div>
    </div>
  );
}
