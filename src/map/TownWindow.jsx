// The town window in the side panel (user 2026-12-05): the loot you get the most gold for in this town, i.e. no other
// town pays more for it (World.bestSellsIn). Opened by a town name on the map or a town picked in search.
import React from 'react';
import { ItemIcon } from './NpcWindow.jsx';

export default function TownWindow({ world, town, onClose, onItem, onNpc }) {
  const rows = world.bestSellsIn(town.n);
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
          {rows.map(({ id, price, npcs }) => {
            const name = world.itemName(id);
            return (
              <div className="tm-offer tm-town-sell" key={id}>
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
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
