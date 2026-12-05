// The help window (user 2026-12-05): a small ? button next to Route and Settings opens a short tour of what the map
// can do, one page per topic, with Previous / Next and the topics as buttons on top.
// It stays open while you use the map (user 2026-12-05: "so people can use/test the features with the dialog open and
// keep reading"): no click-outside close, × or Ok closes it, and it is dragged by its title to wherever it's in the
// way least. The page and the place are kept for the next time (in this visit only).
// Pictures in the text (user 2026-12-05: "some more icons for scrolling etc"): [[token]] in a line becomes a mouse
// with the part to use in gold, a key cap, or the map's own button. Words you see on screen (menu items, tick
// boxes, labels) are [[ui:...]]: light gold between quotes (user 2026-12-05: literal texts were hard to read).
import React from 'react';

const GOLD = '#e8c040';

// A mouse, 12x17, with the left / right button or the wheel in gold; drag adds arrows.
function Mouse({ part }) {
  const on = (p) => (part === p || (part === 'drag' && p === 'left') ? GOLD : 'none');
  return (
    <svg className="tm-help-mouse" viewBox="0 0 14 19" width="14" height="19" aria-hidden="true">
      <path d="M1 7 A6 6 0 0 1 13 7 V12 A6 6 0 0 1 1 12 Z" fill="#2a2a2a" stroke="#c0c0c0" />
      <path d="M1.5 7 A5.5 5.5 0 0 1 6.5 1.5 V7 Z" fill={on('left')} />
      <path d="M12.5 7 A5.5 5.5 0 0 0 7.5 1.5 V7 Z" fill={on('right')} />
      <line x1="1" y1="7.5" x2="13" y2="7.5" stroke="#c0c0c0" />
      <line x1="7" y1="1" x2="7" y2="7.5" stroke="#c0c0c0" />
      <rect x="5.5" y="2.5" width="3" height="4" rx="1.2" fill={part === 'wheel' ? GOLD : '#2a2a2a'} stroke="#c0c0c0" strokeWidth="0.8" />
    </svg>
  );
}

const Arrows = () => (
  <svg className="tm-help-mouse" viewBox="0 0 15 15" width="15" height="15" aria-hidden="true">
    <path d="M7.5 0.5 L10 3.5 H5 Z M7.5 14.5 L10 11.5 H5 Z M0.5 7.5 L3.5 5 V10 Z M14.5 7.5 L11.5 5 V10 Z" fill={GOLD} />
    <path d="M7.5 3 V12 M3 7.5 H12" stroke={GOLD} strokeWidth="1.2" />
  </svg>
);

const WheelArrows = () => (
  <svg className="tm-help-mouse" viewBox="0 0 7 15" width="7" height="15" aria-hidden="true">
    <path d="M3.5 0.5 L6.5 4.5 H0.5 Z M3.5 14.5 L6.5 10.5 H0.5 Z" fill={GOLD} />
  </svg>
);

const Key = ({ k }) => <kbd className="tm-help-key">{k}</kbd>;

// The picture for one [[token]].
function Icon({ t }) {
  const [kind, arg] = t.split(':');
  switch (kind) {
    case 'drag': return <span className="tm-help-icon" title="Hold the left button and move the mouse"><Mouse part="drag" /><Arrows /></span>;
    case 'click': return <span className="tm-help-icon" title="Left click"><Mouse part="left" /></span>;
    case 'right': return <span className="tm-help-icon" title="Right click"><Mouse part="right" /></span>;
    case 'wheel': return <span className="tm-help-icon" title="Turn the mouse wheel"><Mouse part="wheel" /><WheelArrows /></span>;
    case 'ctrlwheel': return <span className="tm-help-icon" title="Hold Ctrl and turn the mouse wheel"><Key k="Ctrl" />+<Mouse part="wheel" /><WheelArrows /></span>;
    case 'key': return <span className="tm-help-icon">{arg.split('&').map((k, i) => <React.Fragment key={k}>{i > 0 && '+'}<Key k={k} /></React.Fragment>)}</span>;
    case 'gbtn': return <span className={`tm-gbtn tm-gbtn-${arg} tm-help-gbtn`} aria-hidden="true" />;
    case 'btn': return <span className="tm-btn tm-help-fake">{arg}</span>;
    case 'tab': return <span className="tm-fold-out tm-help-fake tm-help-tab">{arg} ›</span>;
    case 'ui': return <span className="tm-help-ui">{t.slice(3)}</span>;
    case 'ring': return <span className="tm-help-ring" aria-hidden="true" />;
    default: return null;
  }
}

// A line of text with [[token]] pictures in it.
function Line({ text }) {
  return text.split(/\[\[([^\]]+)\]\]/).map((part, i) => (i % 2 ? <Icon key={i} t={part} /> : part));
}

const PAGES = [
  {
    t: 'Moving around',
    p: [
      '[[drag]] Drag the map to move it, or use the arrow keys [[key:←]][[key:→]][[key:↑]][[key:↓]].',
      '[[wheel]] The mouse wheel zooms in and out, or use [[gbtn:zoomin]] [[gbtn:zoomout]] by the minimap or [[key:+]] [[key:-]] on the keyboard.',
      '[[gbtn:up]] [[gbtn:down]] or [[key:Page Up]] [[key:Page Down]] go a floor up or down.',
      '[[ctrlwheel]] Control + scroll (or [[key:Ctrl&+]] / [[key:Ctrl&-]]) goes a floor down or up where you look.',
      '[[click]] Click the minimap to go there.',
      '[[btn:Back]] returns to where you were (the browser\'s back key too). [[btn:Home]] or [[key:Home]] shows the whole world.',
    ],
  },
  {
    t: 'Search',
    p: [
      'Type in the [[ui:Search]] box and pick a line with [[click]] or [[key:↑]][[key:↓]] and [[key:Enter]]. You can find:',
      ['Towns, places and depots: the map goes there; a town also opens its town window, showing which loot sells there for its highest price.',
        'NPCs: the map moves to them and opens their window: what they buy and sell, where they travel, and [[btn:Conversation]].',
        'Items: every NPC that buys or sells it, with the price.',
        'Monsters: all their spawns are shown on the map; click one for its window and loot.',
        'Quests: opens the quest\'s guide.',
        'A position: type x, y, z, e.g. [[ui:32369, 32241, 7]].'],
    ],
  },
  {
    t: 'Routes',
    p: [
      '[[right]] Right-click the map and pick [[ui:Route from here]] or [[ui:Route to here]].',
      'Or press [[btn:Route]] and fill in [[ui:From]] and [[ui:To]]. NPC and quest windows have [[btn:Route here]] too.',
      'You get the fastest and the cheapest way, with boats, carpets and teleports, and the walking time. [[btn:Add destination]] adds another stop.',
      'In the Route panel, fill in your [[ui:Level]], [[ui:Boots of haste]] and haste spell ([[ui:No haste]], [[ui:Haste]] or [[ui:Strong haste]]) to get realistic travel times.',
      'Tick [[ui:Exani hur (levitate)]] or [[ui:3 parcels]] to let routes go up walls (and down) using these.',
      'Tick [[ui:Open all locked doors]] to let routes go through doors locked with keys. Doors can also be opened or locked one by one: [[click]] click a locked door and press [[btn:Unlock]] or [[btn:Lock]].',
      'Click [[btn:Share]] to share your current route with a friend.',
    ],
  },
  {
    t: 'Quests',
    p: [
      '[[tab:Quests]] on the left lists the quests by area with the level needed. Type in [[ui:Find a quest, area or reward]] to find one. Pick one for its guide.',
      'The guide shows each step on the map with numbers: who to talk to and what to say ([[click]] click a line to copy it), keys, what to bring, and the reward chest.',
      '[[btn:Show route]] walks you through a part. Tick each step as you go; [[btn:Back a step]] and [[btn:Start over]] undo.',
      '[[btn:Done]] ticks the quest on the quest list. Create a profile with the [[btn:New]] button to keep track of each character\'s quest progress.',
      '[[ring]] Gold rings on the map are reward chests; [[click]] click one to open its quest.',
    ],
  },
  {
    t: 'Spells',
    p: [
      '[[tab:Spells]] opens the spellbook: a tab per vocation, each spell with its words, level, magic level and mana.',
      '[[click]] Click a spell for where to learn it: the teachers per town and the price. Click a teacher to go to them.',
    ],
  },
  {
    t: 'Selling loot',
    p: [
      'By item: search the item. The item window lists who buys it, for how much, and where.',
      'By town: [[click]] click a town\'s name or search the town. The town window shows the loot that sells best in that town, and to which NPC.',
      'By monster: [[click]] click a monster on the map for all its loot; click an item for its buyers.',
    ],
  },
  {
    t: 'Right-click and exiva',
    p: [
      '[[right]] Right-click the map for [[ui:Route from here]], [[ui:Route to here]], [[ui:Add destination here]], [[ui:Clear route]] and [[ui:Exiva here]].',
      '[[ui:Exiva here]]: give the answer ([[ui:Distance]] and [[ui:Direction]]) in the exiva box at the top right, or [[click]] click the zone on the map that matches the answer your exiva gave. The map marks where the player can be.',
      'The exiva box at the top right shows under [[ui:Next exiva from:]] where best to travel to, to get the most information possible from your next exiva.',
      '[[ui:Add exiva here]] adds another one, also a friend\'s, to narrow it down.',
      '[[click]] Click an NPC for its window, a monster for its spawn, a door for its key.',
    ],
  },
  {
    t: 'Settings',
    p: [
      '[[btn:Settings]] opens them:',
      ['[[ui:Map version]]: 7.1 or 7.2; quests, NPCs and monsters follow it.',
        '[[ui:Labels and markers]]: everything the map draws over the game. Off: the world as the game shows it.',
        'Fold it open with ▸ for each one: [[ui:Town names]], [[ui:NPC names]], [[ui:Creatures pop out]] (larger and over roofs when zoomed out), [[ui:Shops]], [[ui:Spawn amounts]], [[ui:Spawn timers]], [[ui:Quest hints]] (plates, levers, mud holes) and [[ui:Door keys]].',
        '[[ui:Refresh tiles]]: coloured tiles are reset at server save, so items left there are gone.',
        '[[ui:Players in houses]]: who rents each house.',
        '[[ui:Cinematic mode]]: camera moves for recording films (adds a [[tab:Cinema]] tab).'],
      'Hover over a button or tick box for a short explanation of it.',
    ],
  },
];

let lastPage = 0;
let lastPos = null; // { x, y } in the map's pixels, once dragged

export default function HelpWindow({ style, onClose }) {
  const [page, setPageState] = React.useState(lastPage);
  const [pos, setPos] = React.useState(lastPos);
  const ref = React.useRef(null);
  const setPage = (i) => { lastPage = i; setPageState(i); };
  const cur = PAGES[page];

  // Drag by the title. The window's zoom (UI scale) makes its own pixels differ from the mouse's: divide by it.
  const onTitleDown = (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    const el = ref.current, z = parseFloat(getComputedStyle(el).zoom) || 1;
    const parent = el.offsetParent.getBoundingClientRect();
    const start = { mx: e.clientX, my: e.clientY, x: el.offsetLeft, y: el.offsetTop };
    const move = (ev) => {
      const x = Math.max(0, Math.min(parent.width / z - el.offsetWidth, start.x + (ev.clientX - start.mx) / z));
      const y = Math.max(0, Math.min(parent.height / z - 20, start.y + (ev.clientY - start.my) / z));
      lastPos = { x, y }; setPos(lastPos);
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    e.preventDefault();
  };

  return (
    <div
      ref={ref} className="tm-panel tm-window tm-settings tm-help" role="dialog" aria-label="Help"
      style={{ ...style, ...(pos ? { left: pos.x, top: pos.y, transform: 'none' } : null) }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        else if (e.key === 'ArrowRight' && page < PAGES.length - 1) setPage(page + 1);
        else if (e.key === 'ArrowLeft' && page > 0) setPage(page - 1);
      }}
    >
      <div className="tm-window-title tm-help-title" onPointerDown={onTitleDown} title="Drag to move the help out of the way">
        <span className="tm-window-name">Help</span>
        <button type="button" className="tm-close" onClick={onClose} title="Close the help" aria-label="Close the help">×</button>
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
            ? <ul key={i} className="tm-help-list">{x.map((li) => <li key={li}><Line text={li} /></li>)}</ul>
            : <p key={i} className="tm-help-text"><Line text={x} /></p>))}
          {page === 0 && <p className="tm-help-text tm-muted">The help stays open while you try things on the map; drag its title to move it.</p>}
        </div>
      </div>
      <div className="tm-settings-buttons tm-help-buttons">
        <button type="button" className="tm-btn" onClick={() => setPage(page - 1)} disabled={page === 0}>Previous</button>
        <span className="tm-muted">{page + 1} / {PAGES.length}</span>
        {page < PAGES.length - 1
          ? <button type="button" className="tm-btn" onClick={() => setPage(page + 1)}>Next</button>
          : <button type="button" className="tm-btn" onClick={onClose}>Ok</button>}
      </div>
    </div>
  );
}
