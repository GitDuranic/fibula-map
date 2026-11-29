// A player shop's window in the side panel (user 2026-11-29, "Heart's shop"): who runs it, where, and the way there.
import React from 'react';

export default function ShopWindow({ shop, onClose, onRoute }) {
  const [x, y, z] = shop.p;
  return (
    <div className="tm-panel tm-window">
      <div className="tm-window-title">
        <span className="tm-window-name">{shop.name}</span>
        <button type="button" className="tm-close" onClick={onClose} title="Close" aria-label="Close">×</button>
      </div>
      <div className="tm-window-body">
        <div className="tm-npc-pos">{x}, {y}, {z}</div>
        <div className="tm-shop-line">Run by <span className="tm-shop-owner">{shop.owner}</span></div>
        <div className="tm-shop-line tm-muted">{shop.house}</div>
        <div className="tm-npc-acts">
          <button type="button" className="tm-btn" onClick={onRoute} title="Find the way to this shop">Route here</button>
        </div>
      </div>
    </div>
  );
}
