// Character profiles for the quest log (user 2026-11-28: "people play multiple characters ... keep track of your
// done quests per character, in local storage. It should be possible to name those profiles their character name").
// Kept in this browser: { list: [{ id, name }], cur: id }. Each profile has its own done quests, step progress and
// packed bring list: the same localStorage keys with ":<id>" after them. The first profile ('c1') uses the keys as
// they were, so what players ticked before profiles existed stays with it.
const KEY = 'tm-chars';
const FIRST = 'c1';

export function readChars() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY));
    if (c?.list?.length) return { list: c.list, cur: c.list.some((x) => x.id === c.cur) ? c.cur : c.list[0].id };
  } catch { /* private mode, or nothing kept yet */ }
  return { list: [{ id: FIRST, name: 'Character 1' }], cur: FIRST };
}
function save(c) {
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* private mode */ }
  return c;
}

// The localStorage key of a per-character value for the current profile.
export function charKey(base) {
  const { cur } = readChars();
  return cur === FIRST ? base : `${base}:${cur}`;
}
// What each profile keeps (removed with it).
const PER_CHAR = ['tm-quests-done', 'tm-quest-progress', 'tm-bring-packed'];

export const setCurrentChar = (id) => save({ ...readChars(), cur: id });
// A new profile, made the current one.
export function addChar(name) {
  const c = readChars();
  let n = 2;
  while (c.list.some((x) => x.id === `c${n}`)) n++;
  const id = `c${n}`;
  return save({ list: [...c.list, { id, name: name || `Character ${c.list.length + 1}` }], cur: id });
}
export function renameChar(id, name) {
  const c = readChars();
  return save({ ...c, list: c.list.map((x) => (x.id === id ? { ...x, name } : x)) });
}
// Removes a profile and what it kept (never the last one).
export function deleteChar(id) {
  const c = readChars();
  if (c.list.length < 2) return c;
  try { for (const b of PER_CHAR) localStorage.removeItem(id === FIRST ? b : `${b}:${id}`); } catch { /* private mode */ }
  const list = c.list.filter((x) => x.id !== id);
  // The first profile's data lives under the plain keys: when it goes, the next profile takes them over there.
  if (id === FIRST) {
    const heir = list[0];
    try {
      for (const b of PER_CHAR) {
        const v = localStorage.getItem(`${b}:${heir.id}`);
        localStorage.removeItem(`${b}:${heir.id}`);
        if (v != null) localStorage.setItem(b, v);
      }
    } catch { /* private mode */ }
    list[0] = { ...heir, id: FIRST };
    return save({ list, cur: c.cur === heir.id || c.cur === id ? FIRST : c.cur });
  }
  return save({ list, cur: c.cur === id ? list[0].id : c.cur });
}
