// The town window in the side panel (user 2026-12-05): the loot you get the most gold for in this town, i.e. no other
// town pays more for it (World.bestSellsIn). Opened by a town name on the map or a town picked in search.
// notLoot (24b): item ids the editors marked "Not loot", left out. An editor (onNotLoot) gets a × on each row to mark
// it, and the marked ones of this town in a "Not loot" section at the bottom, with ↺ to bring one back.
import React from 'react';
import { ItemIcon } from './NpcWindow.jsx';

function Row({ world, row: { id, price, npcs }, onItem, onNpc, action }) {
  const name = world.itemName(id);
  return (
    <div className="tm-offer tm-town-sell">
      <button type="button" className="tm-slot tm-town-item" onClick={() => onItem(id)} title={`${name}: who buys and sells it`}>
        <ItemIcon world={world} id={id} count={1} />
      </button>
      <span className="tm-offer-name">
        <button type="button" className="tm-link" onClick={() => onItem(id)} title={`${name}: who buys and sells it`}>{name}</button>
        <span className="tm-town-npcs">
          {npcs.map((n, i) => (
            <React.Fragment key={n.n + n.p.join(',')}>
              {i > 0 && ', '}
              <button type="button" className="tm-link tm-town" onClick={() => onNpc(n)} title={`Show ${n.n} on the map`}>{n.n}</button>
            </React.Fragment>
          ))}
        </span>
      </span>
      <span className="tm-offer-price">{price} gp</span>
      {action}
    </div>
  );
}

export default function TownWindow({ world, town, notLoot, onClose, onItem, onNpc, onNotLoot }) {
  const all = world.bestSellsIn(town.n);
  const rows = all.filter((r) => !notLoot.has(r.id)), hidden = all.filter((r) => notLoot.has(r.id));
  const mark = (r, on) => (
    <button type="button" className="tm-town-mark" onClick={() => onNotLoot(r.id, on)}
      title={on ? `Not loot: take ${world.itemName(r.id)} off every town's list` : `Loot after all: put ${world.itemName(r.id)} back on the lists`}>
      {on ? '×' : '↺'}
    </button>
  );
  return (
    <div className="tm-panel tm-window">
      <div className="tm-window-title">
        <span className="tm-window-name">{town.n}</span>
        <button type="button" className="tm-close" onClick={onClose} title="Close" aria-label="Close">×</button>
      </div>
      <div className="tm-window-body">
        <div className="tm-section">
          <div className="tm-section-title">Best place to sell</div>
          {!rows.length && <div className="tm-town">No loot sells for more here than elsewhere.</div>}
          {rows.map((r) => <Row key={r.id} world={world} row={r} onItem={onItem} onNpc={onNpc} action={onNotLoot && mark(r, true)} />)}
        </div>
        {onNotLoot && hidden.length > 0 && (
          <div className="tm-section tm-town-hidden">
            <div className="tm-section-title">Not loot (only editors see these)</div>
            {hidden.map((r) => <Row key={r.id} world={world} row={r} onItem={onItem} onNpc={onNpc} action={mark(r, false)} />)}
          </div>
        )}
      </div>
    </div>
  );
}
