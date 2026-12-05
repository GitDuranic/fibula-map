// Shared route links (slice 25): the route's places and choices written into the page's address.
// ?map=72&route=x,y,z,name;x,y,z,name&climb=lp&doors=all|k12~p32625.31917.3&helpers=2&pick=1
import { CLIMB_SPELL, CLIMB_PARCELS } from './router.js';

const PARAMS = ['route', 'climb', 'doors', 'helpers', 'pick'];
const MAX_PLACES = 10;

// The link for route (from, stops, to, helpers, pick), with its climb bits and doors ({ all, open }).
// mapId: the version, or null when the map has a fixed data folder.
export function routeLink(route, { mapId, climb, doors }) {
  const u = new URL(window.location.href);
  u.hash = '';
  for (const k of PARAMS) u.searchParams.delete(k);
  if (mapId) u.searchParams.set('map', mapId);
  const pts = [route.from, ...(route.stops || []), route.to];
  // Names lose the separators; a name is only a label.
  u.searchParams.set('route', pts.map((p) => [...p.pos, String(p.label || '').replace(/[;,]/g, ' ').trim()].join(',')).join(';'));
  const c = `${climb & CLIMB_SPELL ? 'l' : ''}${climb & CLIMB_PARCELS ? 'p' : ''}`;
  if (c) u.searchParams.set('climb', c);
  if (doors.all) u.searchParams.set('doors', 'all');
  else if (doors.open.length) u.searchParams.set('doors', doors.open.map((d) => d.replace(/,/g, '.')).join('~'));
  if (route.helpers > 0) u.searchParams.set('helpers', String(route.helpers));
  if (route.pick === 1) u.searchParams.set('pick', '1');
  return u.toString();
}

// The route in the page's address, or null: { map, points: [{ label, pos }], climb, doors: { all, open }, helpers, pick }.
export function readRouteLink() {
  const q = new URLSearchParams(window.location.search);
  const raw = q.get('route');
  if (!raw) return null;
  const points = [];
  for (const part of raw.split(';').slice(0, MAX_PLACES)) {
    const [x, y, z, ...name] = part.split(',');
    const pos = [x, y, z].map(Number);
    if (pos.some((n) => !Number.isInteger(n) || n < 0) || pos[2] > 15) continue;
    points.push({ label: name.join(' ').trim() || pos.join(', '), pos });
  }
  if (points.length < 2) return null;
  const c = q.get('climb') || '';
  const d = q.get('doors') || '';
  const open = d && d !== 'all' ? d.split('~').filter((s) => /^(k\d+|p\d+\.\d+\.\d+)$/.test(s)).map((s) => s.replace(/\./g, ',')) : [];
  return {
    map: q.get('map'),
    points,
    climb: (c.includes('l') ? CLIMB_SPELL : 0) | (c.includes('p') ? CLIMB_PARCELS : 0),
    doors: { all: d === 'all', open },
    helpers: Math.max(0, Math.min(2, parseInt(q.get('helpers'), 10) || 0)),
    pick: q.get('pick') === '1' ? 1 : 0,
  };
}

// Takes the route out of the address (a reload doesn't open it again); ?map= stays.
export function clearRouteLink() {
  const u = new URL(window.location.href);
  if (!PARAMS.some((k) => u.searchParams.has(k))) return;
  for (const k of PARAMS) u.searchParams.delete(k);
  window.history.replaceState(window.history.state, '', u);
}
