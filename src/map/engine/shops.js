// Player shops (user 2026-11-29, "Heart's shop"): a renter who runs a shop in their house is always drawn there,
// behind the counter facing the customers, with the shop's name above them, whatever "Players in houses" says.
// Clicking them opens the shop's window (ShopWindow.jsx).
//
//   id      the shop's key (reviews are stored under it)
//   name    shown above the owner and as the window's title
//   owner   the character; left out of "Players in houses" so they aren't drawn twice
//   house   the house as map-house.xml / the house renters table name it: the shop only shows on a map version with
//           that house, and with p one of its tiles
//   p, dir  where the owner stands and faces (0 north, 1 east, 2 south, 3 west)
//   outfit  [looktype, head, body, legs, feet]; the house renters table's outfit replaces it once that is loaded
//           (Players in houses on) and the owner still rents the house
export const SHOPS = [
  {
    id: 'hearts-shop',
    name: "Heart's shop",
    owner: 'Heart Healer',
    house: 'Harbour Place 2 (Shop)',
    p: [32340, 32210, 7], // east of the counter (x 32339), the door is on the west side
    dir: 3,
    outfit: [130, 0, 82, 120, 114], // from the house renters table, 2026-11-29
  },
];

// The shops on this map version: the ones whose house is in houses.json with the owner's spot in it.
export function shopsOn(houses) {
  if (!houses) return [];
  return SHOPS.filter((sh) => houses.some(([h, spots]) => h === sh.house && spots.some(([x, y, z]) => x === sh.p[0] && y === sh.p[1] && z === sh.p[2])))
    .map((sh) => ({ ...sh }));
}

// Is this house renter a shop owner in their own shop? (then "Players in houses" leaves them to the shop)
export const isShopOwner = (house, renter) => SHOPS.some((sh) => sh.house === house && sh.owner === renter);
