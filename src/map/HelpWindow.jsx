// The help window (user 2026-12-05): a small ? button next to Route and Settings opens a short tour of what the map
// can do, one page per topic, with Previous / Next and the topics as buttons on top. A popup like Settings; a click
// outside, Escape or Ok closes it. The page you were on is kept for the next time (in this visit only).
import React from 'react';

const PAGES = [
  {
    t: 'Moving around',
    p: [
      'Drag the map to move it; the mouse wheel zooms. The buttons by the minimap zoom and go a floor up or down; Page Up / Page Down do the same.',
      'Ctrl + mouse wheel (or Ctrl + + / -) goes a floor down or up where you look.',
      'Click the minimap to go there. Back returns to where you were (the browser\'s back key too), Home shows the whole world.',
      'Zoomed out, click a town\'s name for its Town window (see Selling loot).',
    ],
  },
  {
    t: 'Search',
    p: [
      'Type in Search and pick a line (arrow keys + Enter work). You can find:',
      ['Towns, places and depots: the map goes there; a town also opens its Town window.',
        'NPCs: the map goes to them and opens their window: what they buy and sell, travel, and their conversation.',
        'Items: every NPC that buys or sells it, with the price.',
        'Monsters: all their spawns are ringed on the map; click one for its window and loot.',
        'Quests: opens the quest\'s guide.',
        'A position: type x, y, z (e.g. 32369, 32241, 7).'],
    ],
  },
  {
    t: 'Routes',
    p: [
      'Right-click the map: Route from here / Route to here. Or press Route and fill in From and To; NPC and quest windows have Route here too.',
      'You get the fastest and the cheapest way, with boats, carpets and teleports, and the walking time. Add destination puts stops in between.',
      'In the Route panel set your level, haste and boots of haste for the times; tick Exani hur or 3 parcels to climb, and Open all locked doors (or click a locked door to unlock it with its key).',
      'Share copies a link to the route to send to someone.',
    ],
  },
  {
    t: 'Quests',
    p: [
      'The Quests tab on the left lists the quests by area with the level needed; find one by name, area or reward. Pick one for its guide.',
      'The guide shows each step on the map with numbers: who to talk to and what to say (click a line to copy it), keys, what to bring, and the reward chest.',
      'Show route walks you through a part; tick steps as you go and Done when finished. Each character you add keeps its own done quests.',
      'Gold rings on the map are reward chests; click one to open its quest.',
    ],
  },
  {
    t: 'Spells',
    p: [
      'The Spells tab opens the spellbook: tabs per vocation, each spell with its words, level, magic level and mana.',
      'Click a spell for where to learn it: the teachers per town and the price; click a teacher to go to them.',
    ],
  },
  {
    t: 'Selling loot',
    p: [
      'By item: search the item, or click it in a monster or NPC window. The item window lists who buys it, for how much, and where.',
      'By town: click a town\'s name (zoomed out) or search the town. The Town window shows the loot that sells best in that town, and to which NPC.',
      'By monster: click a monster on the map (zoomed in) for all its loot; click an item for its buyers.',
    ],
  },
  {
    t: 'Right-click and exiva',
    p: [
      'Right-click the map for Route from / to here, Add destination, Clear route, and Exiva here.',
      'Exiva here: give the answer (direction and distance) and the map marks where the player can be. Add more exivas, also from a friend, to narrow it down.',
      'Click an NPC for its window, a monster for its spawn, a door for its key.',
    ],
  },
  {
    t: 'Settings',
    p: [
      ['Map version: 7.1 or 7.2; quests, NPCs and monsters follow it.',
        'Labels and markers: everything the map draws over the game. Fold it open (▸) for each one: town names, NPC names, creatures pop out (larger and over roofs when zoomed out), shops, spawn amounts, spawn timers, quest hints (plates, levers, mud holes) and door keys. Off: the world as the game shows it.',
        'Refresh tiles: coloured tiles are reset at server save, so items left there are gone.',
        'Players in houses: who rents each house.',
        'Cinematic mode: camera moves for recording films (adds a Cinema tab).'],
      'Hover over a button or tick box for a short explanation of it.',
    ],
  },
];

let lastPage = 0;

export default function HelpWindow({ style, onClose }) {
  const [page, setPageState] = React.useState(lastPage);
  const setPage = (i) => { lastPage = i; setPageState(i); };
  const cur = PAGES[page];
  return (
    <>
      <div className="tm-menu-catcher" onPointerDown={onClose} />
      <div className="tm-panel tm-window tm-settings tm-help" style={style} role="dialog" aria-label="Help"
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
          else if (e.key === 'ArrowRight' && page < PAGES.length - 1) setPage(page + 1);
          else if (e.key === 'ArrowLeft' && page > 0) setPage(page - 1);
        }}>
        <div className="tm-window-title">
          <span className="tm-window-name">Help</span>
        </div>
        <div className="tm-window-body">
          <div className="tm-help-topics" role="tablist">
            {PAGES.map((pg, i) => (
              <button key={pg.t} type="button" role="tab" aria-selected={i === page}
                className={`tm-btn${i === page ? ' tm-btn-on' : ''}`} onClick={() => setPage(i)}>{pg.t}</button>
            ))}
          </div>
          <div className="tm-section">
            <div className="tm-section-title">{cur.t}</div>
            {cur.p.map((x, i) => (Array.isArray(x)
              ? <ul key={i} className="tm-help-list">{x.map((li) => <li key={li}>{li}</li>)}</ul>
              : <p key={i} className="tm-help-text">{x}</p>))}
          </div>
        </div>
        <div className="tm-settings-buttons tm-help-buttons">
          <button type="button" className="tm-btn" onClick={() => setPage(page - 1)} disabled={page === 0}>Previous</button>
          <span className="tm-muted">{page + 1} / {PAGES.length}</span>
          {page < PAGES.length - 1
            ? <button type="button" className="tm-btn" onClick={() => setPage(page + 1)} autoFocus>Next</button>
            : <button type="button" className="tm-btn" onClick={onClose} autoFocus>Ok</button>}
        </div>
      </div>
    </>
  );
}
