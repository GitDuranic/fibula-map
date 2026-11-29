// Prints the items (server ids, attributes) on tiles of an OTBM map, to see why a spot is what it is.
// node tools/dump-tile.js <map.otbm> x,y,z [x,y,z ...]   (a range: x1-x2,y1-y2,z)
import { walkNodes, Reader } from './lib/nodefile.js';
import { readItemAttrs } from './lib/doors.js';

const [map, ...specs] = process.argv.slice(2);
const want = new Set();
for (const s of specs) {
  const [xs, ys, z] = s.split(',');
  const [x1, x2 = x1] = xs.split('-').map(Number), [y1, y2 = y1] = ys.split('-').map(Number);
  for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) want.add(`${x},${y},${+z}`);
}
let area = null, cur = null;
walkNodes(map, (node) => {
  const r = new Reader(node.data);
  if (node.type === 4) { area = { x: r.u16(), y: r.u16(), z: r.u8() }; return true; } // TILE_AREA
  if (node.type === 5 || node.type === 14) { // TILE, HOUSETILE
    const k = `${area.x + r.u8()},${area.y + r.u8()},${area.z}`;
    cur = want.has(k) ? k : null;
    if (!cur) return false;
    if (node.type === 14) r.u32();
    const inline = [];
    while (r.left > 0) { const a = r.u8(); if (a === 3) inline.push(`flags ${r.u32()}`); else if (a === 9) inline.push(`item ${r.u16()}`); else break; }
    console.log(k, inline.join(', '));
    return true;
  }
  if (node.type === 6 && cur) { const sid = r.u16(); console.log('  ', sid, JSON.stringify(readItemAttrs(r))); return true; } // ITEM
  return true;
});
