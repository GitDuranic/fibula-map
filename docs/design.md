# Tibia Map — design doc

A Google Maps-style map of Tibia 7.6. It works out the best way to sell loot and the best route from A to B with every travel method, and it gives accurate run times for a given level and speed setup. The panels look like the old client, as in the house planner. The map itself loads fast and pans and zooms like Google Maps.

Status: design agreed on 2026-11-12, nothing built yet. Keep this doc current: every decision, even small ones made while building, goes in here straight away.

## Decisions

### Scope and hosting
- **Version: 7.1 only** (changed from 7.6 on 2026-11-12). No version selector. Our data (TVP) is 7.6, so where the 7.1 map, NPCs, prices and monsters come from is still open (see open questions).
- **Project: `C:\git\tibia-map`**, its own repo next to the house planner, with the same git identity (GitDuranic). Nothing is pushed until the user asks.
- **It goes on Ryndean's site too**, so it has the same limits as the house planner:
  - It is a React component and gets its settings as props. No Vite-only APIs such as `import.meta.env`.
  - Every new npm package must be reported to Ryndean, who adds it to his `package.json`.
  - All CSS classes get a prefix (`tm-` proposed, so they don't clash with `t-`/`thp-` from the planner).
  - It renders in the browser only (Docusaurus).
  - Tile data is served as static files, like `/house-planner-data`.
- **Everyone is treated as premium.** There are no premium limits.
- **Rookgaard works**: it is on the map, and routes on the island work.

### Map
- **Real sprites, drawn in the browser (2026-11-12).** Pre-rendering the whole map as 32 px sprite images was estimated at ~1 GB+ per floor, which is too big to host and too slow to load. Instead, the way the house planner works: the converter writes **compact map data** (item ids per tile, in chunks) plus a **sprite sheet** of the items used on the map. The browser draws the visible chunks with the planner's render engine and caches them. Only the **far zoom levels** are pre-rendered images, drawn with the same sprites (see "Overview images" below; originally minimap colours, changed 2026-11-12). This keeps the download small, is sharp at every zoom step, and makes it easy to cut roofs away per building at runtime.
- Pan, zoom, and floor up/down feel like Google Maps (drag, scroll wheel, pinch).
- **Roofs and zoom.** The map is always drawn "from above": the floor plus the floors above it, with the client's 1-tile shift per floor. The far-zoom overview images exist only from above (surface) and per underground floor.
  - **First version (2026-11-12):** zoom 64 and closer switched the whole map to "this floor only". The user didn't like the whole map losing its roofs at once.
  - **Now: zoom through the layers under the mouse (2026-11-12, the user's idea, "let's try it").**
    - Over the street, zooming only zooms; every building keeps its roof.
    - Over a building, from zoom 32 inward, each zoom step in also takes off the topmost layer still showing under the cursor (roof, then upper floors, down to the floor you're on). That's the connected area of that layer only (4-neighbours, at most 3000 tiles, so mountain ranges are left alone).
    - Each layer remembers the zoom it came off at. Zooming back out past that zoom puts it back, wherever the mouse is, so zooming out undoes zooming in.
    - Zooming out to the overview (below 32) or changing floor closes everything.
    - At max zoom, a step over a building still takes a layer off.
    - The zoom buttons and `+`/`-` act on the centre of the screen. Pinch only zooms, for now.
    - Known effect: buildings whose roofs touch come off together (e.g. the Thais temple and the house next to it).
    - **Refined after user test at Darashia (32989,32414,7), "doesn't take away the roof fully":**
      - **Which area** (World.peelArea): first the whole building, i.e. everything at or above the layer connected to the cursor, bridging 1-tile gaps, if that's at most 400 tiles. Otherwise (a city block of touching houses) just that layer's own connected area.
      - **Which tile:** if nothing is above the tile under the cursor (open courtyard, gap between walls), the nearest tile within 3 that has a layer showing is used.
      - **Still imperfect:** Darashia's open-topped buildings are loose wall pieces with gaps of 3+ tiles (each floor is also drawn one tile further up-left), so connected-area rules miss parts of them. Asked the user how it should work. Options: a circle around the mouse, bridging bigger gaps, or the whole building at once.
    - **User chose "whole building at once" (2026-11-12).** The first zoom step over a building takes everything above the current floor off that building. Later steps just zoom, and zooming back out past that zoom puts it back. This replaces one layer per step.
      - **The building** (World.buildingArea): everything above, connected, bridging 1-tile gaps, if at most 400 tiles. Otherwise each layer's own connected area from that tile, together.
      - **A 1-tile margin** of covered tiles is added, so roof overhangs don't stay behind as thin strips. A 2-tile margin also cut into neighbouring roofs, e.g. the Thais temple. With 1 tile a neighbour can still lose a thin edge.
      - The same Darashia limitation remains: wall pieces 3+ tiles away stay.
    - **Back to one layer per step, but over the whole building (2026-11-12).** The user: Darashia's flat roofs (and other buildings) should first lose the roof, then the floor under it; "otherwise you can never see the room below the roof". Each zoom step now takes the topmost layer showing and everything above it off the whole building area (World.buildingArea). A flat roof goes first, the upper room shows, and the next step goes down to the ground floor.
      - **Which layer:** the topmost layer showing on that building within 3 tiles of the cursor, not just at one tile. At a building's lower-right edge only the upper floor's walls show (each floor is drawn a tile further up-left), which made the first step skip the roof. Tested at Darashia 33197,32422,7: roof (floor 5), then the floor-6 rooms, then the ground floor.
  - **Replaced (2026-11-12): wheel = zoom only, Ctrl + wheel = layers.** The user: the per-building area guessing "is still a problem, e.g. Darashia depot is awful". Better to scroll through layers with Ctrl + wheel and zoom with the wheel.
    - **Ctrl + wheel forward** takes the top layer off the **whole view**: everything above that floor is left out, starting with the highest floor. **Backward** puts the last one back.
    - Only floors with map data on screen count, so every step changes something (World.layersIn).
    - **Panel:** shows "All layers" or "Layers from floor N".
    - **Reset:** changing floor or opening a link resets to all layers.
    - The building search (buildingArea, peel-on-zoom) is removed.
    - Known: a laptop trackpad pinch sends Ctrl + wheel in browsers, so pinching on a trackpad changes layers instead of zooming. Touch-screen pinch still zooms.
    - **Also underground (2026-11-12, user: "go underground with that ctrl -/+").** Ctrl + wheel is now a depth control:
      - **Going in:** layers come off until only this floor is left, then each step goes a floor down (8..15).
      - **Going out:** up the underground floors to the ground floor (still without roofs), then the layers come back.
      - Floors with nothing on screen are skipped.
      - **Ctrl + `+`/`-`** on the keyboard does the same while the map has focus, instead of the browser's page zoom.
      - **Panel:** "All layers", "Layers from floor N", or "This floor only" (also underground).
      - Tested in Thais: from floor 2 down to 6, then this floor only, then floors 8 to 12, and back up to 7.
    - **Phones: no depth control (decided 2026-11-12).** The user expects little phone use; on phones the floor buttons are enough.
    - Layers don't apply to the far-zoom overview images (below 16).
  - **Replaced (2026-11-19): Ctrl + wheel = one whole floor per step.** The user lost track of the floor, wasn't sure which way was down, and on the way to −1 kept getting stuck on roof layers that barely showed ("nothing happens… I assume I'm scrolling the wrong way").
    - **Ctrl + wheel forward** (or Ctrl + `+`) goes a floor down, **backward** (Ctrl + `-`) a floor up, on the surface and underground alike. Floors with nothing on screen are still skipped.
    - **Roofs follow the zoom,** as with the floor buttons: zoomed in (from `MAIN_FROM`, 32) this floor only, zoomed out with the floors above. Layers can no longer be taken off one at a time while staying on a floor; to look at an upper floor, go up to it.
    - Options considered: skip layers that cover little of the screen, or only show each step more clearly. Chosen: whole floors, so every step changes something big.
    - **The view stays still on a floor change** (fix, user 2026-11-19: Ctrl + wheel up moved the view a tile up-left). A surface floor is drawn one tile up-left per floor above the shown floor, so changing floor moves the view centre by the same amount (`changeFloor`). Applies to Ctrl + wheel, the floor buttons, PageUp/PageDown and the switch to the main level at zoom 32. Underground floors aren't shifted.
    - Still open: an indicator on the map showing the floor (the user dislikes text over the map, so to be agreed first).
  - Still planned: around the route and a selected NPC, roofs are cut away even when zoomed out.
- **Viewer: our own canvas code, no map library (2026-11-12).** Leaflet was considered. It can look like Tibia, but the per-building roof swap and pixel-exact zoom steps (sharp at DPR 2.5) fight its design, and it would be an extra npm package for Ryndean. The pan/zoom/markers code is small enough to write ourselves.
- **Code sharing:** the planner's `tools/lib` (dat, spr, otbm, png) and render engine are **copied** into tibia-map, not linked, so the planner's sync to Ryndean's site isn't affected.
- A position readout shows x, y, z under the cursor. You can type a position to jump there.
- **Shareable links**: the URL holds the position, zoom, floor and the route.

### Things on the map
- **NPC pins**: click one to see what the NPC buys and sells, at what price, and the passages they offer.
- **Places & landmarks**: towns, temples, depots, shops, hunting spots, quests. Sources: TVP data and TibiaWiki.
- **Monster spawns**: from `map-spawn.xml`, as a layer you can switch on and off.
- **Map pins**: drop a pin and the map shows the route to it.
- **Current position**: the player enters it, or it comes from Ryndean's overlay later (see open questions).

### Routing
- **Start and destination are set by clicking or searching**, like Google Maps: a "From" field and a "To" field (a town, depot, NPC, temple, coordinates or a click on the map), plus optional stops along the way.
- Travel methods:
  - walking tile by tile
  - floor changes: stairs, ladders, holes, rope spots, shovel spots
  - boats and carpets, with prices from the NPC `Teleport(x,y,z)` lines and `Price=` in `data/npc/behavior/*.npc`
  - map teleporters and magic fields
- ~~Passages locked behind a quest are shown as checkboxes~~ → replaced by **locked doors with keys** (2026-11-13, user):
  - Locked doors block routes by default.
  - Each one shows the key it needs (icon, name, key number) and can be unlocked by clicking it. It then looks open, with the key still shown.
  - A tick opens all locked doors at once.
  - 7.1 has no quest or level doors.
- **Shortest path only.** Routes don't avoid monsters or danger; time is the only cost.

### Run times (formulas from the TVP source)
- `baseSpeed = 70 + (level − 1)` (vocation basespeed 70, `player.h` updateBaseSpeed)
- `speed = 2 · (baseSpeed + varSpeed) + 80` (`creature.h` getSpeed)
- Haste: `varSpeed += floor(baseSpeed · 30 / 100)`, lasts 60 s, 60 mana
- Strong Haste: `varSpeed += floor(baseSpeed · 70 / 100)`, lasts 42.5 s
- Boots of haste: speed attribute 20. **To verify**: does it add to `varSpeed` (that would mean +40 shown)? The time ring and other speed items are handled the same way.
- Step time: `ceil50(1000 · groundSpeed / speed)` ms, where groundSpeed is the item's `speed` in items.otb (grass, road, swamp…). A diagonal step costs ×3 (`creature.cpp`). **To verify**: is it the ground of the tile you step onto or the one you leave?
- Floor changes (stairs, rope, ladder) cost extra time. Measure or derive this.
- The UI takes: level, BoH yes/no, other speed items, and the haste spell (none / haste / strong haste). Long walks count recasts. Showing mana use is an option.

### Selling loot
- **The map is optional here.** The loot seller works on its own: fill the bag and you get a short list of NPCs to visit (town + NPC + what to sell to them) and the receipt. The route and map are an extra view you can open ("show on map"), not the centre of this mode.
- **Adding items: a search field.** Clicking an item in the results drops it into a client-style backpack.
- **Search by monster category**, e.g. "dragon" (dragon + dragon lord) or "dwarves". It shows all loot of those monsters, taken from the TVP monster files.
- **Quick entry**: type `3 plate armor` ⏎, then `12 dwarven shield` ⏎, the way you'd say it to an NPC.
- Amounts can be changed right in the bag.
- **Live update**: while you fill the bag, the NPC list updates (and so does the map, if it's open) with which towns and NPCs to visit to sell everything.
- **Goal: gold vs time.** It offers a few options: max gold, fastest, and balanced. Each option shows the gold, the travel costs and the walk time.
- **Receipt**: a client/console-style list of what to sell to which NPC, the price per item and the total.
- Prices come from the `.npc` behaviour scripts (the buy and sell lines).

### Look and feel
- The panels look like the client: stone texture, bevels, client backpack, console-style receipt and messages. This matches the house planner and could share its components.
- The map itself is modern and smooth: pan, zoom, pins, the route drawn as a line.
- Sharpness matters (the user's display has DPR 2.5). Sprites are drawn at whole screen pixels per game pixel where possible.

## Data sources
- **Game files stay off GitHub (user, 2026-11-26):** "ryndean can make the files for 7.1 and 7.2 they shouldn't be on GH". Everything only the converter uses (`assets/client`, `assets/map71`, `assets/tvp-data`) leaves the repo and its history; `assets/` is in .gitignore. Both map versions are built the same way, as 7.2 already was: the converter needs `--assets --data --map --spawn` (no in-repo defaults any more), `--houses` is optional for any version, and `--refresh-map` is for a map without refresh flags (map.json `refreshBorrowed` then makes the Settings note say they're borrowed, in place of the hard-coded "7.1 borrows" text). Local copies on this machine: client files in `C:\git\tibia assets\` (Tibia.dat/.spr/.pic), TVP data in `C:\git\tibia assets\TVP-main\TVP-main\data`, 7.1 in `C:\git\tibia assets\tibia7.1\` (the border-fix `Tibia71.otbm` + spawn + house list; keep the name `Tibia71`: tile fixes are kept per map file name), 7.2 in `C:\git\tibia assets\tibia7.2\`.
- `C:\git\tibia assets\tibia71-tvp-converted\Tibia71.otbm`: **the 7.1 map** (in TVP item ids), plus `Tibia71-house.xml`, `Tibia71-spawn.xml` (spawns) and `Tibia71-npc-port-report.txt`
  - 2026-11-15: `assets/map71/Tibia71.otbm` replaced by Ryndean's **border fix batch 1** (`Tibia71-borderfix-1.zip`): 37,525 ground tiles with a built-in border (84 kinds: grass, sand, …) became a plain ground + a normal border item; tile count and everything else unchanged. He made it with `replace_solid_borders.py` + `solid_border_map.csv` (in `tibia assets`, reference only - his server layout, we don't run it); 409 kinds (~155k tiles) are still unmapped, so later batches are expected: swap the map in and reconvert.
- `C:\git\tibia assets\TVP-main\TVP-main\data\world\map.otbm`: the 7.6 map (not used any more)
- `…\data\spawns.dat`: NPC positions (7.6; the 7.1 positions come with Ryndean's data / the port report)
- `…\data\npc\*.xml` + `…\data\npc\behavior\*.npc` (376 scripts): trade lists, prices, passages (`Teleport(x,y,z)`). These are 7.6 stand-ins until Ryndean's 7.1 NPC files arrive.
- `…\data\monster\monsters\*.xml`: loot per monster (7.6 stand-in until the 7.1 files arrive)
- `…\data\items\items.otb` / `items.xml`: ground speed, names, speed items
- `C:\git\tibia assets\Tibia.dat/.spr/.pic`: sprites. These are 7.6-format files whose item data was changed to match 7.1 for the 7.1 items (from Ryndean), so the sprites and graphics are fine for 7.1.
- TibiaWiki (cached like the house planner's): places, quests, which quest unlocks which passage

## Open questions
- **Pattern-Z ground looks:** on odd floors (e.g. 7) the grass/edge grounds show their second pattern-Z set (rougher, textured stone); on even floors the first (smooth stone). Is this second set the correct 7.1 look, or should the map always use one set? Ask the user / Ryndean, who made the 7.1 dat. The house planner uses the same `z % pz` rule and the same dat, so it can also show black squares on these items (272 etc.) — the same fallback is needed there.
- **7.1 data (answered 2026-11-12):** Ryndean has 7.1 NPC and monster data and will hand it over; we don't have it yet. Until then we build against the TVP files in the same formats as stand-ins (`npc/behavior/*.npc`, `monster/monsters/*.xml`, `spawns.dat`), and the converters must take a data folder as input so the 7.1 set can be dropped in. **7.1 map received (2026-11-12):** `C:git	ibia assets	ibia71-tvp-converted` holds `Tibia71.otbm` (a real 7.1 map converted to TVP item ids, saved with Remere's), `Tibia71-house.xml`, `Tibia71-spawn.xml` and an NPC port report. NPC positions were moved over from a TVP 7.4 fork: 259 kept, 6 nudged (worth checking), 70 dropped (no such area in 7.1, e.g. Ankrahmun/Port Hope, or no standable tile), Dalbrect excluded on request. The converter uses this map by default (`--map`); items.otb still comes from TVP. Result: 5.5M tiles, 1650 items, all with sprites, 26 MB of chunks.
- **Ryndean's overlay**: what is it, and how could it know the player's live position? Plan for now: the map can export a route as a list of `x,y,z` positions, so an overlay can draw it in the real game later. To ask Ryndean.
- ~~Which passages are locked behind a quest?~~ Answered 2026-11-13: 7.1 has no quest or level doors; the user chose locked doors with keys instead (slice 4c–4e).
- Where does the "balanced" sell option sit between gold and time (e.g. gold per minute)?
- Mana and recasts of haste on long routes: show them or not?
- Can the house planner and the map share client components (as a shared package or a copy)? Remember the Ryndean sync.

## Delivery slices
Agree each slice before building it, then build one at a time.

1. **Map viewer.** A converter turns `map.otbm` into sprite chunks plus overview images for far zoom. A viewer with Google Maps-style pan, zoom and floors, a position readout and shareable links.
2. Places and NPC pins + search (town, NPC, coordinates).
3. Walking router (one floor, then floor changes) + run time with level and speed settings.
4. Boats, carpets, teleports + ~~quest checkboxes~~ locked doors with keys (built).
5. **Routes across floors** (added 2026-11-13): the route shows the step onto holes and stairs; route lines on other floors; seeing through the ground along an underground route; a preview of the floor above or below when hovering a hole or stairs.
6. **Monsters** (added 2026-11-13): spawns on the map, monster window (HP, XP, loot with drop chances), from loot to the sellers, a Back button, monster search.
7. ~~Loot seller, usable without the map:~~ **Dropped (user, 2026-11-24: "slice 7 i no longer want").** Was: search, backpack, quick entry, monster categories, NPC list + receipt. Because the map is optional here, this slice could also come before slices 5–6.
8. Sell route optimisation (max gold, fastest, balanced), shown in the NPC list and, when it's open, on the map.
9. Map pins, current position, route export for the overlay. (The spawn layer moved to slice 6.)
10. **Chests and quests** (asked for 2026-11-13, see its plan; order not agreed yet): what's in chests, and quests marked with their name.

12. **Quest list and editor** (asked for 2026-11-15, built): the user's Project Fibula quest list, checked one by one on the map, with spots and rewards edited there.
11. **Climbing and dropping** (asked for 2026-11-15, built): routes can go a floor up or down with exani hur up/down or 3 parcels, as an option per character.
13. **Quest guides** (brainstormed 2026-11-19, for the 7.2 release): quests with segments and steps in Supabase, a route through the current segment, NPC dialogs from the scripts with copy buttons, a bring list, editing on the map for the user and Ryndean only. Replaces slices 10 and 12 except locked doors and keys. Plan and slices 13a–13k: `docs/brainstorm-quest-guides.md`.
14. **Tile fixes by editors** (asked for 2026-11-22: 32625,31917,3 on the 7.1 map is a locked door without a key, but it just opens): editors right-click a tile and make it passable. 14a: a locked door becomes "Not locked". 14b (built 2026-11-24, database step 27): any blocked tile (wall, water, object) becomes walkable.
15. **7.1 / 7.2 switch** (asked for 2026-11-23, agreed): a switch between the 7.1 and 7.2 map, for everyone (on Ryndean's site too, not only the dev page). Everything follows the version: the map, NPCs, monsters and spawns, loot selling, routes; quests that weren't in 7.1 are hidden on 7.1. **7.2 opens by default for now.** Plan: see "Slice 15 plan" below.
16. **Refresh tiles** (asked for 2026-11-24, built): a Settings option that tints the map's refresh tiles. See "Slice 16" under the UI round below.
17. **Players in houses** (asked for 2026-11-24): a Settings option that shows each house's renter in the house, from a friend's Project Fibula stats API (https://api.projectfibula.org/docs). 17a names, 17b characters (both built), 17c data from Supabase filled daily by Ryndean's server (built on branch `house-renters-db`). See "Slice 17" under the UI round below.
21. **Heart's shop** (asked for 2026-11-29): a player's shop on the map, always shown, with reviews and stars. See "Slice 21" under "Decisions made while building".
23. **Labels and markers** (asked for by a player through Ryndean, 2026-12-03, built): a Settings switch for what the map draws over the game world, with town names, NPC names, creatures popping out, shops, spawn amounts and spawn timers under it, for recordings of the map. See "Labels and markers" under slice 2c.
24. **Best place to sell per town** (asked for 2026-12-05): a Town window with the loot that sells for the most in that town. 24a the window, 24b editors hide items that aren't loot (both built; 24b needs database step 36). See "Slice 24" under "Decisions made while building".
25. **Share a route** (asked for by players, 2026-12-05): a Share button in the Route panel that copies a link to the route. See "Slice 25" under "Decisions made while building".
26. **Cinematic mode** (asked for by Ryndean, 2026-12-04, experimental, built): camera moves over the map for film makers to record with OBS: pans, frog leaps onto a place where the film cuts to game footage, through floors into caves. See "Slice 26" under "Decisions made while building".
27. **Help** (asked for 2026-12-05, built): a small ? button that runs you through what the map can do. See "Slice 27" under "Decisions made while building".

## Slice 15 plan: 7.1 / 7.2 switch (agreed with the user 2026-11-23)
- **Source:** `C:\git\tibia assets\tibia7.2` (`map72.otbm`, `map-spawn.xml`), already converted to `public/map-data-72` on 2026-11-22 (see slice 1, "Trying other map versions").
- **15a The switch:** a small **7.1 | 7.2** switch in the right panel next to the floor info. Switching loads the other data folder and keeps your position; NPCs, monsters/spawns, loot selling and routes follow because they all come from that folder (editors' tile fixes are already kept per map). Remembered in the browser and in the link (`?map=72`). The open quest and the Route panel stay, searched again on the new map. **Default 7.2** (user). Shown to everyone, also on Ryndean's site.
  - **Built (2026-11-23, checked in the browser):** `TibiaMap` takes `maps` (default `MAPS`: 7.1 `/map-data`, 7.2 `/map-data-72`) and `defaultMap` (`'72'`); a given `dataUrl` still means one map without the switch. The version opens from `?map=` in the link, else the browser's last choice (`tm-map`), else the default. The switch is two small buttons under the floor info, the chosen one pressed in. Switching keeps the view (hash) and sets `?map=`; the NPC/monster/item/door windows and the conversation close; the router worker is stopped and a new one made for the other map; quest legs are kept per map (`legBase` includes the data folder); the Route panel searches again; the open quest is matched by name on the new map's quest list (closed if it isn't there). The dev page (`main.jsx`) no longer reads `?map=` itself, so the switch works the same on Ryndean's site; README updated (serve both folders). Checked: 7.2 opens by default, switching loads the other folder and `?map=71`, Steel Helmet's route on both, and a reload remembers the choice.
- **15b Hide quests not in 7.1:** by the quest's "came in" version. On 7.1, quests that came in after 7.1 are hidden (list, chest markers, guides, "I'm on this quest"); on 7.2 all show. One set of guides for both versions.
  - **No quest is newer than 7.1 yet (checked 2026-11-23):** in the database the newest "came in" is 7.1 (Black Knight, Dragon Tower, Ring, Time Ring), and 38 quests have none. The user: "there will be quests that come and they will have the came in to be later than 7.1", so the filter is by version as agreed; nothing is hidden today.
  - **Built (2026-11-23, checked in the browser):** the World gets the map's version (the switch label as a number: 7.1, 7.2; a single `dataUrl`: no filter). It keeps every quest in `allQuests`, and `quests` (list, "You're on", search, guide markers, "I'm on this quest") only has those that came in at or before the map's version. "Came in" is the first number of the database's `wiki_version` (else the converter's `v`), cut to one decimal: "6.61-6.97" → 6.6, "7.24" → 7.2. **Fix (user, 2026-11-23: "still cant find" Mad Mage Room):** at first the whole number counted, so 7.24 > 7.2 hid every 7.24 quest on the 7.2 map too (7 quests); sub-versions now belong to their version. Checked: 7.2 shows all 86 quests, 7.1 shows 76. **Quests without a version always show.** A newer version hides a quest on the older map too (a 7.4 quest would be hidden on 7.2). When an editor saves a quest, the list is filtered again; the open window stays. "I'm on this quest" is kept: on 7.1 a 7.2 quest's markers and route just don't show, and they're back on 7.2. Checked by setting Steel Helmet to "7.2" in the page only: on 7.1 the list went from 80 to 79 quests, "You're on" and the search result went, and on 7.2 it shows.
- **15d Quests that differ a little per version (agreed with the user 2026-11-23):** "I dont want to have to remake each quest for each version if almost all of it stays the same". One quest, one guide; only what differs is tagged.
  - Map data (NPCs and their positions, shop prices, monsters, passages, walking) already follows the version: each map has its own data folder. Prices are the same on both today only because both use the TVP 7.6 NPC scripts; Ryndean's 7.2 scripts go into the 7.2 build.
  - **Quest:** "came in" (exists) and a new **"gone in"** (hidden from that version on), so a quest can be 7.1-only, 7.2-only or both. Both editable in the quest form.
  - **Parts and steps:** a **Map** setting: both (default), 7.1 only, 7.2 only. Players see only those for the map they're on; the route and the step numbers follow.
  - **"Different in 7.2"** on a step (editors): copies it; the original becomes 7.1 only, the copy 7.2 only, so only the copy needs editing.
  - Editors see the other version's steps greyed out with a "7.1" / "7.2" tag.
  - `tools/quest-legs-check.js` lists legs that break on 7.2: candidates for a 7.2 variant.
  - **Built (2026-11-23):** database step 25 (`0025_map_quest_versions.sql`): `map_quests.gone_in`, `map_quest_segments.map_only`, `map_quest_steps.map_only` (a version like '7.2', or empty). The quest form has **Came in** (the existing `wiki_version`, now editable) and **Gone in** (only after step 25). `World.inVersion` also hides a quest from its "gone in" version on; `World.onMap(row)` tells whether a part or step is on this map. `questguide.js forMap(world, guide)` gives the guide as it is on this map (kept per guide, so effects don't re-run): the markers, the route, `questLegs`, the step numbers, progress (a step you're on that's the other version's continues at the next step of this map), the bring list and "I'm on this quest"'s fly-to all use it. Editors get `allSegments` / `allSteps` too: the other version's parts and steps show greyed out with a blue tag, unnumbered, still editable. The step form has **Map** (every map / only 7.1 / only 7.2) and **Different on 7.2** (on a step that's on every map: it becomes "only 7.1" and a copy "only 7.2" goes right below it, its form open). A part has a Map choice in its header. `quest-legs-check.js` routes each map's own parts and steps. Checked in the browser: without step 25 nothing changes (Steel Helmet as before, no errors); the version view on a test guide is right for 7.1 and 7.2. The editor controls need step 25 and an editor login to try.
- **15c Check 7.2:** rebuild the 7.2 data with the current converter, then list the quest guide legs that have no route on 7.2 (places where the map differs, e.g. Venore's streets on floor 7).
  - **Done (2026-11-23):** 7.2 rebuilt (282 NPCs, 4884 spawn points; 7 boat trips to Ankrahmun/Port Hope left out, not on this map). New tool `tools/quest-legs-check.js` reads every guide from the database, builds the legs as the map does (per segment, pick-hole landings) and routes each on both maps (all doors open, level 100, no climbing; Talk steps without a spot use that map's NPC). Result: 80 quests, 483 legs.
    - **9 legs differ:** no route on 7.2 but fine on 7.1: Black Knight steps 3 and 4, Life Ring step 6, The Outlaw Camp steps 10, 11 and 29, The Paradox Tower steps 26 and 39. The other way round: Ornamented Shield step 5 works only on 7.2.
    - **25 legs have no route on either map** (guide data, not 7.2): mostly The Paradox Tower (14), the Ab'dendriel hideout start shared by Barbarian Axe / Berserker Treasure / Dark Armor / Poison Daggers / Shaman Treasure (33173,31900,7 → floor 8), Mad Mage Room, Outlaw Camp, Bear Room, Behemoth, Plate Armor, Thais Lighthouse.
    - No Talk step lost its NPC on 7.2.
  - **Spike Sword Quest put back (user, 2026-11-23):** "I deleted spike sword quest but it actually is in 7.2". Database step 21 (`supabase/migrations/0021_map_quest_restore_spike_sword.sql`) restores it from `map_quest_history`: the last deleted quest row with its parts and steps, same ids. Its "came in" version is left as it was.
  - **7.2 quests from TibiaWiki (user, 2026-11-23):** "are there any quests on the wiki that say they got released in 7.2 or 7.2 sub versions?". Every wiki page with the quest infobox (768, 352 with an "implemented" version) compared with the database: 10 came in 7.2 / 7.24. Already in the list without a version: Behemoth (7.2, "confirmation needed" on the wiki), Giant Smithhammer, Mad Mage Room, Skull of Ratha, Voodoo Doll (7.24). Missing: Parchment Room, The Queen of the Banshees (7.2), The Annihilator, The Postman Missions, The White Raven Monastery (7.24). The 7.2 map fits: banshees (none on 7.1), Dalbrect the ferryman. Database step 22 (`0022_map_quest_72_quests.sql`) sets the versions and adds the five (wiki level, area, reward). Their guides come next as wiki drafts, checked against the **7.2** map (the draft tool reads 7.1 data so far). Also missing from the list, before 7.2: Short Sword (5.2), Explorer Brooch (6.1), Demon Helmet, Fire Axe (6.4); not added (user to decide).
  - **Draft guides for the new 7.2 quests (user, 2026-11-23):** "Parchment Room Quest is empty can you fill it based on the wiki? same with Annihilator postman missions and white raven monestary". `tools/drafts-to-sql.js` got `--data=<dir>` to check drafts against another map version; the four drafts (`tools/data/quest-drafts/`) are checked against **7.2** and written as database step 24 (`0024_map_quest_wiki_drafts_72.sql`): 80 steps, none needing placing. Spots found on the 7.2 map:
    - Parchment Room: the teleporter 33234,31642,13 leads to a black marble room on floor 14 (33225–33236, 31639–31648, one demon), only on the 7.2 map. Its coffin and parchment aren't map items, so the Reward step sits in the middle of the room. The wiki only says the prize is a key.
      - **Wrong room, fixed (user 2026-12-07: "can you see if the parchment quest location is correct"):** that marble room belongs to the Annihilator / Demon Helmet area. The real Parchment Room on the 7.2 map (matches the user's custom place "Parchment room"): pick hole 33094,31626,13 → 14, lone gravestone 33071,31619,14, teleporter (magic forcefield) 33070,31620,14 → 33070,31620,15, a gravel cave with the wooden coffin and parchment at 33063,31624–31625,15, stairs out at 33054,31621,15. The route finder reaches the teleporter from the Hero Cave entrance. Database step 37 (`C:\git\tibia-map\supabase\migrations\0037_map_quest_parchment_room_fix.sql`) moves steps 778 (go → teleporter), 779 (kill → 33063,31626,15) and 780 (reward → coffin 33063,31624,15, object 2474), only while they still have the old draft spots; the draft JSON is updated too.
    - Annihilator: gate of expertise 33214,31671,13, four stone tiles and lever 33222–33226,31671, demon room (not walkable in the map data: the Kill step sits by its door, 33224,31659), chests 33227/29/31/33,31656 (demon armor, magic sword, stonecutter axe, present), forcefield 33236,31659.
    - White Raven Monastery: brooch coffin 32248,31866,8, scorpion cave switch 32212,31888,12, magic walls 32259,31890,10, dead monk 32262,31861,11. The giant spider's switch wasn't found: a note without a spot.
    - Postman Missions: all 18 NPCs are on the 7.2 map with their quest words (no Santa Claus, but Santa's Mailbox 31948,31711,6); Kevin's chests 32567/32569,32024,6, Folda mailbox 32013,31562,4, Waldo 32514,32248,8.
  - **Found while checking (not 7.2):** a leg to an NPC behind a counter (Lokur → Kroox, Benjamin → Kevin) has no route on either map: the router snaps to the nearest walkable tile within 3, which can be inside the counter. Postman's legs between NPCs show "no route" because of this. To look into separately.
  - **Hand-made passages (user, 2026-11-23: "the white raven monestary quest takes the boat from dalbrect to captain jack and it doesn't automap"):** the TVP 7.6 stand-in scripts have no Dalbrect passage at all, and Captain Jack's way back sits behind a quest condition the converter's passage reader doesn't take. New `tools/data/scripted-passages.json` (`{ npc, name, price, level, to, note }`), added by the converter when that NPC and the destination are on the map: Dalbrect → Isle of the Kings (10 gold, lands next to Captain Jack at 32187,31960,7), Captain Jack → Dalbrect's dock (20 gold). 7.2 rebuilt (52 passages); checked: Dalbrect → Costello and Costello → the Ghostlands cave both route by boat. To drop when Ryndean's 7.2 scripts have the passages.
  - **Mad Mage Room Quest put back for 7.2 (user, 2026-11-23):** "I have deleted mad mage quest i think". Database step 23 (`0023_map_quest_restore_mad_mage_room.sql`) restores it from the history when it's gone (as step 21) and sets "came in" 7.24 either way.
  - The dev server was restarted after the rebuild (Vite only serves public files that existed when it started).
  - **Postman dialogs fixed (user, 2026-11-24):** "The dialog for the first conversation for the postman quest is not right" (Mission 1 checked in the game: hi, mission, then seven times yes, bye) and "check the differences between all the chats". Cause: Kevin's script has a different "mission" answer for every stage (quest values 227–250), and the drafter took the first line that fits the words, so every Kevin step showed the first visit. Database step 26 (`0026_map_quest_postman_dialogs.sql`) rebuilds all 34 talk dialogs from the scripts, each line chosen by its reply in the wiki's "Dialogs transcription" (all found in the 7.2 scripts). Other differences found: the Assistant Postofficer title comes with Mission 3 ("mission", yes, yes, no advancement), so step 815 is now that whole conversation and step 816 is deleted; Talphion needs "dress pattern" five times (was three); Hugo's second visit, Markwin's second "hi" and Nielson's "vega" were missing; Mission 7 starts with "mission" again after the grand postman advancement, then yes; Lokur's and Kroox's lines follow the script (say "lokurs measurements" to Kroox). Noodles: which smell he hates is random per character (quest value 251 = 1/2/3), so the dialog shows banana, fur, cheese with the other outcomes as "goes wrong" lines and the card says to stop when he spits. Lines keep the script's words (e.g. "dress pattern", "uniform"), which the wiki's longer sentences also contain.
  - **UI round (user, 2026-11-24), done one at a time so the user can test each:** (1) Done marks, (2) a better icon than the map for routes, (3) a settings popup holding the version switch, (4) Back and Home under the map instead of in the search box, (5) quest panel folds out with › on the left and in with ‹ instead of the Quests button and ×, (6) NPC trade: "Sell to" prices first, then "Buy from", also in the item window's NPC list.
    - **(1) Done (built + checked in the browser):** "I don't like the 'you're on' quest thing": it is gone (the button, the "You're on" block, `tm-on-quest`, removed from the browser on load). The map now shows the guide of the open quest for everyone (it showed for editors already); opening a quest from the list or search still flies to its reward. A **Done** button in its place (pressed "Done ✓" when ticked) ticks the quest off: a green ✓ before its name in the list. Kept in the browser (`tm-quests-done`, keys `id:<database id>` or the name).
    - **(2) Go icon (built + checked):** Go step cards show leather boots (3552) instead of the map (2822); the user picked boots from boots of haste, leather boots, street sign, arrow.
    - **(3) Settings (built + checked):** a **Settings** button next to Route and Quests opens a client-style "Settings" window over the map (220 px; × , Escape or a click outside closes it). It holds the **map version** (7.1 / 7.2), moved from under the minimap. More settings can go here later (e.g. the route's character settings, the editor login).
    - **(4) Back / Home (built + checked):** "under the map" read as under the minimap: a row of two buttons at the bottom of the minimap panel; the search box keeps only its label and field.
    - **(5) Fold-out quest panel (built + checked):** the Quests button is gone. Folded in, a "Quests ›" button sits in the map's top-left corner (user: first a › tab on the left edge, then "maybe just a text that says Quests > ... on the top left corner"); the panel's × became ‹ (fold in). Folding in keeps the open quest, so its guide stays on the map; "◂ All quests" is what takes it off. Search results and step markers still open the panel. Open/folded is remembered (`tm-quests-open`).
      - **Over the map, not beside it (user 2026-11-25: opening/closing it pushed the map sideways, a visual jump):** on wider screens (over 600 px) the panel is absolutely placed over the map's left side, with the stone background and a soft shadow on its right edge; the map keeps its full width and doesn't move. On phones it stays under the map. Since it now covers part of the map, flying somewhere while it's open (`goTo`, so quests, search, steps) puts the target in the middle of the part you can see (`coverPx`: the canvas pixels it covers), and fitting a route or a monster's spawns uses only the visible width. Checked: the canvas is the same open and closed; Bear Room's reward lands centred right of the panel.
  - **Reward items could not be removed (user 2026-11-25, "as a editor i can't remove a reward from a quest"):** in the quest edit form the count field took the whole row (`.tm-quest-field .tm-input { width: 100% }` beat `.tm-quest-count`), pushing the remove × past the panel's edge, where it was hidden. The count field is 44 px again (`.tm-quest-item .tm-input.tm-quest-count`); checked in the browser: × inside the panel, removes the item (Cancel keeps it).
  - **Demon Helmet Quest added for 7.2 (user 2026-11-25):** "Is demon helmet quest still missing? it released in 7.2 and replaced demon leg quest" (wiki: https://tibia.fandom.com/wiki/Demon_Helmet_Quest/Spoiler). On Fibula it came in 7.2 (the wiki says 6.4 for real Tibia), so its "came in" version is 7.2; Demon Legs already has gone_in 7.2. Database step 32 (`0032_map_quest_demon_helmet.sql`) adds the quest (level 100, Edron, sort 900, reward items Demon Helmet, Demon Shield, Steel Boots) and its draft guide, 14 steps checked against the **7.2** map. `tools/drafts-to-sql.js` got `draft.newQuest`: a draft for a quest that isn't in the list yet; the SQL adds the quest first (when no quest has that name) and writes the steps under its new id. `tools/quest-look.js` and `tools/quest-route.js` got `--data=<dir>` too.
    - Spots on the 7.2 map: Hero Cave entrance 33164,31638,7; gate of expertise 33211,31638,13; key 6010 door 33211,31634,13 (the key is the Parchment Room prize); two switches (stone tiles) 33190/33191,31629,13; Gate of the Lost Souls 33211,31630,13; fire elementals north of it; portal 33278,31592,11 -> 33279,31592,12 (one demon); hole 33293,31592,12 (two floors down); demons on floor 14 eastward; portal 33324,31592,14 -> the quest room 33324,31592,15 (4 demons, 8 banshees), exit lever 33330,31591,15, three chests 33313,31591-31593,15.
    - Not connected for the route finder: past the Gate of the Lost Souls (it opens by the switches) and the chests: they stand in a column behind the shrine stones at x 33314, so no tile next to them can be reached from the room. To check in the game.
  - **The Queen of the Banshees guide (user 2026-11-25: "Make a guide for this ... quest"):** a draft from the wiki spoiler, checked against the **7.2** map, database step 33 (`0033_map_quest_banshees_draft.sql`): 9 parts (the way in, the six seals in the wiki's quick order, the kiss, the final room), 25 steps, none needing placing. The seal rooms were found from the six teleporters of the return room on floor 15 (32259-32274, 31847/31858), each leading back to one seal; what is in each room tells which: two monuments (Hidden), six levers (Logic), stone tiles (True Path), sacrificial stones (Sacrifice), five levers (Demonrage), the pearl stones (Plague). The queen's dialog is the real script (hi, seventh, six times yes, kiss, yes). The switch patterns of Logic, True Path and Demonrage are only in the wiki's pictures, so the steps point there. Not route-checked: through the magic walls, the pick holes and the warlocks (summoned by tiles, no spawn).
    - `tools/drafts-to-sql.js`: when an NPC has several entries for the same words (the queen's "seventh": one for below level 60 without follow-ups), the dialog takes the one whose follow-ups have the next words said.
  - **Medusa Shield Quest guide (user 2026-12-10):** "add this quest to the 7.2 map ... it was actually added in 7.3 the wiki is wrong. however, there is [no] wyrm spawn it leads to yet" (wiki: https://tibia.fandom.com/wiki/Medusa_Shield_Quest/Spoiler, which says "implemented 7.3"). It is the list's **Drefia Quest** (id 26, same rewards: Medusa Shield, Skull Staff, Blue Robe), which had no guide, so the draft is for Drefia Quest (no new quest). The star room is on both the 7.1 and the 7.2 map, so its "came in" version is left empty (7.3 would hide it on both maps). Database step 38 (`0038_map_quest_drefia_draft.sql`): 1 part, 8 steps, checked against the **7.2** map (also passes on 7.1). Spots: entrance 32996,32412,7; down at 33001,32417,8 and 33003,32415,9; hole 32997,32397,10 (already open on the map, the wiki's shovel isn't needed); gate of expertise 33032,32398,11; rope spot 33035,32399,11 up into the room; stone coffin 33049,32399,10 (TVP action id 1127). Left out: the Drefia Wyrm Lair beyond the room (no wyrms on either map) and the sacrificial-stone daily respawns (side note).
  - **Quest list alphabetical (user 2026-11-25: "put the quests to auto sort alphabetically instead of date of adding"):** `World.setQuests` sorts by name, a leading "The" left out (so The Annihilator sits under A), with or without the database. The database's `sort` column (the order they were added in) is no longer used for the list.
- **Exiva zones (user 2026-11-25):** "a right click option on a tile that says exiva here. and it will zoom out a bit and show circles on the map for far very far and each direction with the text in it". The rules come from the spell itself (TVP `data/scripts/spells/support/find_person.lua`; the wiki page could not be fetched): distance is the larger of the x and y differences, so the zones are **squares**, not circles: under 5 "next to you" ("above/below you" on another floor), up to 100 "is to the ...", up to 249 "is far to the ...", 250 and more "is very far to the ...". The direction is one of 8 slices whose edges lie at 22.5 degrees (tangent 0.4142 / 2.4142). Right-click → **Exiva here** flies there zoomed out (the largest zoom step where 230 tiles fit the visible map, never closer than you were), draws the three square edges and the 8 slice edges (light blue on a dark outline), darkens far a little and very far more, and puts the short words in each zone ("north", "far north", "very far north", client font). **Clear exiva** in the same menu takes it away. While the zones are on, a small "Exiva ×" bar sits in the map's top-right corner at every zoom; its × clears them too (user 2026-11-25: "It should have a cross in the top right corner of each zoom level to close the exiva"). Drawn on every floor, around the tile's middle. Not saved: gone on reload.
  - **Narrowing it down with several exivas (user 2026-11-25: "overlay multiple exivas and show the overlap ... it tells you which boat to go to"), agreed in three slices:** (1) pick each answer and show the overlap, (2) suggest the boat or carpet stop that narrows it down most (expected area left, minimised over the possible answers), (3) only tiles one can stand on, travel cost, "about N tiles". Assumes the person stays put.
    - **(1) Answers and overlap (built + checked in the browser):** `src/map/engine/exiva.js` has the spell's answer (`exivaAnswer`, a straight port of find_person.lua, tested on the slice edges) and the overlap (`exivaOverlap`: a grid of 2-tile cells over the map's bounds, one canvas pixel per cell, dark where some answer doesn't fit). Each "Exiva here" adds a cast; the newest waits for its answer with its zones drawn, and a click on the map picks the zone you clicked (instead of the usual click). The Exiva box (top right) lists the casts, each with its answer in two short dropdowns (also to fix one): distance first (Next to you / Near / Far / Very far), then the direction (8, hidden for Next to you; changing the distance keeps the direction). Was one dropdown of all 25 answers until 2026-11-26 (user: "super long"). A distance without a direction leaves the cast waiting, so a zone click still answers it and a × to drop it; the box's own × clears all. Cast spots are numbered rings. When no place fits every answer the box says so ("Did they move?"). A new "Exiva here" replaces a cast still waiting for its answer. **Menu says "Add exiva here" once there is an exiva (user 2026-11-27):** the user thought only one exiva (plus the boat stops) was possible; a friend's exiva is added the same way, by right-clicking where they cast. While the newest still waits for its answer (no direction picked yet) it says "Move exiva here" instead, as that is what it does (user 2026-11-27). (Also offered and not wanted for now: never replacing a waiting cast, a name per cast.)
    - **(2) Next stop (built + checked in the browser):** once every cast is answered, the Exiva box lists "Next exiva from:" the best three stops, each with the share of the lit area it should leave ("Carlin (boat) ~29% left"); clicking one flies there and starts the next cast. Stops (`exivaStops`): where the boats, carpets and the Kazordoon-Cormaya steamship put you (the passages' arrival spots, one per spot; not the Oracle or the Gatekeeper). Score (`exivaSuggest`): for each stop, the answers it would give over the lit area's spots (2-tile cells, thinned to about 60,000), and the expected area left = sum of (spots per answer)^2 / spots^2; best = smallest; stops that can't split it are left out. About 25 ms for 7,700 spots and 17 stops. Checked: Thais "far north-east" -> Carlin boat (~29%), there "far south-east" -> Kazordoon steamship (~35%). Still counts water and walls as places (slice 3).
    - **(3) Land, rides, tile count (built + checked in the browser):** the first cast loads the walk data (walk.bin, also used by routes) and works out once which 2-tile cells have a walkable tile on any floor (`exivaLand`, kept on the World). Cells nobody can stand in stay lit (the zones keep their shape) but don't count for the suggestions or the size. The box title says "about N tiles left" (two significant digits). Rides (`exivaRides`): from the last cast spot you may walk up to 120 tiles to a boat or carpet NPC, between rides only within 40 tiles (the same harbour); fewest rides, then least gold; a stop within 120 tiles is "walk". Each suggestion shows its share and travel ("~23% · walk", "~43% · 2 rides", gold in its tooltip); ranking adds 8% of the area per ride (`RIDE_COST`), a stop with no ride from here counts as 3. Known gaps: Senja, Folda, Vega and the Isle of the Kings boats start more than 40 tiles from where the Carlin boat lands, so they count as "no boat"; the Edron carpet (floor 3) isn't reached by walking from the Edron boat.
    - **NPC window buttons:** "Route here" did not fit next to "Conversation" (user): both sized by their text now and wrap to two rows when the panel is too narrow.
    - **(6) Trade wording (built + checked):** from the player's side, selling first: the NPC window shows **Sell to** (what the NPC buys) then **Buy from** (what it sells), was Sells / Buys; the item window shows **Sell to** (NPCs that buy it) then **Buy from** (NPCs that sell it), was Sold by / Bought by. → UI round complete.
  - **Slice 16, refresh tiles (user, 2026-11-24, built + checked in the browser):** "is there any info in our assets about which tiles are 'refreshable' ... the tiles that don't reset on a server save ... an option in settings to enable or disable showing [them] ... overlayed with a seethrough colour".
    - **The data:** OTBM tile attribute 3 (flags), bit 0x20 = CipSoft's "refresh". Ryndean's 7.2 map has it on 467,386 tiles; the converted 7.1 map has none (lost in its conversion). Where: towns (Thais temple 391 of 441 tiles, streets 514/651, depot 141/169, Venore depot 332/336), upper floors ~40%, caves ~5–10%; Kevin's post office and the Thais rotworm cave have none. So the flag most likely marks tiles that ARE restored at server save (towns cleaned), the opposite of the user's wording; told the user, who chose to tint the **flagged** tiles (items stay on the others).
    - **7.1 borrows 7.2's flags** (user's choice; wrong where 7.2 changed the map). The Settings text says so on 7.1.
    - **Built:** `tools/lib/refresh.js` (readRefresh, refreshBin) -> `refresh.bin` in each map-data folder: 1 bit per tile, 128 bytes per chunk in map.json chunk order (~0.9 MB, fetched only when shown). `convert-map.js` writes it (`--refresh-map <otbm>`, else the map's own flags); `tools/refresh-tiles.js <otbm> <map-data dir>` writes it into a converted folder without a full convert (done for both folders; README says how). `World.loadRefresh` / `refreshCanvas` (one cached 32x32 px canvas per chunk, scaled up: cheap at every zoom). Drawn on the view floor over the map, under monsters, NPCs, markers and routes. Settings: "Show on the map" -> "Refresh tiles" checkbox with a swatch, kept in the browser (`tm-show-refresh`). Colour magenta, a third opaque (orange first: it hid among the roofs). After adding the files the dev server had to be restarted (Vite only serves public files present at its start).
  - **Route to a quest's start (user, 2026-11-24, built + checked):** "they are afking somewhere like edron ... they then want the route from where they are to the startpoint ... maybe when you have a quest selected, you get a route to quest option on the right click". With a quest open (the guide on the map), the right-click menu has **Route to the start of <quest>**: the Route panel's From = the clicked tile, To = "Start of <quest>" = the quest's first step with a spot (a Talk step: its NPC; Notes without a spot skipped). Not the step you're on: the user asked for the start.
  - **Hellgate → Thais has no route on 7.2 (user, 2026-11-24): "I can't route from hellgate to thais, but i used to be able to even with doors open and levitate on".** Cause: the search's "Hellgate" (custom location 32782,31671,14) only gets out through 32627–32629,31700,10, which is a drawbridge on the 7.1 map and water on Ryndean's 7.2 map: TVP's "wasp lever" (`scripts/actions/map/ab'dendriel/wasp_lever.lua`, aid 2001) swaps those tiles between bridge and water, so on 7.2 you pull the lever first. The router can't pull levers; since 7.2 became the default, the route was gone. (On 7.1 it also needs levitate; 7.1's own "HellsGate" at 32675,31648,10 routes fine.) Asked: a hand-kept lever-bridge list, slice 14b, or both; **the user chose 14b**.
  - **Slice 14b, walkable tiles (built 2026-11-24; route finder checked in Node, editor menu not browser-tested: needs database step 27 and an editor login):** **database step 27** (`0027_map_tile_fixes_walkable.sql`) lets `map_tile_fixes.kind` be 'walkable' as well as 'passable'. `tilefixes.js`: `fetchTileFixes` returns { passable, walkable } (Sets of 'x,y,z'), `setTileFix(cfg, map, tile, kind, on)` (an unknown kind before step 27 says so). Right-click for editors on a blocked tile (not a door; the World's walk data is loaded for editors to know): **Make walkable**; on a marked tile **Not walkable again**. Marked tiles get a green frame for editors only. Routes: `doors.walk` goes to the worker with the doors; the worker keeps the loaded files (`RAW`) and builds its data again whenever the walkable list changes (~0.4 s, rare): a marked tile gets its walkable neighbours' ground speed (else 150), so it also joins the walking areas ("not connected" check). Checked in Node on 7.2: Hellgate → Thais with the three bridge tiles marked and levitate on: a route (727 steps); without levitate none, as on 7.1. **To do for the user:** run step 27, then mark 32627,31700,10 / 32628,31700,10 / 32629,31700,10 on 7.2 as walkable.
  - **Slice 17, players in houses (user, 2026-11-24):** "a setting to 'show players in house' that will get all the names of people who own houses and show their character with name above their head in their house. it should only get this data if you enable it ... images ... cached with a few day invalidation ... houses ... pulled every day".
    - **The API:** `/houses?updates=false&owners=true` gives { town: { house name: { name, size, rent, status, owner } } } (680 houses, all rented, 2026-11-24); `/players/<name>?char_info=true&ranking_info=false&updates=false&deaths=false` gives `info.outfit`, an image URL with the outfit in it (`outfit.php?id=128&head=116&body=10&legs=68&feet=0`), null when the character is in no highscores list. **No CORS header**: a browser on another site can't read it. 680 player calls per visitor would be too many.
    - **Agreed (user):** house names that don't match are fine for now (678 of 680 match map-house.xml; not "Thais Hostel", "Tunnel Gardens 2"; both fixed in the house lists by Ryndean on 2026-12-06: Thais Hostel is one house, as in the API, and "Tunnel Gardens 2 " lost its trailing space, so every renter now matches a 7.2 house); outfits drawn with our own sprites from the URL's numbers (like NPCs); **no outfit: the owner isn't shown**; the user asks the API's author for one call with the outfits (and CORS). Only on the 7.2 map (the API is the live server). Slices: 17a names, 17b characters.
    - **17a built (2026-11-24, checked in the browser on the dev page):** `tools/lib/houses.js` (house tiles from the OTBM HOUSETILE nodes + map-house.xml) -> `houses.json` [[name, x, y, z]]: the walkable house tile closest to the middle of the house on its entry's floor (else the floor with most house tiles). `convert-map.js --houses <map-house.xml>`; `tools/houses.js <otbm> <map-house.xml> <map-data dir>` without a full convert (done for map-data-72: 692 houses). `engine/fibula.js` `fetchHouseOwners(api)`: kept in localStorage `tm-fibula-owners` for a day; a failed fetch uses the last one kept. `<TibiaMap fibulaApi>` (default the API itself); the dev page passes `/fibula-api`, a Vite proxy to the API (`vite.config.js`). Settings: **Players in houses** (`tm-show-houses`); nothing is fetched while it's off; notes for no house list (7.1) or no API. Drawn like NPC names (outlined font, green) over the house's spot from NAMES_FROM. First try showed other floors' renters faded grey in a one-floor view, as NPCs: in stacked flats they overlapped, so a one-floor view shows only that floor's renters.
    - **17b built (2026-11-24, checked in the browser on the dev page, Darashia):** the renter stands on the house's spot facing south, with the name above, placed like an NPC; renters without an outfit aren't drawn (nor their name). `tools/lib/playeroutfits.js` -> `player-outfits.png/json` (looktypes 128–142: plain sprite row 0, colour mask row 1, 64 px cells; `convert-map.js` writes them, `tools/player-outfits.js <map-data dir>` without a full convert, done for both folders). `outfitColor` moved to `src/map/engine/outfit.js` (shared; `tools/lib/npcs.js` re-exports it) with `colourOutfit(base, mask, colors)` as the client does it. `World.loadPlayerOutfits` / `playerOutfit([type, head, body, legs, feet])` (coloured canvases cached). `engine/fibula.js`: `parseOutfit(url)` reads the numbers from the API's image URL; `outfitLoader(api, onChange)`: `/players/<name>` only for the renters in view from NAMES_FROM, 3 at a time, kept in localStorage `tm-fibula-outfits` for 3 days (also "none"); failed fetches aren't kept. Unknown looktypes aren't drawn. Zoomed out with all layers, a town like Darashia gets crowded (every floor's renters over the roofs).
    - **Real scale, in the house (user, 2026-11-24): "it would feel better [if] the characters are drawn in the house real scale on a real square in the house either in the square in front of the house facing away from the door, or somewhere in the house facing south east or west".** Chosen: in the house, facing south. Characters are always one square per 32 sprite pixels (NPCs have a minimum size zoomed out; renters don't), and they follow the monsters' floor rule: only the floor you're on (`monsterFloor`), hidden under a roof that's drawn (`monFrame`/`covered`), which also ended the crowding zoomed out. The spot prefers a free square: walkable with nothing but its floor on it (`readHouseTiles` counts the items per house tile), else any walkable house square (28 spots moved, none more than 3 squares). Checked in the browser (Darashia 3).
    - **Wrong pixel colours (user, 2026-11-24): "some pixels are not rendering right on the player models, some dont get the correct color".** The colouring itself matched the API's own outfit image (checked offline for Grumplet), but the browser reads the mask back from the PNG slightly off pure, so e.g. a green legs pixel with a little red was taken for head (brown dots on the legs). `colourOutfit` now reads each mask channel as on above 127.
    - **Facing / front door (user, 2026-11-24): "it should randomly also face them east or west, or put them in front of their front door facing away from the door ... maybe just 25% each".** `player-outfits.png` now has all four directions (row = direction × 2 plain, × 2 + 1 mask); `World.playerOutfit(o, dir)`. `houses.json` rows also carry the front door square: map-house.xml's entry when it's walkable and next to one of the house's tiles, with the direction from that tile to it (688 of 692 houses). `housePose` in TibiaMap.jsx picks per house (first from a hash of its name; random per page load since, see below): 25% each in the house facing south / east / west, or outside the front door facing away from it (no door: south). Checked in the browser (Darashia 2–3).
    - **Random per page load (user, 2026-11-24): "On ctrl+f5 refresh shouldn't they move to a new random spot?"** The pose is now `Math.random()` per page load (kept while the page is open, so nobody jumps while you pan), and in the house the renter stands on a random one of its free squares: `houses.json` rows are now [name, [[x, y, z], ...] up to 24 free squares nearest the middle (empty floor, else walkable, else any), [x, y, z, direction] front door or null] (avg 14.5 squares, 190 KB). Checked in the browser: two loads, different spots and poses.
    - **17c, one daily call instead of every browser (Ryndean, 2026-11-25; built on branch `house-renters-db`, not browser-tested: needs database step 28 and the job's first run):** Ryndean suggested one of his servers calls the API once a day and stores the result in Supabase. The user agreed. Why: one API call set a day instead of ~680 per visitor (one per renter for the outfit); no CORS problem on ryndean.info (no proxy needed); the outfits come with the names in one read. Cost: the list can be up to a day old (it was already kept for a day in the browser), and it depends on Ryndean's job. **Database step 28** (`0028_map_house_renters.sql`): `map_house_renters` (house pk, renter, looktype/head/body/legs/feet or nulls = no outfit, updated_at). Everyone reads. Only the job writes, with the service_role key, through `map_replace_house_renters(rows jsonb)`, which swaps the whole list in one transaction and refuses an empty list (a failed API call can't wipe it). Map: `engine/fibula.js` (fetch, localStorage caches, outfitLoader) replaced by `engine/houserenters.js` `fetchHouseRenters(dbCfg)` (one REST read per page load while the setting is on). `housePlayers` rows carry the outfit (`o`). Prop `fibulaApi` and the dev server's `/fibula-api` proxy removed. Without database settings or step 28, the setting shows a note. Instructions for Ryndean's job (written for his Claude): `docs/house-renters-job.md`. **Database step 28 run by the user 2026-11-25.** Until the job runs (user: stale for a few days is fine, so merged into master right away), **database step 29** (`0029_map_house_renters_fill.sql`, written by `tools/house-renters-sql.js`, which asks the API what the job will ask) fills the table once: 680 houses, 4 renters without an outfit (2026-11-25). Rerun the tool for a newer snapshot. **API update (2026-11-25):** `/houses?owners=true&outfits=true&updates=false` now gives every house with its renter and outfit URL in one request (and the API now sends CORS `*`). New instructions for the job: `docs/house-renters-job-v2.md` (one call instead of ~680, plus a sanity check: don't store a list under half the current size). The old `docs/house-renters-job.md` is kept with a note on top. `tools/house-renters-sql.js` uses the same single call now (step 29 regenerated 2026-11-25: 680 houses, 4 without an outfit). **Not run yet on 2026-11-25** (the table was empty, so Players in houses showed nobody).
    - **17d, find a renter's house by searching their name (user 2026-11-25):** while Players in houses is on and the renters are loaded, the Search finds renters by name (kind "House", ranked like every other name; the house name as the kind's tooltip). Picking one flies to where the renter stands (inside the house, or at its door), on that floor with the roofs off. They are also route ends in the Route panel (`place.p`). How: the map sets `world.houseEntries` (cleared when the setting goes off or the map version changes), and `world.search` searches it with the rest. A renter with two houses shows twice.
- **Fly-to as a frog jump (user 2026-11-25):** search results, quests, travel, routes and every other jump (all go through `goTo`) zoom out, cross and zoom back in, instead of panning at the target zoom (which flickered and went black: it asked for full-detail tiles all along the way). The path is van Wijk & Nuij's smooth zoom and pan (`flyPath`, as d3's interpolateZoom, rho = sqrt 2), eased in and out (cubic), 300 ms to 2.4 s by the path's length (900 ms a unit). While flying, `view.zoom` is the zoom step nearest the shown scale, so every layer draws what fits what you see (overview images when far out, roofs back on below MAIN_FROM); the floor and the top layer switch halfway across, when zoomed out. At the start it begins loading the target's overview images and map chunks. While flying at most 2 new sprite chunks a frame (was 6) keep it smooth. Overview images not loaded yet are drawn from the same part of a coarser level that is (no more black squares, also when zooming by hand). Measured: Thais to Carlin and back, no black frames; median frame 6 ms (165 Hz screen), a few slower frames when landing. **Smoother (user 2026-11-25: "less stuttery, more fuzzy"):** measured per layer, the hitches were the NPC names (60-200 ms on one frame mid-jump, a wide view full of names), decoding the overview images on the main thread the first time they were drawn, and building sprite chunks (20-60 ms each). Now: while flying only the map is drawn (no new sprite chunks, the scaled overview images stand in; no monsters, names or renters; they come back on the frame it lands); overview images are decoded off the main thread (`createImageBitmap`), the 48 most recently drawn kept; new sprite chunks are built for at most ~8 ms a frame (was up to 6 at once: 1/4 s frozen after landing). Measured on 6 jumps: no slow frames in the air, at worst a few 30-40 ms frames just after landing. **Ready on landing, faded in (user 2026-11-25: "preload the end position while moving and have that ready by the time you come to it. and then fade into that view rather than the harsh transition"):** `goTo` lists the sprite chunks of the landing view (middle first); in the air `draw()` builds at most one new one a frame from 60 ms in (a chunk whose data is still loading is tried again next frame). Every sprite chunk canvas fades in over 250 ms the first time it is drawn (`chunkShown` WeakMap, `CHUNK_FADE_MS`), over the overview image under it: on landing, and also chunks that come in while panning or zooming by hand. Measured Thais to Carlin (2.4 s): landing view built after 0.47 s, no slow frames after landing (was 12 frames of 30-48 ms); the cost moved to ~10 frames of 22-50 ms in the first half second, while the jump is still slow (eased in).
- **Stuck fuzzy after zooming in (user 2026-12-06: "often when i zoom in, for example i just zoomed in on vega, it stays fuzzy, instead of going clear after zooming"):** a map chunk (or overview / minimap image) that is in the index but failed to load, for example with too many requests at once while zooming, was marked 'missing' for good. Sprite chunks were then drawn and cached without it, so the blurry overview image showed through it until a reload. Now `World.retryLoad` keeps it 'loading' and asks for it again after 0.8, 1.6, 3.2, 6.4 and 8 s (`LOAD_TRIES` 6, then 'missing'). Tested with 40% of chunk requests failing on purpose (55 failures zooming in near Vega to 16): the view ended up all sharp.
    - **Fix (user, 2026-11-24): "Little Rooster owns ... 'Darashia 3, Flat 02' ... but is drawn way more south in Hermione's guildhall, Makiki owns ... 'Darashia 3, Flat 01' ... but no name is shown".** On the 7.2 map house ids 812–814 also have tiles in a second place (Flat 01's tiles span 55 squares; twice the size map-house.xml gives), so the middle of all tiles fell elsewhere. Now only the connected group of the house's tiles (8 neighbours, on the chosen floor) closest to its entry counts. Moved 3 spots (Darashia 3, Flats 01–03); checked in the browser. **Fixed in the map data (Ryndean, 2026-12-06):** 419 house tiles on the 7.2 map carried another building's house id (Darashia 2 and 3 flats inside Darashia 8 Flats 02–03, the Villa and both Darashia guild halls; Blessed Shield Guildhall inside Outlaw Castle). They now carry their own house's id, taken from the 7.1 map by house name, so every 7.2 house is in one piece. The nearest-group rule stays; it no longer changes anything.
  - **Postman parts split (user, 2026-11-24):** "make step 1->12 one segment and 13->17 one segment, the map is very crowded otherwise": "Assistant Postman: postal routes" and "Assistant Postman: Folda mailbox" (also in step 26). Lesson for future drafts: an NPC with stage-dependent answers needs each line picked by its reply, not by the first matching words.
  - **Paradox Tower talks incomplete (user, 2026-11-25): "paradox tower quest lines are also not complete, be very careful with this, as it will cause people to have to run back and forth a lot".** Checked every line against riddler.npc / a prisoner.npc and the four Hugo NPCs. Found: both Riddler talks stopped at "none" (no line for "What is 1 plus 1?"; on the second visit that is the Prisoner's number, which teleports you into the treasure room 32478,31905,1); step 444 said any colour works and a wrong answer restarts the test (only 13 colours count, any other word sends you to Hellgate without a colour, and every wrong answer sends you to Hellgate); nothing warned that bye or walking away mid-test leaves quest 212 at 1, so the next test asks about his pocket and always fails; the Prisoner's number is random (49/94/13/1) and told only once. **Database step 30** (`0030_map_quest_paradox_dialog_fixes.sql`) adds the missing last lines (`<any number>` on the first visit, `<the Prisoner's number>` on the second) and fixes/extends the texts of steps 444, 450 and 458 only, each guarded so it runs once. The Hugo chain (Oldrak 1 → Zoltan 2 → Padreia 3 → Lubo 4) was correct. Lesson for drafts: a talk must go on to the NPC's final outcome (teleport, item, quest value), not stop at the last line the wiki quotes.
  - **Quest dialogs checked (user, 2026-11-25: "double check the quest dialog for every quest with the wiki", then "fix all that ... never mention premium, assume everyone is premium").** Every talk step (10 quests) and every wiki walkthrough that mentions talking (9 more) compared with TibiaWiki and the TVP .npc scripts. Two causes in our tools, both fixed: (1) `tools/lib/talk.js` assumed the first matching rule wins; the server (TVP src/npcbehavior.cpp) tries rules by **priority** (a keyword or comparison counts 2, a plain flag or %1 counts 1, "!" doubles it plus 1; equal ones in file order), so an earlier condition-free line could hide the line the server really answers (Dalbrect's "passage" showed the refusal). talk.js now sorts by that priority and merges equal answers wherever they are (`*` aliases split by the sort, duplicate words kept once); both map-data folders reconverted (talk files of ~300 NPCs change, mostly order). (2) `engine/dialog.js` `altsFor` dropped the per-words conditions (kc) of an alternative (Kevin's "dress pattern" showed the queen's samples reply as unconditional; it is "if quest 233 is 6"). **Database step 31** (`0031_map_quest_dialog_review.sql`, written by a one-off script) re-follows every talk step's lines through the corrected data (same words and answers, conditions/alternatives rebuilt; each update only if the step is unchanged since, by updated_at) and fixes: White Raven (Dalbrect brooch "yes"/"yes", friend's passage + "yes", new Captain Jack "continent" step back, new second Dalbrect trip, no second "diary"), Studded Legs (Lee'Delle talk step "honey flower" replaces the two needs-placing notes; the wiki's trade window is wrong for 7.x), Postman (trips only count in exactly this order; Noodles: any of the 3 smells can be the hated one, bring all three; Kevin's one-bone-at-a-time route; Olrik's retry "yes", "yes"; Markwin: "bye" before the letter burns you; 7 bodyguards, not 8), Alawar's Vault (new Anderson "tibia" step home, free), Plate Armor (new Petros "venore" step back after a failed try), Desert Dungeon (level 20 gate; west chest text). No mention of premium anywhere (everyone is premium). Explorer Brooch isn't in our list (and Mortimer doesn't buy it on this server): nothing done.

Slices 5 and 6 were added on 2026-11-13; the slices after them moved up by two (the loot seller was 5).

## Slice 2 plan: places, NPCs and search (proposed 2026-11-12, to agree with the user)

**What the 7.1 data gives us**
- **NPC positions:** `Tibia71-spawn.xml` has 265 NPCs with their 7.1 positions (`npcname=`, ported from TVP 7.4; see the port report).
- **Towns:** the map's town list (OTBM TOWNS) has 47 entries with a temple position. That's the real towns (Rookgaard, Thais, Carlin, Kazordoon, Ab'Dendriel, Edron, Darashia, Venore, Fibula, Senja, Folda, Vega, …) plus internal names (Mists, Drefia, Minoroom, Home, …). Ankrahmun is listed but not on the 7.1 map. Use only entries whose temple tile exists. **Replaced (Ryndean, 2026-12-06):** the 7.1 map now has 7.2's town list: Thais 1, Carlin 2, Kazordoon 3, Ab'Dendriel 4, Edron 5, Darashia 6, Venore 7, Rookgaard 10, Isle of Solitude 11 (Ankrahmun 8 and Port Hope 9 left out). Fibula, Senja, Folda, Vega and the internal names are gone; the village houses belong to Thais and Carlin.
  - **Fibula is a town again (user 2026-12-10):** "Timur, who is listed to live in rookguard actually lives in a place called Fibula, which should be searchable as a town ... the npcs should be classified as living in Fibula". Without Fibula in the town list, an NPC's town (`World.townOf`, nearest town) was Rookgaard. `tools/data/extra-towns.json` lists real towns the map's town list lacks (now only Fibula, at the old 7.1 list's Fibula temple 32176,32437,7, the village square); the converter adds each one not already in the list as a town, so it's searchable as Town, gets a label and a Town window, and NPCs nearest to it live there. Not used for the scripts' Town(N) teleports or depot names (`nearestTown`, `extra` flag): otherwise the Gatekeeper's Port Hope choice said "citizen of Fibula". On 7.2 that moves Timur, Eddy, Dermot, Simon the Beggar (from Rookgaard) and Hardek (from Thais; his house sits about halfway, 137 vs 138 tiles) to Fibula. Only `places.json` changes (checked with a scratch convert of 7.2); copied into map-data-72. map-data (7.1) still has Fibula from its older town list. **Hardek stays in Thais (user 2026-12-10):** `tools/data/npc-towns.json` (NPC name -> town) sets an NPC's town where the nearest one is wrong; the converter writes it as `town` in npcs.json and `World.npcTown(npc)` (item window, spellbook teachers, Town window) uses it before the nearest town. Only npcs.json changes (checked with a scratch convert of 7.2, copied in); map-data's (7.1) npcs.json patched in place the same way.
- **Depots:** lockers (items.xml "locker": 1732–1735, 2589, …) found on the map, grouped per town.
- **Houses:** 677 in `Tibia71-house.xml` (searchable later). **Named (Ryndean, 2026-12-06):** until then they had no name, entry or rent. Each now has those of the 7.2 house on the same tiles (all 677 match exactly one), so the names are the Fibula API's. The 7.1 data is still converted without `--houses` (Ryndean's choice, 2026-12-06): the renters are the live server's, which runs 7.2, so they (and the player shops) stay on the 7.2 map. The list is kept for later house features (finding houses, guild halls, comparing the versions); `houses.json` has only names and spots, so those would need more from the converter (guild hall flag, rent, size, town). 14 houses of the 7.2 list aren't on the 7.1 map (Druids Retreat A–D, Mill Avenue 2–5, The City Wall 1a/1b, Upper Swamp Lane 10/12, The Hideout, Alai Flats Flat 01).
- **Trade and travel:** the `.npc` behaviour scripts (TVP 7.6 as stand-ins until Ryndean's 7.1 files arrive).
  - `"sell","x" -> Type=, Price=` = the NPC buys from you.
  - Plain `"x" -> Type=, Price=` = the NPC sells to you.
  - `Teleport(x,y,z)` with `Price=` = passages.

**Converter → `npcs.json`, `places.json`**
- **Per NPC:**
  - name and position
  - outfit (from `npc/*.xml` look type and colours)
  - buys (item, price)
  - sells (item, price)
  - travel (destination, price, target position)
- Item names come from items.xml. Their icons are added to the sprite atlas.
- **Places:** towns (with temple) and depots.

**Viewer**
- **NPCs on the map**, clickable. How they look is an open question below.
- **NPC window** (client style): name and position; "Buys", "Sells" and "Travel" lists with item icons and prices. A travel destination jumps the map there.
- **Search field** in the panel: towns, depots, NPCs, coordinates. A result flies the map there (animated pan and zoom). An NPC result also selects it and switches to its floor with "This floor only", so it's visible under roofs. That replaces the old idea of cutting roofs per building.

**Answered by the user (2026-11-12)**
- **NPC look: real outfits plus a marker.** Zoomed in, the NPC stands on its tile in its real outfit and colours, like in the game. Zoomed out, a small marker. Both are clickable.
- **Town names: yes, zoomed out only.** Drawn in the client's font over the overview levels, gone once the sprites show.
- **Internal place names: include them.** Mists, Drefia, Necropolis, Minoroom, Home, … are also searchable places, under their internal names.
- **Item search: yes, now.** Typing an item lists the NPCs that buy or sell it, with prices. Picking one flies there.

**Sub-slices** (one at a time)
- **2a.** Converter `npcs.json` and `places.json`; NPC outfits on the map and markers zoomed out; clicking opens the NPC window (buys, sells, travel).
- **2b.** Search (places, depots, NPCs, items, coordinates) with fly-to. An NPC result switches to its floor with "This floor only".
- **2c.** Town names over the zoomed-out map.

## Slice 3 plan: walking route and run times (proposed 2026-11-12, to agree with the user)

**What the data gives us** (TVP; the 7.1 map uses TVP item ids)
- **Walkable** means a ground item and nothing on the tile that blocks movement (items.otb "block solid", the client's NOT_WALKABLE).
- **Ground speed** per tile comes from the ground item (the dat's GROUND value: grass, road, swamp, …). It's needed for run times.
- **Floor changes:**
  - **Stepping on:** stairs, ramps and holes (items.xml `floorchange`: down 41 items, north/south/east/west 24).
  - **Using:** ladders 1386, 3678 (up) and sewer grate 430 (down), from `actions/other/teleport.lua`.
  - **Rope:** rope spots 384, 418 (`ropeSpots` in global.lua).
  - **Shovel:** loose stone piles 468, 481, 483 become holes (`holes`).
- **Doors** (global.lua): closed doors open on use; there are also locked doors (key), quest doors, level doors and house doors.
- **Speed** (TVP source, see "Run times" above): step time = ceil50(1000 · ground speed / speed); a diagonal costs ×3, so a fastest route only goes diagonal when that saves time.

**Sub-slices**
- **3a. Walk data.** The converter writes, per tile, walkable yes/no plus its ground speed, and a list of floor-change links (from, to, kind: stairs / hole / ladder / grate / rope / shovel / door type). A hidden debug view (`?debug=walk`) shows walkable tiles and links, to check them against the game.
- **3b. Route.** A* path search in a web worker, over the tiles and links. Start and destination are set on the map or from search. The route is drawn as a line on the map (dimmed on other floors) with markers where the floor changes. The panel shows the distance in tiles and the floor changes.
- **3c. Run time.** Character settings: level, haste / strong haste, boots of haste. The time per step uses the ground speed and diagonals; floor changes get their own cost. The panel shows the total time.

**Answered by the user (2026-11-12)**
- **Doors: ignore them.** Every door counts as open (normal, locked, quest, level and house doors). This is simplest, but a route may go where a normal player can't.
- **Rope and shovel: always.** Routes may use rope spots and dig loose stone piles, with no checkboxes.
- **Start and destination, all three ways:**
  - a right-click menu on the map ("Route from here" / "Route to here", client style)
  - From / To fields in the side panel that use the search
  - "Route here" buttons (NPC window, search results)
- **Haste: always on, plus casts.** Haste is assumed to be recast the moment it runs out. The run time shows how many casts the route needs, and the mana.

## Slice 4 plan: boats, carpets and teleports (proposed 2026-11-13, to agree with the user)

**What the data gives us**
- **NPC passages:** 16 NPCs with boats or carpets (already parsed in 2a): price, destination tile. Passages to places not on the 7.1 map are already left out.
- **A quest discount:** almost every boat and carpet line has a second, **cheaper price with `QuestValue(250)>2`** (e.g. Captain Seagull → Thais 130 gp, 120 with the quest). The parser currently ignores those lines, so routes use the normal price.
- **The Oracle** (Rookgaard) sends you one way to Thais, Carlin, Venore or Edron (`Teleport` per choice, level 8 needed).
- **Magic forcefields** (item 1387 with a teleport destination): 64 on the 7.1 map. Some have destination 0,0,0 (scripted or broken) and are left out.

**Sub-slices**
- **4a. Data.**
  - The converter adds links: `teleport` (forcefields, stepped onto like stairs), `npc` (a passage: from the tiles near the NPC, with price and NPC name) and `oracle` (one way from Rookgaard).
  - The debug view shows them.
- **4b. Route.**
  - The router uses them, with a time per passage (talking to the NPC) and the gold.
  - The panel lists the route in legs ("Walk to Captain Bluebear, Thais → boat to Carlin, 110 gp → walk …") with total time and gold.
  - On the map a passage is drawn as a jump (an arc) between the two harbours.

**Decided with the user (2026-11-13):**
- **No quest discount.** The cheaper price is the grand postman rank from the Postman Missions (Kevin Postner, `QuestValue(250)`), which very likely came after 7.1. Routes use the normal price. To check again when Ryndean's 7.1 NPC files arrive.
- **Two routes: fastest and cheapest.** The panel shows both when they differ.

- **2 seconds per passage** for talking to the NPC (players type the combo fast), on top of the walk to the NPC.
- **The Oracle** is used only when the character's level is 8 or higher (the level setting in the route panel).

## Slice 4c–4e plan: locked doors and keys (agreed with the user 2026-11-13)

**What the data gives us** (scanned 2026-11-13)
- The 7.1 map has 309 locked doors, but only 4 carry a key number (3 on Rookgaard, 1 near Venore). The numbers seem to have been lost when the map was converted to TVP format.
- **The TVP 7.6 map** has numbers on 109 of its 379 locked doors. 101 of those are at exactly the spot of a 7.1 locked door (65 different keys), so about 105 doors get a known key.
  - The other ~200 doors have no number in either map. Only Ryndean's original 7.1 files could fill them in.
  - 9 numbered 7.6 doors aren't locked doors on the 7.1 map and are left out.
- Keys (wooden, copper, silver, golden, …) carry the number. A door only has the number, so a key's look and name come from keys with that number lying in chests on either map. Otherwise it's a plain key, "Key 3801".
- Unlocking: a locked door turns into the open door (server id + 2, TVP doors.lua).

**Sub-slices**
- **4c. Data:** the converter adds each locked door with its key number (from 7.1, else 7.6 at the same spot) and the matching key's look and name.
- **4d. Map:**
  - Locked doors show the key's icon.
  - Clicking one gives a small window with the key's icon, name and number, and an Unlock/Lock button.
  - An unlocked door is drawn open, with the key still shown.
  - A tick "Open all locked doors".
  - Remembered in this browser.
- **4e. Routes:** locked doors block routes until unlocked (or all opened). Doors with an unknown key work the same way, labelled "key unknown".

## Slice 5 plan: routes across floors (asked for 2026-11-13, sub-slices to agree)

**What the user asked for**
- **The step onto the hole, stairs or ladder.**
  - Today the route line stops on the tile before a hole or stairs and then jumps to where you land. So you can't see *which* hole to take, and sometimes two holes are next to each other.
  - The route must always show the step onto the hole, stairs, ramp or grate itself. For things used from next to them (ladders, rope spots), it shows the tile that is used.
- **Route lines on other floors:**
  - Above the ground (floors 0–7), the yellow line may show on all floors, as now.
  - Underground, the line shows at most **2 floors below** the current floor, more see-through the further away the floor is.
- **Seeing where you go underground** (an experiment):
  - Where the route goes down, the floor you're on becomes see-through *along the path*, so you can see the floor underneath with the route on it.
  - At most 2 floors deep, each one fainter, like the route line.
- **Hover preview without a route:**
  - Hovering a hole, stairs, ladder or other floor change shows the floor it leads to (below or above) around that spot, in the same see-through way.
  - Clicking it goes to that floor.

**Sub-slices (proposed)**
- **5a. The step onto floor changes.** The router keeps the link tile in the path, without changing the time (the step onto it is the move to the other floor). The line goes onto the hole or stairs. For things used from next to them, a short line marks the tile that is used.
- **5b. Route lines on other floors.** Above the ground: all floors (as now). Underground: up to 2 floors below the current one, fading (e.g. 55 % and 30 %).
- **5c. See-through along the route.** A band along the path (e.g. 3 tiles on each side) where the floor drawn on top becomes see-through and up to 2 floors below show through, fainter with depth, with their part of the route.
- **5d. Hover preview and click to change floor.** The same see-through drawing in a small area around a floor change under the mouse; a click goes to the floor it leads to (keeping this-floor-only).

**Decided with the user (2026-11-13)**
- **The see-through band and the hover preview fade out at the edge:** fully see-through for 3 tiles from the path (or from the hole or stairs), then fading out over a few more tiles (e.g. to 6) and very faint there.
- **Going up shows through too:** the floor above along the path, and in the hover preview of stairs and ladders going up.
- **Slice 5 (routes) is built before slice 6 (monsters).**

**Still open** (my proposal, unless the user says otherwise)
- How see-through the top floor is inside the band: to try out while building 5c.
- A click on a hole or stairs with an NPC or locked door on it: the NPC or door first, then the floor change.

## Slice 6 plan: monsters (asked for 2026-11-13, sub-slices to agree)

**What the user asked for**
- **Spawns on the map.** Click a monster to see its HP, XP and loot (with drop chances).
  - From an item in the loot you see where it can be sold, and you can fly to the seller.
  - A **Back** button returns to where you were.
- **A whole spawn.** Where a spawn has different monsters, a user-friendly way to see all of them and all the loot you can get there.
- **Floors:**
  - Monsters show **only on the floor they spawn on**.
  - NPCs stay drawn over roofs, but **not through the ground**: an underground NPC isn't drawn on the surface.
- **Search:**
  - Monsters can be searched. All monsters of that kind are drawn **bigger**, and the view zooms to fit just them.
  - While searched, they show even when they're on another floor. Clicking one goes to its floor.

**What the data gives us** (checked 2026-11-13)
- **Spawns:** the 7.1 spawn file has 3,941 monster entries: centre x, y, z, monster name, amount, radius, spawn time.
  - Example: "dwarf guard, amount 3, radius 1" at 32587,31927,1.
- **Monsters:** TVP has 158 monster files (`data/monster/monsters/*.xml`, 7.6 stand-ins until Ryndean's 7.1 data arrives): name, experience, health, outfit (look type + colours), corpse and **loot with drop chances**.
  - Chances are out of 100,000, e.g. rotworm gold coin 30000 = 30 %, katana 300 = 0.3 %.
  - Loot can be nested in containers (bags inside the corpse).
- **TibiaWiki** (`tibiawiki/creatures.json`, 2,846 entries): only the name and the version a creature was added in, **no drop chances**. So the chances come from the TVP files.
  - The "implemented" version can flag monsters that didn't exist in 7.1.
  - If wiki drop chances are wanted, the wiki loot statistics would need to be fetched separately; to ask.

**Sub-slices (proposed)**
- **6a. Data.** The converter writes monsters.json and the outfits (as for NPCs).
  - monsters.json: name, HP, XP, outfit and loot (item, max count, chance) for each kind; spawns as [x, y, z, kind, amount, radius].
  - Spawn points close together on the same floor become one **spawn group**, e.g. within 10 tiles.
- **6b. On the map.**
  - Monsters are drawn on their own floor only, standing still, at their spawn.
  - Clicking one opens a **monster window**: HP, XP, loot (with drop chances only if a 7.1 source is found, see below).
  - Clicking a mixed spawn group (a spawn button or the group's outline) opens a **spawn window**: every kind in the group with amounts, and all the loot you can get there.
  - The NPC rule: underground NPCs aren't drawn on the surface.
- **6c. From loot to the seller, and Back.**
  - An item in the loot opens the item window (who buys it, for how much). Clicking a seller flies there.
  - A **Back** button (and the browser's back key) returns to the previous view and window: a history of view + open window.
- **6d. Monster search.**
  - Monsters in the search. Picking one draws every monster of that kind bigger, on every floor, and zooms to fit them all.
  - Clicking one goes to its floor. Clearing the search ends it.

**Decided with the user (2026-11-13)**
- **Counts are allowed on the map:** monsters of one kind spawning close together are drawn as **one monster with "2x", "3x", …**.
  - Zoomed in far enough, they split into one monster on each tile that spawns them.
  - This is an exception to the earlier "no text on the map" preference: the user asked for it.
- **Drop chances only from TibiaWiki for 7.1, else none:** the user doesn't want wrong rates shown.
  - The TVP (7.6) chances are not shown. Without a 7.1 source the loot list has no percentages.
  - ~~To check in 6a: whether TibiaWiki has 7.1-era drop chances at all.~~ Checked 2026-11-13: **it doesn't.** The oldest loot statistics on TibiaWiki are "after Update 8.2" (2008); Rotworm and Dragon go from 8.2 to 8.6 (2010) and later (Dragon also 13.21, 2023). So the loot shows **without chances**.
- **Monsters show from zoom 16** (to start with).
- Slice 5 (routes) comes first.

**Still open** (my proposal, unless the user says otherwise)
- How close together counts as one spawn group, and as "close together" for the count: 10 tiles on the same floor for the group; same kind within the spawn's radius for the count.
- The zoom where counts split into single monsters: 64 to start with.
- Which loot to list when the TVP list doesn't match 7.1 (it's a 7.6 stand-in): the TVP items, until Ryndean's 7.1 monster files arrive.

## Slice 10 plan: chests and quests (asked for 2026-11-13, to agree with the user)

**What the user asked for:** "fill chests around the world with what spawns in them, and mark quests (use wiki for 7.1 data) with their quest name".

**What the data gives us** (scanned 2026-11-13)
- **The 7.1 map** (converted) has almost nothing:
  - Only 259 containers hold items, and those are decoration: 215 bookcases with books, 15 chests (keys, a scale armor, books, gold), drawers, dead humans, barrels.
  - No container has an action or unique id, so there are no quest markers.
  - At many quest spots the chest itself seems lost in the conversion, while its reward lies on the floor (e.g. a copper key on a dirt floor where the 7.6 map has a quest chest).
- **TVP 7.6** (`data/scripts/actions/map/quests.lua`): 222 quest chests by action id (1000–2000), each with its reward: items, keys with numbers, bags with contents, books with text. The Annihilator's 4 rewards are separate.
  - 216 of them are placed on the 7.6 map: chests, boxes, dead humans, piles of bones, coffins, dead trees, and so on.
  - Against the 7.1 map:

    | On the 7.1 map | Quest spots |
    |---|---|
    | The same item on the same tile | 53 |
    | The same item on a neighbouring tile | 16 |
    | The tile exists, with other items (sometimes the reward lying there) | 110 |
    | No tile (areas not in 7.1) | 37 |

  - The rewards are 7.6 stand-ins and may differ in 7.1.
- **Quest names:** neither the map nor TVP has them. They would come from TibiaWiki: its quest pages give the name, the version it came in, the location (often with map coordinates) and the reward.
  - The wiki refuses the fetch tool but can be read in the browser.
  - Matching a quest to a chest would be by position and reward.

**Decided with the user (2026-11-13):** the chests on the 7.1 map are the ones that count; what's in them for 7.1 comes from TibiaWiki, plus the quest's name if it's a quest. Reading the wiki in the browser is OK.

**Slice 10a findings (2026-11-13)**
- **The 7.1 map** has 1,927 chest-like items (465 chests, 575 boxes, 887 crates), nearly all empty decoration.
- **TibiaWiki, read in the browser** (the API from the page; the fetch tool is refused). Saved in `tools/data/wikiquests.json`.
  - 46 quest overview pages say they came in 7.1 or earlier; another 41 give no version (e.g. Life Ring, Power Ring, Mintwallin). 87 quests in all, 65 with coordinates in their spoiler.
  - **The coordinates are mostly entrances and route points** ("go down the hole here"), not the chests, which are usually floors deeper. Several unversioned quests share 32356,32171,7, a placeholder.
  - **The reward is per quest, not per chest.**
  - Getting the data out of the browser: the tool returns ~1,300 characters per call, a download was blocked (no user click), and Chrome won't let a public page post to localhost. What worked: put the JSON in the page as text and read it with the page-text tool.
- **Matching** (script: TVP quest chests' contents and 7.6 positions against the wiki rewards, within 200 tiles of the quest's coordinates):
  - 72 of the 87 wiki quests found their chests, e.g. Katana Quest (katana, viking helmet: 32174,32149,11 and 32175,32145,11), Time Ring Quest (3 chests at 33038–33040,32171,9), Black Knight (crown armor, crown shield, floor 11).
  - **But many of those chests are missing from the converted 7.1 map.** Of the 216 TVP quest chests, only 69 have a chest or box on the 7.1 tile (or next to it). At the others the tile has only its floor (dirt, muddy floor, marble): the chest was dropped when the map was converted to TVP format, e.g. Rapier Quest (32099,32198,9), Ring Quest (33131,31624,15), Thais Lighthouse (32225,32265,10).
  - Of the 146 chests matched to a wiki quest, 47 are on the 7.1 map.

**Decided with the user (2026-11-13), after the findings**
- **Start with the 47 quest chests that are on the 7.1 map.** The ones missing from the converted map wait (perhaps Ryndean's original map has them).
- **Contents: only what the wiki confirms for 7.1** ("just the wiki for 7.1 items"): items in the chest that the wiki's reward names. Anything else (a vial the wiki doesn't mention) is left out.
- **On the map: a chest icon with the quest's name as a label.**
- **Slice 10 comes before the loot seller** (the user isn't sure the loot seller is still wanted).

**Sub-slices**
- **10b. Data:** the converter matches the quest chests itself and writes quests.json (quest name, version, wiki reward text, and per chest its 7.1 position and the confirmed items).
- **10c. On the map:**
  - A chest icon on each quest chest, with the quest's name as a label.
  - Clicking it opens a quest window: name, version, what's in this chest (items open their item window), and the quest's whole reward as the wiki gives it.

## Decisions made while building

### 7.2 uses the 7.2 client (2026-12-11)
- **Asked (user):** yes to bringing the house planner's 7.2 sprite fix to the map. The Fibula 7.1 client sets 93 items (runes, backpack, many helmets, armours, shields, ...) back to their 7.1 look; the map's 7.2 version drew them like that too.
- **Done without code:** the Fibula 7.2 client (from Fibula-Testera-72, on this machine in `C:\git\tibia assets\client72\`) has the same 4990 items with the same flags, the same outfits and effects, and the same Tibia.pic; only those 93 items look different. So each map version now gets its own client: `--assets` for 7.2 is the 7.2 client. README's commands and the converter's header say so. (The planner, with one data set for all versions, needed `s71` instead; the map has a data folder per version.)

### Banks are searchable (built 2026-12-11)
- **Asked (user):** "There is places called "bank" that have the option exchange gold for platinum coins can we add those as searchable npcs with Bank, then it will list them all by town?"
- **What a bank is:** an NPC whose TVP script takes in the shared bank conversation, `@"gen-bank.ndb"` (change gold, platinum and crystal coins). The converter marks those NPCs `bank: 1` in npcs.json (tools/lib/npcs.js). Nine scripts do; seven of those NPCs are on both the 7.1 and 7.2 maps: Briasol (Ab'Dendriel), Eva (Carlin), Muzir (Darashia), Ebenizer (Edron), Tezila (Kazordoon), Suzy (Thais), Rokyn (Venore). Ferks and Tesha live in towns that aren't on these maps.
- **Search:** each bank is its own result, kind "Bank", named "Town (NPC)", e.g. "Thais (Suzy)". It's found by "bank" (then all banks are listed, A–Z by town), by the town name or by the NPC's name. Picking one flies there and opens the NPC, like an NPC result. The search box hint now says "Town, NPC, bank, item or x, y, z".
- **Data:** the map data must be converted again for banks to appear; without `bank` in npcs.json there are no Bank results and nothing else changes.

### Level doors show their level (built 2026-12-11)
- **Asked (user):** "Can every door show it's level requirement when you click on it?" (after asking the level of the gate at 33302,31692,11: 30).
- **Data:** the level is the OTBM door level attribute (27, TVP `src/iomap.h`) on the gates of expertise (TVP `global.lua` `closedLevelDoors` / `openLevelDoors`). `readItemAttrs` used to skip it; it now returns `doorLevel`. The converter writes `leveldoors.json`: `[[x, y, z, level]]` (0 = no level in the map data). A separate file, not `doors.json`, because everything in `doors.json` is a locked door that blocks routes. 7.2: 32 gates, all with a level (20 to 100). 7.1 has none (as found 2026-11-13), and data without the file has none.
- **Click:** from the zoom where key icons show (`KEYS_FROM`), clicking the gate's tile (pointer cursor on hover) opens the door window: "Gate of expertise", **Level 30**, "Only the worthy may pass.", the position. No icon, nothing to unlock.
- **Routes unchanged:** they still go through level doors as before; the level isn't checked against the Route panel's level. Quest doors don't show anything yet.
- Needs a reconvert of a map-data folder for its gates (7.2 done here 2026-12-11; Ryndean makes his site's files, so he converts 7.2 again for the window to show there).

### Slice 27: help (asked for 2026-12-05)
- User: "a small questionmark button that is like a help, it will run you through functions and how to use them quickly. what the settings do. what you can search for, quests, spells, spawns, finding where to sell loot by item or town".
- **A ? button** at the end of the Route / Settings row, a narrow square (22px). It opens **Help**, a window over the map that looks like Settings (`HelpWindow.jsx`, `tm-help`). The ? opens and closes it.
- **Bigger than the other windows** (user 2026-12-05: "a little bigger to give a bit more visual space to make it more readable"): 520px wide, text 13px (the map's UI is 11px), topic and page buttons 22px high, more room between lines; still scaled with the UI like the rest.
- **Stays open while you use the map** (user 2026-12-05: "keep the ? dialog open so people can use/test the features with the dialog open and keep reading"): no click-outside close; × in its title, Ok on the last page or Escape (while it has focus) close it. Drag its title to move it out of the way; the place is kept until the page reloads. The first page says so.
- **Pictures in the text** (user 2026-12-05: "it needs some more icons for scrolling etc"): `[[token]]` in a help line becomes a picture: a mouse with the part to use in gold (drag with arrows, click, right-click, wheel with up/down arrows, Ctrl + wheel), key caps (`[[key:Page Up]]`, combos joined with `&`), the map's own zoom and floor buttons (`gbtn`), look-alikes of Back, Home, Route, Share, Show route, Settings and the Quests / Spells tabs, and a gold ring for reward chests.
- **Words you see on screen are marked** (user 2026-12-05: "when a text of the ui is mentioned like Right-click the map: route from here/ route to here. it should be \"Route from here\"/\"Route to here\" consistently ... now the sentences are hard to read"): menu items, tick boxes and labels are `[[ui:...]]`, written exactly as on screen, in light gold between quotes and kept on one line (`tm-help-ui`); buttons are the `[[btn:...]]` look-alikes and tabs `[[tab:...]]`. Long sentences were split so each names one or two of them.
- **A short tour, one page per topic:** Moving around, Search, Routes, Quests, Spells, Selling loot, Right-click and exiva, Settings. The topics are buttons on top to jump to one; Previous / Next (and the arrow keys) step through, "1 / 8" between them, Next becomes Ok on the last page. The page you were on is kept until the page reloads, not in the browser.
- **Routes page in the user's words** (2026-12-05): Add destination "adds another stop"; level, boots of haste and haste spell "to get realistic travel times"; Exani hur / 3 parcels "to let routes go up walls"; Open all locked doors "to let routes go through doors locked with keys", doors also opened or locked one by one; "Click Share to share your current route with a friend".
- The text is fixed in the component (`PAGES`): when a feature changes, change its help page too. Only what players see; nothing about the editor tools.
- Spells aren't in the map's search; the help says the spellbook is opened with the Spells tab.
- Tested on 7.2 (port 5182): the ? opens Help, the topic buttons and Next / Previous switch pages, the Settings page shows its list. After the second round: dragging the map and clicking it leave Help open, dragging its title moves it, the key caps and icons show on Moving around and Quests.

### Slice 26: cinematic mode (asked for by Ryndean 2026-12-04, experimental)
- **Asked (Ryndean):** "a cinematic mode, primarily aimed for film makers. For example the possibility to pan from one place to another and frog leap onto a location where the film maker would switch into a game video recording." Recorded with "OBS on the browser window to start with"; "the movies usually consist of the game window, equipment and such excluded"; "floors, possibility to dive into caves and anywhere". Builds on Labels and markers (slice 23), which decide what's drawn over the world in a film too.
- **Turned on in Settings (Ryndean 2026-12-05: "put the entire mode under settings"):** a **Films** section with a **Cinematic mode** switch, off by default and kept in the browser (`tm-cinema-on`), so players who don't make films never see it. Turning it on opens the panel; off closes it.
- **Panel:** while the mode is on, a third fold-out, **Cinema ›**, opens it in the left panel (never with Quests or Spells; closed on load). A light frame on the map (the rest dimmed) shows what a shot takes in; the frame's shape is **16:9**, **Game 15:11** or **Screen**. **Add this view** adds a shot of the frame as it's drawn (floor, layers, how many tiles tall). **Add game view** (or right-click **Game view here**) adds the game's view: 15 x 11 tiles around a tile, with the floors above shown as the client would there (`gameCut`: only the floors under the lowest one with something right above the tile or drawn over it, else all). Each shot: how the camera gets there from the one before (**Leap**, **Pan** or **Cut**) and in how many seconds, and how long it stays (**hold**); Go, up, down and remove. **Wait N s first** holds the first shot before anything moves, to start recording. The shots and settings are kept in the browser (`tm-cinema`), one list for both map versions. Shots already added on the floor you're looking at show as numbered dashed frames.
- **Shots** (`engine/cinema.js`): centre in floor 7's frame (`frameShift`: floors above 7 are drawn a tile up-left per floor), floor, layer cut, tiles tall. The leap is the fly-to's frog jump (`flyPath`, sized by height); the pan moves straight and zooms evenly (log scale); both ease in and out. A move between floors switches floor in a part of the move, through each floor between with map data near where it goes (a leap: on its way down from the top of the jump, or up to it; see "Floors on the way down"), each switch dissolving from the floor before; moving zoomed out (under 32) the roofs come back, as in the fly-to. A Cut is a cut.
- **Smooth dives (Ryndean 2026-12-04: from the ground floor to -8 "the floors flickered a bit before it reached the destination"):** the switches were spread evenly over the eased progress, which bunched them where the move is fastest: 7 to 15 in a 4 s leap changed floor every 64 ms. Now they're spread evenly in time over a part of the move (a pan: 15-90%; a leap: see the next point), each floor dissolving into the next for the whole time until the next one comes, so the dive is one blend. A floor gets at least 0.25 s; a move too short for all of them leaves some out, evenly (the floor it lands on always stays). A floor that would show almost nothing in the frame where it shows fully (under 8% of the frame mapped, from the minimap images: `cineCover`) is left out too: it faded the film to black and back. Play waits up to 2 s for those minimap images before it plans the way. Tested on a simulated clock (the browser pane was in the background) with a 4 s leap from Thais (floor 7) to 32400,32240,15: floors 8, 9, 10, 11, 14, 15 at 0.4 s each (12 and 13 are nearly empty there), brightness changing at most 7 levels a frame, darkest 25 (floor 14's caves); before, 8 floors in 0.45 s and a dip to black.
- **Floors on the way down, not up (Ryndean 2026-12-04: a frog leap from the ground floor to a cave close by "would start showing the lower floors before the frog leap had started descending"):** a leap rises to a top (its frame tallest) and comes down onto the shot, and the floors used to go by in its middle half wherever the top was; from a wide shot to a game view the top is at about 42% of the time, so floor 8 came while the camera was still rising. Now a leap passes the floors where it moves their way (`floorPart` in cinema.js): going down, from the top of the jump until 95%, the floor it lands on fully there just before it lands; going up out of a cave, from 5% until the top, so it reaches the surface floor at the top and comes down onto it. A leap with no top in the middle (it only zooms in) goes down from 15%; one that only zooms out goes down in its last 35% (from 60%). Checked in node with the real fly path: wide 20 to game view 30 tiles away, 7 to 8 in 3 s: floor 8 starts at 42% (the top), before at 25%; game view to game view, 7 to 15 in 4 s: seven floors from 50% to 89%, 0.26 s apart (8 left out to fit).
- **Blur (Ryndean 2026-12-04: diving through several floors "does get a bit flickery, even though it does it well", "could go as an additional option for the step itself"):** a **Blur** button on a step's row, shown when the step is a Pan or Leap to another floor (`shot.blur`). While that move passes floors, the frame is blurred around each floor switch: easing in just before it, full while it dissolves, easing out after (each ease as long as the dissolve, at most 0.4 s; `blurAt` in cinema.js), so a dive through several floors is one blur and switches far apart are sharp between them. At its strongest the blur's radius is 0.6% of the frame's height (`CINE_BLUR`, about 6 px at 1080p). Drawn last in draw(): the frame copied at half size through a canvas `blur()` filter and drawn back over itself (where the blur thins out at the edges, the sharp frame shows instead of black); browsers without canvas filters show it sharp. Tested the same way as the dives: 2 s into the 7 to 15 leap the neighbouring-pixel difference is 0.4 with Blur and 9 without; before and after the dive both are the same (the hold on 15: 17.5).
- **Play:** the stage, the map alone over the whole window (with **Full screen**, the screen; refused or unanswered, the window), the frame centred on black, no cursor, none of the map's own markers (routes, quest steps and routes, exiva, hover, refresh tiles, editor marks, selections, search rings, the minimap). What Labels and markers covers is drawn as set there, also the door keys and the plates' and picks' quest hints (2026-12-04: they were always hidden in a film before they got their settings). First it loads the whole way (overview images and map data along it, "Loading the way"), then draws the sprite chunks it needs in the order it needs them, as many as the chunk cache keeps ("Drawing the way"); while it plays it builds ahead (the next 2.5 s, one chunk a frame) and keeps those chunks fresh in the cache. **Space** plays it again from the start, **Esc** (or leaving full screen) ends it and the map goes back to where it was. Map input is ignored while it plays.
- **Open (to try with film makers):** frame pacing on a long or fast film (a chunk built while it plays takes 20-60 ms); a film longer than the cache rebuilds what it dropped; shots aren't per map version; no export (OBS records the window).

### MapView props for Ryndean's overlay (Ryndean's patch, applied 2026-12-02 at the user's request)
- Ryndean's overlay shows the map from his site's embed page and draws its tactics over it (UE areas stopped by walls and closed doors, magic walls, targets, markers, Project Fibula characters). His patch (commit 53f1ac9, author Ryndean) adds optional `TibiaMap` props: **`onView(view)`** (where the map is after a draw that moved it), **`api`** (a ref with goTo, exiva, clearExiva, floor, zoom, blocksProjectile, isProtectionZone, outfitImage, textImage) and **`onTileClick(tile, event)`** (returning true takes the click). Details in the comment above `TibiaMap` in `TibiaMap.jsx`. Without these props nothing changes.
- Converter: items.json gets `BLOCK_PROJECTILE` as the server has it (items.otb, overridden by items.xml: closed doors), and **`pz.bin`** holds the protection zones (OTBM flag 0x01 + house tiles, 1 bit per tile like refresh.bin; `readProtection` in `tools/lib/refresh.js`, `World.protectionAt`). Our local map-data has neither until it's converted again; the api then answers undefined.
- **Second patch (217acaa, Ryndean, applied 2026-12-02):** `api.openQuest(name)` opens a quest as a click in the quest list does (any case, with or without a leading "The": the wiki says "Annihilator Quest", the database "The Annihilator Quest"), `api.openNpc(name)` flies to an NPC and opens its window; both return false when the map has no such quest or NPC. For his overlay wiki's map buttons.
- **Third patch (Ryndean, applied 2026-12-03):** `api.labels()` gives the Labels and markers settings as `{ labels, townNames, npcNames, popOut, shops, spawnAmounts, spawnTimes }` (`labels` is the switch over the rest); `api.setLabels(patch)` changes the ones given (e.g. `{ popOut: false }`), kept in the browser as when ticked in Settings, other keys ignored. For his overlay's settings menu, so a recording can be set up without opening the map's own Settings. Since 2026-12-04 also `questHints` and `doorKeys` (see "Labels and markers" under slice 2c).

### Slice 25: share a route (asked for 2026-12-05)
- **Asked (user, for players):** "People are asking if they can share their routes ... a share button for your route".
- **Choices (user 2026-12-05):**
  - **The route is in the link itself**, no database: never expires, no spam to think about. Longer link (about 100-300 characters with 10 places).
  - **The link carries the route's choices, not the character:** the places (From, stops, To, with their names), the map version, the Exani hur and 3 parcels ticks, the unlocked doors ("Open all locked doors" or the keys and doors unlocked one by one), the answer to the pressure plate box (helpers) and whether the cheapest route was shown. Level, haste and boots of haste are the receiver's own, so the times are for their character. **Nothing is saved over the receiver's settings.**
  - **Opening a link** opens the Route panel with the places filled in, finds the route and flies to it, replacing any route they had. They can change it like their own.
- **How (built 2026-12-05):**
  - **Share** button next to Show (needs From and To). It copies the link and says "Link copied" for 2 s; if the browser won't copy (no clipboard outside https, or no answer within 1 s: an unfocused tab waits forever), the link shows in a field under the buttons, selected, to copy by hand.
  - **The link** is the page's address with `?map=<version>` (not with a fixed `dataUrl`) and `route=x,y,z,name;x,y,z,name;...` (2-10 places), plus, only when set: `climb=` `l` (exani hur) and/or `p` (3 parcels), `doors=all` or the doors as `k<key>` / `p<x>.<y>.<z>` joined by `~`, `helpers=1|2`, `pick=1` (cheapest). Code: `src/map/engine/routelink.js` (`routeLink`, `readRouteLink`). The view hash isn't added: the route fits the view anyway.
  - **Opening:** read once when the map has loaded (on Ryndean's site too, where `syncUrl` is off), then taken out of the address so a reload doesn't bring it back. A `map=` in a route link switches the version first (also with `syncUrl` off). A link with fewer than 2 good places is ignored.
  - **The shared choices belong to the route** (`route.shared = { climb, doors }`), not to the browser: the panel's Exani hur and 3 parcels ticks show and change the route's own; the receiver's saved ticks stay. Closing the route (×) drops them. The pressure plate answer is taken as given (no box for it), as after a Yes.
  - **Doors:** the route uses the link's unlocked doors instead of the receiver's, so it takes the same way. The doors drawn on the map stay the receiver's own. Unlocking or locking a door, or the "Open all locked doors" tick, ends the link's doors: the route goes back to the receiver's own doors.
  - **Cheapest:** with `pick=1` the cheapest route is shown as soon as it's found (it's searched after the fastest).
  - **Found while building:** just after loading, the editors' tile fixes come in and search the route again "without moving the view", which cancelled the fly-to and the cheapest pick. A search again while the first one is still busy now counts as the first (`route.unshown`).
  - Tested 2026-12-05 on 7.2: Thais -> Venore -> Carlin with `climb=l&pick=1` opens with Exani hur ticked and Cheapest (17 min 28 s, free, 3 exani hur casts) shown and fitted; the address is back to `?map=72`; Share gives the same link back; the hand-copy field when the clipboard doesn't answer; `climb=p&doors=all&helpers=2`: 3 parcels and Open all locked doors ticked, no plate box, nothing saved in the browser; ticking Exani hur changes only the route; unticking the doors goes back to the browser's own.
  - Quest legs keep using the receiver's own ticks and doors.

### Slice 24: best place to sell per town (asked for 2026-12-05)
- **Asked (user):** the item window shows where an item sells for what price; "it would also be nice per town to see what items can be sold at the highest price there".
- **Choices (user 2026-12-05):**
  - A **Town window** in the side panel. Clicking a town name on the map (zoomed out, where the names are drawn) or picking a town in search opens it. Before this, a town did nothing but move the map.
  - An item is listed in a town when no other town pays more for it. **A tie counts for each town** that pays the top price.
  - **Only loot.** It starts with items some monster on the map drops (the monsters' loot lists) that an NPC buys; the user, as editor, then removes what still shouldn't be there (24b).
  - Slices: **24a** the window, **24b** a "Not loot" switch for editors on the item window, kept in Supabase for everyone (one DB step).
- **24a (built 2026-12-05):**
  - `World.bestSellsIn(town)` works this out once per map: an NPC's town is `townOf` (the nearest real town's temple, as in the item window). Fluids are left out: no monster drops one. Offers of 0 gp are left out.
  - `TownWindow.jsx`: title = the town; under "Best place to sell", each item with its icon, name, the NPC(s) in that town who pay the price, and the price, highest first (ties by name). Clicking the icon or name opens the item window under it (the Town window stays). Clicking an NPC goes there and opens its window. Back returns to the town window.
  - Opening the town window closes the NPC, monster, door, shop and item windows. Opening any of those closes it, as with the other windows.
  - Numbers on 7.2: 124 loot items are bought somewhere. Thais 88, Edron 44, Ab'Dendriel 39, Venore 29, Kazordoon 26, Rookgaard 24, Darashia 17, Carlin 11. Many cheap items (club 1 gp, dagger 2 gp) show in several towns because those towns pay the same.
  - Tested on 7.2 (test server 5182): Edron from search, the Edron name clicked at zoom 14.5, item name → item window under it, NPC → Willard's window, Back → Edron + item window again. No console errors.
- **24b (built 2026-12-05, database step 36 = `C:\git\tibia-map\supabase\migrations\0036_map_not_loot.sql`):**
  - Table `map_not_loot` (item_id): everyone reads, only editors (`map_is_editor()`) add and remove. **For all map versions at once**: item ids are the same on 7.1 and 7.2 (one client).
  - Item window: editors get a **Not loot** tick on items that are in some town's list (monster loot an NPC buys, not a fluid). Ticked = left out of every Town window, for everyone.
  - Extra (not asked, to make removing many items quick): in the Town window editors get a small **×** on each row that does the same, and the town's marked items in a greyed **"Not loot (only editors see these)"** section at the bottom with **↺** to put one back. Players see neither.
  - Hiding an item only takes it off the lists. Ties don't change: another town's price is still compared.
  - Read once when the map opens (`engine/notloot.js`, plain REST like the tile fixes). Before step 36 is run the list is empty and every loot item shows. Saving then says "Database step 36 has not been run yet." under the search.
  - Tested on the test server with the editor view forced on locally (not committed): 88 × in Thais, the Not loot tick on golden armor, and the "step 36 not run" message. Saving for real still needs step 36 run and an editor login.

### Slice 22: spellbook (asked for 2026-11-30, slices to agree)
- **Asked (user):** "which spells I can buy where" is hard to see. Wanted: "Spells" opens a spellbook like the one in the game; click Knight, Paladin, Sorcerer or Druid to see that vocation's spells; each spell has an icon (the rune for rune spells, otherwise an item that shows the spell, e.g. boots of haste for haste, something for invisible); from a spell you see which NPCs in which towns teach it, the price, and the words to cast it; the book can be searched.
- **Data (found 2026-11-30):** TVP 7.6 only, like the other NPC stand-ins. 34 NPC scripts teach spells (`data/npc/behavior/*.npc`, lines `Vocation,"words" -> String="Spell Name", Price=N, ...` then `TeachSpell(String)`; the vocation filter is on the line or in the NPC's `"spell",Vocation` answer; some NPCs have a different list for each vocation, e.g. Asrak: knights 5 spells, paladins more). Words, magic level, mana and vocations come from `data/scripts/spells/**/*.lua` (`spell:words("ex,ura, vita")` has commas in it: strip them). Some names differ between the two (the NPCs sell "Invisibility", the spell is "Invisible"): a small fix table. The town comes from the NPC's place (nearest town label). 7.1 had fewer spells and maybe other prices and levels: use 7.1/7.2 NPC files from Ryndean if he has them.
- **Proposed slices (to agree):**
  - **22a spell data:** the converter writes `spells.json`: each spell with name, words, magic level, mana, vocations, rune or instant, icon item, and its teachers (NPC, price, which vocations may buy). Counts checked against the scripts.
    - **Built 2026-11-30** (`tools/lib/spells.js`, called from `convert-map.js` before the conversations): `spells.json` = `[{ n, w words, ml, mana, soul, v [base vocations], pr (only promoted), rune (client id), icon (client id), t [[npc index in npcs.json, price, [vocations], promoted 0/1]] }]`, sorted by magic level. Words: the lua's commas removed ("ex,ura, vita" -> "exura vita"). Vocations: promoted ones folded into the base (Royal Paladin -> paladin); a spell only for promoted ones gets `pr` (Conjure Power Bolt, Enchant Staff, Wild Growth). For a rune spell, `ml` is the level to **make** the rune (the lua's spell:magicLevel; the rune's runeMagicLevel to use it is not kept). Teachers: a rule's own vocations, else the vocations of the NPC's "spell" rules, else everyone, cut down to the spell's vocations; a rule `-> *` takes the line above's actions (Puffels sells the strikes to druids and, through `*`, sorcerers). Names: exact first, "X" finds "X Rune" only when there is no spell "X" (Intense Healing the spell vs Intense Healing Rune). **7.2 test:** 66 spells, all 66 taught, by 26 NPCs, no unknown names; one icon item was missing ("magnifying glass" -> telescope for Cancel Invisibility).
  - **22b the spellbook:** a Spells button opens a book window: four vocation tabs, the spells listed with icon, name, words, magic level and mana, and a search box.
    - **Built 2026-12-01, checked in the browser on 7.2** (`src/map/SpellBook.jsx`, `world.spells()` loads spells.json once, teachers as NPC objects): the fold-out buttons **Quests ›** and **Spells ›** side by side at the map's top left (`.tm-fold-outs`), shown while neither panel is open; the open one folds in with ‹ in its title. Spells opens in the left panel (`tm-spells-open` in the browser); opening Quests (also by opening a quest) closes it and the other way round. The window: title "Spellbook", the spellbook item in a slot in the corner next to the tabs Knight / Paladin / Sorcerer / Druid (remembered: `tm-spell-voc`), a search over names and words, "N spells for druids", then a row per spell sorted by magic level: icon, name ("(promoted)" for promoted-only), words in gold italics, "ml N" and "N mana" on the right; the tooltip adds soul points and "Only after promotion". Counts on 7.2: knight 10, druid 49. Data without spells.json (7.1 until converted again) says "No spells in this map's data yet". Seen: rings and small gems are tiny icons (Light Healing, strikes): for the icon review with the user.
  - **22c a spell's page:** click a spell: its teachers grouped by town with the price; clicking an NPC flies there and opens their window (Back comes back to the book).
    - **Built 2026-12-01, checked in the browser on 7.2** (`SpellPage` in `SpellBook.jsx`): clicking a row shows the spell's page in the same window (tabs stay on top): "◂ All spells", icon, name, the words in gold, magic level ("(to make the rune)" for runes), mana and soul, "Only after promotion", "Also for paladins, druids"; then **Learn it from**: only the NPCs who teach it to the vocation of the open tab (switching tabs on the page shows the other vocation's teachers, or "No NPC teaches it to knights."), grouped by town (`world.townOf`, towns A-Z, cheapest first), each NPC a button with its price and "(promoted only)" where the rule needs promotion. Clicking one flies to the NPC and opens its window on the right (like the item window's traders); the spell page stays open. Example: Magic Shield for sorcerers: Lea (Carlin), Shalmar (Darashia), Etzel (Kazordoon), Muriel (Thais), Chatterbone (Venore), all 450 gp. 7.1 map data converted again the same day so its spellbook works too.
    - **Changed to a fold-out (user 2026-12-02: "nicer if the sell people are a foldout, rather than a deeper menu you have to go back from"):** no separate page and no "◂ All spells" any more. Clicking a row folds out under it (`SpellFold`); clicking it again folds it in; one spell open at a time, and it stays open when switching tabs (it shows that vocation's teachers). The fold-out has a short muted line with only what the row doesn't say ("Magic level N to make the rune", soul, "Only for Elder Druids"; **not** "Also for paladins, druids": user 2026-12-02, not needed), then the teachers by town as before (clicking one flies to the NPC). The open row is lightly highlighted, the fold-out indented under the name with a thin line on its left.
    - **Only the list scrolls (user 2026-12-02: "sorcerer does not fit in the button if there's a scrollbar"):** the tabs, search and count stay put and only the spell rows scroll, as in the quest list, so the scrollbar no longer takes the tabs' width. Still tight, so (user: "make the druid and knight one a bit smaller") the tabs are sized by their word with the room left shared out: Knight 43, Paladin 46, Sorcerer 54, Druid 37 px.
  - **Promoted spells at the bottom (user 2026-12-01: "they should be at the bottom under a header Elder Druid for example"; built and checked the same day):** in each tab, the spells only a promoted character can get come last under a section header with the promoted name (Elite Knight / Royal Paladin / Master Sorcerer / Elder Druid; no header when there are none, e.g. while searching). Promoted-only means the spell itself is (lua vocations only promoted: Wild Growth, Enchant Staff, Conjure Power Bolt) **or** every NPC teaching it to that vocation asks for promotion (Challenge: knights can cast it, but Eremo teaches it only with `promoted`). Result on 7.2: one each, Elite Knight: Challenge, Royal Paladin: Conjure Power Bolt, Master Sorcerer: Enchant Staff, Elder Druid: Wild Growth. The "(promoted)" after the name went; the spell page says "Only for Elder Druids".
  - **Checked against the live server (user 2026-12-01, Shalmar's druid level list, magic level 0-18):** all the same except **Antidote Rune**: Shalmar says level 5, we show 4. The mismatch is in the TVP data itself (the NPC texts say 5, `antidote_rune.lua` says 4; the server checks the lua when you buy). The live server's NPC texts are word for word TVP's. Open: a druid with magic level 4 tries to buy it, or Ryndean says what his lua has; then fix if needed. Sorcerer and paladin lists not checked yet.
  - **"Invisible" (user 2026-12-01):** the NPCs say 'Invisible', the lua "Invisibility": the book shows **Invisible** (`DISPLAY_NAMES` in `tools/lib/spells.js`, applied after matching; the generated spells.json files were patched the same way instead of converting again).
  - **Different places, different spells (user asked 2026-12-01; answer from the TVP data):** prices are the same at every NPC; the lists differ. Each vocation's guild teachers have the common list (druids: Smiley Venore, Padreia Carlin, Marvik Thais, Shalmar Darashia (also sorcerers); sorcerers: Etzel Kazordoon, Lea Carlin, Chatterbone Venore, Muriel Thais; paladins: Legola Carlin, Elane Thais, Razan Darashia, Asrak Venore; knights: Gregor Thais, Trisha Carlin, Duria Kazordoon), and some spells are only in Ab'Dendriel or Edron: Puffels (Edron: Magic Rope, Levitate, Haste, Berserk, the strikes), Ursula (Edron: Conjure Bolt, Animate Dead, Envenom, Heal Friend, Desintegrate, Poisonbomb, Strong Haste), Gundralph (Edron: Cancel Invisibility, Ultimate Light, Soulfire, Magic Wall, Undead Legion), Zoltan (Edron: Energybomb, Mass Healing, Poison Storm, Paralyze, Ultimate Explosion), Eremo (Edron: the promoted spells), Irea (Ab'Dendriel: the arrows), plus the Ab'Dendriel elves with parts of the list.
  - Later, if wanted: light up a spell's teachers on the map; a Spells list in the NPC window.
- **Icons (user: yes):** rune spells use their rune item; instant spells use an item that fits, picked by Claude (`SPELL_ICONS` in `tools/lib/spells.js`, by item name) and shown to the user in the browser to swap. The 7.1 client has no spell icons, so these are always items from Tibia.spr. A spell without one gets the spellbook.
  - **Icon review, first round (user 2026-12-02):** Haste = **leather boots** ("normal shoes"), Strong Haste = **boots of haste**. "The exori spells all have an animation we can use, same for exura, exura gran, exura vita, exura sio": those show the **magic effect the spell plays, animated** (looping, 100 ms a phase), the effect from each spell's lua (`COMBAT_PARAM_EFFECT`; the server's CONST_ME_ number = the client's effect id): Berserk hit area (10), Energy Strike teleport (11; that's what TVP's lua uses), Flame Strike fire area (7), Force Strike mort area (18), Light/Intense/Ultimate Healing magic blue (13), Heal Friend **magic green** (15, what the friend sees; the caster sees blue). Mass Healing wasn't asked for and keeps its item. **Find Person = the player Grumplet's outfit** facing south (looktype 128, colours 116/10/68/0, from the house renters table on 2026-12-02; fixed in the data, it doesn't follow later outfit changes). How: `SPELL_PICTURES` in `tools/lib/spells.js`; the converter draws them into `spell-icons.png` (one row of 32x32 cells; effects keep all phases, pattern 0) and gives those spells `fx: [first cell, frames]`; `SpellIcon` in `SpellBook.jsx` plays them, and falls back to the item when the picture sheet is missing. `parseDat` now keeps the effects (`dat.effects[id - 1]`). (User the same day: "the animations are too loud", a big still instead, then "i changed my mind its ok": **the animations stay**.)
  - **Second round (user 2026-12-02):** **Fire Wave = the fire on the map** (item "fire", TVP 1487) and **Energy Wave = the energy field** (1491), plain items. **Ultimate Explosion = the Flame Strike fire five times**, one in the middle and four around: drawn on 2x2 tiles half a tile apart (the middle on top), shrunk to one tile, still animated (`plus` in `SPELL_PICTURES`). **Levitate = three stacked parcels**, each 8 px higher and to the left as the client stacks things (the parcel's elevation), shrunk a little to fit the slot (`stack`). New in `spellPictures`: `itemByName` (the converter passes it), `fit` (shrinks by averaging, centred). The data was converted into a scratch folder and only `spells.json` and `spell-icons.png` copied over, so the map kept working meanwhile.
- **Which spells existed in 7.1 / 7.2 (user 2026-12-01: "check the wiki to see when spells were released and only show the relevant spells"):** checked all 66 on TibiaWiki (API, Infobox Spell `implemented`, 2026-12-01). 39 have no `implemented` (there from the start), 21 say 6.4 and 6 say 6.6; Cure Poison (our Antidote) says 8.70, but its history says that's only when "Antidote" was renamed. **So every spell in the TVP 7.6 data was already in the game before 7.1: nothing to hide.** No filter built (it would hide nothing); TVP has no spells from after 7.1. Also seen: the wiki shows today's words for some (Light Magic Missile "adori min vis", Heavy Magic Missile "adori vis", Sudden Death "adori gran mort", Energy Wave "exevo vis hur"); TVP keeps the old 7.x words ("adori", "adori gran", "adori vita vis", "exevo mort hur"), which we show. Prices and magic levels per version are not on the wiki; the user checks those.
- **Answers (user 2026-11-30):** the look: **like the game's spellbook window: basically a grey box (client window style) with the spellbook item picture in the corner** (user; no picture at hand). Not an open book. The **Spells button goes next to the Quests fold-out**, and **Quests and Spells are never open together** (opening one closes the other). **Start with the TVP 7.6 data**; the user double-checks it against 7.1.

### Slice 21: Heart's shop (asked for 2026-11-29)
- **Asked (user):** "Heart's shop can also have a small label, and Hearts character is always in his house behind the counter of his little shop facing west. Even if people have show characters in houses off. And if you click on him it shows Hearts shop with the ability to leave a review and amount of stars like it's a real business. max characters for review is 120 and editors should be able to delete the reviews". The search entry "Heart's shop" (32339,32210,7) the user added to `tools/data/custom-places.json` the same day.
- **Choices (user):** reviews by **anyone, without logging in** (a typed name); the label **"Heart's shop" with the average stars** ("Shop + stars"). Slices: 21a Heart in his shop and the window, 21b reviews (database step 34).
- **21a built (2026-11-29, checked in the browser on 7.2):** `src/map/engine/shops.js` `SHOPS` (one so far): Heart Healer, the renter of "Harbour Place 2 (Shop)", stands on 32340,32210,7 (the house tile east of the counter on x 32339; the door is on the west side) facing west (`dir` 3). Drawn like the house renters (one square per 32 sprite pixels, from NAMES_FROM, only on the floor you're on, not under a drawn roof) but **always**, also with Players in houses off; the label is the shop's name in gold (`SHOP_LABEL_COLOR`), white while its window is open. Only on a map version whose houses.json has that house with that tile (7.2; houses.json and the player outfits are now loaded on every map version that has a shop). Outfit: fixed in `SHOPS` (from the house renters table on 2026-11-29), replaced by the table's outfit when Players in houses has loaded it and Heart still rents the house. With Players in houses on, the shop owner isn't also put on a random spot of the house (`isShopOwner`); searching "Heart Healer" goes to the shop. Clicking him, his tile or the label opens `ShopWindow.jsx`: the shop's name, its position, "Run by Heart Healer" (green, as a player name), the house, Route here.
- **21b built (2026-11-29, database step 34: `C:\git\tibia-map\supabase\migrations\0034_map_shop_reviews.sql`):** table `map_shop_reviews` (id, shop = the `SHOPS` id, name 1–30 characters, stars 1–5, review 1–120 characters, created_at). Everyone (anon key, no login) reads and posts, only those four columns; the limits are checks in the database too. Only editors (`map_is_editor()`) delete; nobody edits a review. No spam limit: editors deleting is the cleanup (user's choice of no login). Client: `src/map/engine/shopreviews.js` (read and post over plain REST, delete with the logged-in client). **Window:** the average ("★★★★☆ 4.3 (3 reviews)"), "Write a review" (name, remembered in the browser as `tm-review-name`; five clickable stars; the text with a 0/120 counter; Post, only with all three filled in), then the reviews newest first (stars, name and the editors' × on one line, the text, the date small under it: next to the name the date squeezed "Test" to "T." in the narrow panel). Without step 34 the window says "Database step 34 has not been run yet." and has no form. **Label:** with reviews, a gold star (drawn: the client font has no ★) and the average after the name, "Heart's shop ★ 4.5"; read when the map loads and updated after a post or delete. **Checked 2026-11-29** after the user ran step 34: posted a 4-star test review (label "Heart's shop ★ 4.0", window "4.0 (1 review)", still there after a reload), deleted it as editor (table empty again); without a login the database refuses a delete (401) and a 6-star post (check constraint).
- **Form labels (user 2026-11-29, "The field above the main review box is for the user name right? ... make it a bit more clear"):** small grey labels **Name**, **Stars**, **Review** above the fields; the placeholders are "Your character name" and "What did you think of the shop?".

### Slice 20: levers that open a way (agreed 2026-11-29)
- **Asked (user, after the plate box):** "Is there any other places we should make it like this?" Answer: TVP's lever scripts (one person can pull them, so no "second player" box) and two group puzzles (Annihilator, Desert Dungeon: 20b, like the plates with 3 more players). The user said yes to 20a.
- **20a built (2026-11-29):** `tools/data/lever-passages.json` (28 levers, read from TVP `data/scripts/actions/map/**` by a helper; Port Hope/Ankrahmun, puzzles, elevators, the dog race and pig pen left out; the Bright Sword barrel trap and the Rookgaard katana door dropped: a one-way trap, and doors count as open anyway): { name, aid (or a list when two levers work the same tiles), lever [x,y,z] (the spot found on the 7.2 map; the old 7.1 map has other action ids, so a lever item standing on that spot counts there), walk (tiles that open), links (floor changes that appear: hole, ladder, or teleport with its "to"), note }. The converter finds each lever by its action id (items 1945/1946), keeps only tiles that are closed on this map (some levers start open: "already open, left out") and writes them into links.json's `plates` list with `helpers: 0` and `lever`, so they reuse the plate machinery (opened tiles flagged in the router, floor changes clickable, rings on the map). 7.2: 27 levers; 7.1: 17. **Router:** a lever passage is open to everyone, but a route through one first goes to the lever: `solve` in the worker searches from the start to a free tile next to the lever with that passage closed, then on from there with it open (a `'lever'` path entry, no time of its own), and also the way without the lever; it keeps the quicker (the search's cost), so a lever beyond what it opens, or a long walk to it, isn't used. **Panel/quest steps:** "Pull the lever at x, y, z (name)" in gold (`needText`); a gold dot on the map where the route pulls it. **Map:** a gold ring on the lever, dashed rings on what it opens, the asterisk arrow on a hole or forcefield it makes; hover box "Opened by pulling the lever at x, y, z." / on the lever "Lever: pulling it opens the way at ...", with Go to the lever / Go to the way and Route there. Checked in the browser: Rookgaard library south -> north 6 s through the wall (north -> south goes round: the lever is on the south side), Behemoth stones 108 s via the lever on floor 12, lighthouse hole 5 s, hover box on the library wall.

### Slice 19: routes with more destinations (agreed 2026-11-29)
- **Asked (user):** "It would be good if the route function can support waypoints, so you can add a destination. up to say... 10?"
- **Choices (user):** the stops are visited **in the order you give**, moved by hand with ↑/↓ (no "best order" search); **no round trip** option (add the start again as the last destination to come back).
- **19a built (2026-11-29):** the route is From, then up to 9 stops, then To: 10 destinations in all (`MAX_STOPS` in RoutePanel.jsx). **+ Destination** (Route panel) opens an empty "Then" field after To; picking a place makes the old To the last stop (leaving the field empty drops it). Right-click **Add destination here** does the same with the clicked square (shown once From and To are set). With stops, every row gets ↑, ↓ and × (From and To too: moving or removing them makes the next place the start or destination); stops are numbered 1, 2, ... **Swap** reverses the whole list. **Search:** one search per leg, one after another, joined (`joinLegs`/`joinRoutes` in router.js): time, gold, tools and plates of the whole trip; a leg without a way gives its error named after its ends ("Venore to Carlin: ..."), with the locked doors of every leg that has none. The cheapest route uses each leg's cheapest way where it costs gold; the pressure plate box (slice 18) looks at the whole trip and its answer counts for every leg; a change of stops asks again. **Panel:** with stops, the legs are listed per destination under "1. Venore (1 min 04 s)" ... "To: Carlin (55 s)" in orange. **Map:** each stop is an orange dot with its number where its leg starts (the start stays green, the end red). Checked in the browser: Thais -> Venore -> Carlin 2 min 00 s / 300 gp, cheapest 14 min 43 s free; ↑ on Carlin -> Thais -> Carlin -> Venore 1 min 59 s; × on a stop; Add destination here.
- **Layout fix (user 2026-11-29: "The m in 'from' on the multi destination routes is on the second row ... the + destination should be 'Add destination' and should be below from and to, it's in a weird spot now, same with swap"):** the place labels (From, 1, 2, To, Then) don't wrap (30px, nowrap); **Add destination** (was "+ Destination") and **Swap** are one row right under the places, each half the width; Show stays above the result.

### Slice 18: pressure plates that need a second player (agreed 2026-11-28)
- **Asked (user, about the Mintwallin sewer grate at 32482,32170,14):** "it would be good to be able to map it like that with a choice of the user at that point, a small box saying do you have a second player to stand on the pressure plate? if yes then it will use it in route otherwise show the best alternative? what other places could we do this".
- **The spots (TVP movement scripts with onStepIn opening and onStepOut closing; plates found by action id on the 7.2 map):** Mintwallin sewers (plate 32468,32119,14 -> sewer grate down at 32482,32170,14), Dark Pyramid (plate 32810,31595,5 -> brick wall 32796,31594,5; plate 32794,31595,5 -> brick wall 32796,31576,5), Desert Dungeon library (plate 32632,32091,10 -> framework wall 32692,32102,10), Thais Lighthouse (plate 32225,32268,9 -> stone tile 32225,32282,9 becomes stairs down), Plains of Havoc (plate = the mud 32770,32282,10 -> stalagmites 32771,32297,10 go), Demon Helmet (plates 33190 and 33191,31629,13, both at once -> stone walls 33210-33212,31630,13: **two helpers**). Left out: the Venore dog race plates (only a coal basin), levers (they stay open). The old converted 7.1 map has no plates; it has the Mintwallin grate placed for good (so it was always a way down there).
- **Choices (user):** the box is asked **per route** (the answer counts for that route only); Demon Helmet asks separately for **two** players.
- **Slices:** 18a data + router + plate markers on the map (routes avoid them unless asked; the router takes "helpers": 0/1/2); 18b the box in the Route panel (shown when the way with helpers is faster or the only one: Yes uses it, No keeps the other) + "a friend stands on the plate at ..." in the legs; quest legs follow the same answer.
- **18a design:** hand-made list `tools/data/plate-passages.json` [{ name, plates: [[x,y,z]], helpers, walk: [[x,y,z]] (blocked tiles that open), links: [{ from, kind: 'grate'|'stairs' }] }]. The converter makes the walk tiles walkable in walk.bin (their ground speed) and writes `links.json` "plates" (links resolved to destinations). The router flags plate tiles like locked doors (flag 4) and plate links carry their plate: closed unless the request's helpers >= the plate's. Routes report the plates they use.
- **18a built (2026-11-28, 48c4630):** checked in the browser: all six closed with 0 helpers, open with 1, Demon Helmet only with 2; gold rings on plates, dashed on what they open. On the 7.1 map Mintwallin is left out (the grate is placed there for good, so it's free).
- **18b built (2026-11-29):** the Route panel searches as before (with the helpers this route has, 0 at first), then once more with up to 2 helpers. When that way needs more helpers and is at least 5 s faster (`OFFER_MS`), or is the only way, a gold-edged box asks: "The only way here needs / 1 min 10 s faster with a friend on the plate at x, y, z (name). Do you have a second player (two players) to stand there?" **Yes** searches again with those helpers; **No** lowers what may be offered (2 -> 1 -> 0), so after a No to Demon Helmet a one-helper way can still be offered. A new start or destination (also Swap) asks again; level, doors and other settings keep the answer. The route then says "Needs a friend on the plate at ..." in gold above the legs. **Quest legs** have no box: a leg with no way without helpers is searched again with two, and its step says "Needs ..." in gold. Checked in the browser: Mintwallin from the plate to under the grate: box -> Yes: 47 s through the grate; No: "not connected".
- **Clickable, asterisk and hover box (user 2026-11-29):** "when i route it it does show the arrow but i can't click it to go down a level. also if i'm not routing it should show the arrow with a astrix, and if you hoover over it it should show the same info box saying you need a player at location x,y and let you navigate to that location through that box." The plate floor changes (Mintwallin grate, Lighthouse stairs) were kept apart from the map's links, so the hover preview and click didn't know them: `World.floorChangeAt` now returns them too (`plateLinks`), so hover shows the floor below and a click goes down, with or without a route. They always get a small arrow with a gold asterisk (bigger when hovered), as nothing on the map shows them. Hovering a plate, a tile it opens or its floor change shows a box (`plateTip`): the name, "Only open with a friend on the plate at x, y, z." (on a plate: "while someone stands here, the way opens at x, y, z") with **Go to the plate / Go to the way** (jumps there, Back returns) and **Route there** (sets To). It stays while the mouse is on it (half a second to reach it). Checked in the browser at Mintwallin.

### Hidden mud holes: pick spots (built 2026-11-28, after the live feedback)
- **Asked (user):** "Can you see in the map data what squares you can use a pick on to create a hole? like the one in devil helmet quest? We can use that data to show a pick icon on those tiles and if you click it you go down a layer".
- **Rule (TVP):** `functions.lua` onUsePick: a muddy floor (`pickGrounds` = 354, 355) with action id `actionIds.pickHole` = 4003 turns into a hole (392) that sends you a floor down. The 7.2 map has 33 such spots; the old converted 7.1 map has 18, mostly the same places, marked with action id **100** instead (no 4003 there), so both ids count. The tile itself looks like any muddy floor.
- **Data:** the converter collects them while reading the map (it needs the item's action id, which the chunks don't keep) and adds a link kind **'pick'** (end of LINK_KINDS) to the floor below, landing like a dug hole (`down()`).
- **On the map:** a pick icon on each spot of the floor you look at, from zoom 16 (`world.links.picks`, icon id in `links.json` climbIcons.pick). Hover shows where it leads and a click goes down a floor, as for other floor changes (5d).
- **Routes:** used like a shovel hole: from the tile or next to it, one extra step for opening it; "Bring: pick" in the Route panel; quest bring lists add a pick ("a hidden mud hole to open on the way").

### Rookgaard quests in their own section (built 2026-11-28, after the live feedback)
- **Asked (user):** "Since quests in rook are quite a different section (you can't travel back and forth) mabye rookguard quests should be their own section in the quest list at the bottom".
- The quest list shows the mainland quests first, then a **Rookgaard** heading with Rook's quests (alphabetical, as the rest). Which ones: the quest's area mentions "Rookgaard" (10 quests now), so an editor fixes a wrong one by its area. Search filters both parts; the heading goes when none of Rook's quests match.

### Done at the bottom too, and character profiles (built 2026-11-28, after the live feedback)
- **Asked (user):** "the done button for quests is at the top, it would be better to have it at the bottom (When you finish a quest, atleast aswell as at the top). Also, people play multiple characters, so it would be nice to have the possibility to add more character profiles for this "quest log", so you can keep track of your done quests per character, in local storage. It should be possible to name those profiles their character name."
- **Done button:** kept at the top and added again under the guide (only when the quest has a guide; without one the top is right there).
- **Profiles** (`src/map/engine/chars.js`, localStorage `tm-chars` = { list: [{ id, name }], cur }): a row at the top of the quest list: dropdown of characters, **Rename**, **New** (opens the name field at once; empty keeps "Character N"), **×** (only with 2+ profiles, asks "Delete <name> and its ticks?" inline). Names up to 30 characters.
- **Per profile:** done quests, where you are in each guide (step ticks) and the packed bring list: the same keys with `:<id>`. The first profile `c1` keeps the plain keys, so ticks made before profiles stay with "Character 1" (no move needed). Deleting `c1` moves the next profile's data onto the plain keys. Shared by all profiles: copied dialog lines, dialog mode, panel open.
- With 2+ profiles the Done buttons say whose they are: "Done (Knightname)".

### Tools a route needs: wheat, jungle grass (built 2026-11-28, after the live feedback)
- **Asked (user):** "there's also something called jungle grass and maybe tall grass that works the same way but requires a machete. wheat requires a scythe, it would be nice to show when a route requires an item what item it needs, so shovel, rope, scythe, machete."
- **Jungle grass** goes through like wheat: the blocking grass from TVP `global.lua` `jungleGrass` (server ids 2782, 3985; the machete turns them into cut grass) no longer blocks. **Tall grass:** no item has that name in TVP `items.xml`, so nothing extra; if players mean another item, its id goes in the same rule (`tools/lib/walk.js`).
- **Wheat** stays as before: ripe wheat (2739, the only wheat that blocks) needs a scythe; growing wheat and stubble never blocked. Map counts: 7.1 ~1550 wheat, ~2400 jungle grass; 7.2 ~1640 / ~2510.
- **Which tool:** walk rule `cut` ('scythe' / 'machete'). The converter lists those walkable tiles in `links.json` `cuts: [[x, y, z, tool]]` with `cutTools`; the router puts the tool on the path entry (8th value); `routeTools(path)` -> rope (rope spot used), shovel (hole dug), scythe, machete, in that order.
- **Shown:** the Route panel says "Bring: rope, shovel, scythe" under the time. A quest's bring list adds the scythe / machete with the rope and shovel it already added from the route ("wheat / jungle grass to cut on the way").
- Needs a reconvert of every map-data folder (done for both).

### Reward chests on the map again (built 2026-12-05)
- **Asked (user):** "before we had it so quest reward chests had the golden circle around them, with the new quest system we no longer have that. can we readd that with the name of the quest above it? then when you click the chest it opens the quest in the quest window?"
- **Data:** every quest's Reward steps, read once at load with one REST call (`fetchRewardSteps` in `engine/questdb.js`: `map_quest_steps` with `kind=reward` and a spot, plus each part's `map_only`). No database step needed. Only quests in this map's version (`world.quests`), and not a step or part for another version (`onMap`, as `forMap`). A guide read or edited since the load replaces that quest's chests (`world.setQuestRewards`), so an editor's new Reward step shows without reloading.
- **Look (as slice 10):** from zoom 16, where the floor is shown (`npcFrame`): the step's object (else the chest 2472) in a gold ring, white for the open quest; the quest's name in gold above one chest per group (same quest, same floor, within 3 tiles; `world.questChests()`).
- **Click:** opens the quest in the quest panel (its guide then shows on the map). A chest the open quest's step markers already draw on the same spot is left to them (no double ring).
- **With Ryndean's Labels and markers (2026-12-05):** the chests and their names count as **Quest hints**: hidden (and not clickable) with that tick or the switch off. In a cinematic film they show as set there, all gold (no open quest, no step markers in a film).
- Checked in the browser on 7.2: Adorned UH Rune Quest chest at 33136,31601,15 with its name; click opened the quest, the chest became the guide's step 9 marker.

### Slice 14a: editors mark locked doors "Not locked" (built 2026-11-22)
- **Choices (user, 2026-11-22):** the marks live in **Supabase** (works on Ryndean's site, everyone's routes use them), they cover **any tile** (14a doors, 14b blocked tiles) and they are **per map version** (this door is already a normal door on the 7.2 map).
- **Table `map_tile_fixes`** (database step 15, `supabase/migrations/0015_map_tile_fixes.sql`): `map`, `x`, `y`, `z`, `kind` ('passable'), who and when. Everyone reads it, only the editors (`map_is_editor()`) add and remove marks. One mark per tile per map.
- **Which map:** the converter writes the map file's name into `map.json` (`"map": "Tibia71"`, `"map72"`); data without it counts as `Tibia71` (the default map). A newer file with the same name keeps its marks.
- **Right-click menu (editors only):** "Not locked" on a locked door, "Locked again" on a door that was marked. The door then has no key icon and no door window, and is drawn as the map has it (a closed door you just open); routes go through it. Marks are read once when the map loads, and change straight away for the editor who sets them.
- The router gets the marked tiles with each request (`doors.free`), so nothing has to be converted again.

### Slice 13b: quest list from the database (built 2026-11-19)
- Quests live in Supabase (`map_quests` + `map_quest_history`, `supabase/migrations/0001_map_quests.sql`); the Quests button is for everyone now, with search and "I'm on this quest". Ryndean must pass `supabaseUrl` / `supabaseKey` to `<TibiaMap>` (same values as the planner). Details: `docs/brainstorm-quest-guides.md`, 13b.

### Slice 13c: editing quests (built 2026-11-20)
- The two editors log in with Discord (link at the bottom of the quest list) and get an Edit button in the quest window: name, level, area, rewards, notes, checked. Database step 2 (`supabase/migrations/0002_map_quest_editors.sql`) holds their Discord IDs. **Third editor (2026-11-30, user):** LtSoulRipper, added by database step 35 (`C:\git\tibia-map\supabase\migrations\0035_map_editor_ltsoulripper.sql`), which reads the live `map_is_editor()` back and puts his ID in front of the two real IDs, so those never have to be in the repo. The repo again keeps a placeholder for his ID. New npm import `@supabase/supabase-js` (already on Ryndean's site for the planner). Details: `docs/brainstorm-quest-guides.md`, 13c.

### Slice 13a: NPC conversations from the scripts (built 2026-11-19)
- Every NPC's script as what you can say (copy buttons) and what it answers, conditions and effects in plain words, in a window that comes out of the NPC on the map (Conversation button in the NPC window); a folded tree that opens one path at a time. Details and the choices made: `docs/brainstorm-quest-guides.md`, 13a.

### Slice 12: quest list and editor (built 2026-11-15)
- **Asked by the user:** check every Project Fibula quest and its rewards, one by one. Often you'd need a body, chest or crate with items on a square. Should that be done in RME?
- **Not in RME (my advice, the user agreed: "can you add the quest editor thing"):**
  - The converter doesn't read what's in containers on the map.
  - Ryndean's map batches replace the `.otbm`, so map edits would be lost.
  - Placing objects only to describe a quest is slow.
  - RME stays for real map errors, e.g. a quest chest missing from the game world: those are fixes for Ryndean's map.
  - Still worth asking Ryndean for the server's own quest data (chests with action ids, the reward script): then nothing needs checking by hand.
- **The list:** `tools/data/fibula-quests.json`, from the user's list (83 quests, 53 with ✅). Each quest: `n`, `level` (null = none), `area`, `reward` (the list's text), `mark` (the list's ✅/⬜), `checked` (gone through on the map), and `spots`. `spots` is null (use the spots found automatically) or `[{ p, id (object shown), items [[client id, count, key?]] }]`.
  - **Open:** what ✅/⬜ means on the user's list. It's stored and shown as given.
- **Merging** (`src/map/engine/questdata.js`, used by the converter and by the map in development): the list's quests in its order, with the automatic spots (slice 10) when the quest has none of its own. Names are matched loosely (case, punctuation). Automatic quests that aren't on the list stay, marked "Not on your Fibula list": Captain Iglues Treasure, Present, Demon Helmet, Fire Axe. 27 of the 83 list quests have automatic spots; 56 start empty.
  - The converter writes `quests.json` (merged) and `quests-auto.json` (only the automatic ones, for merging live).
- **Editing (development only, like named locations):**
  - The dev server's `/__quests` endpoint (vite.config.js) saves one quest at a time into the file.
  - The map merges again at once. On the built site (Ryndean's), nothing can be edited; there the converted list shows.
  - **Quests button** (by Route): the checklist. "N of 83 checked", a filter (Not checked / No spot on the map / Checked / All on the list / Not on the list). Rows: ✅/⬜, the name without " Quest" (the panel is narrow), how many spots, ✓ once checked; area and reward in the tooltip. Clicking a row goes to its first spot and opens the quest window (no spot: just the window).
  - **Quest window:** your list's mark, level, area; a **Checked** tick; the list's reward (TibiaWiki's below it when there is one); the spots as numbered buttons (click to go there). For the open spot: its object (with an item search to change it, e.g. chest, crate, dead body) and what it gives. Each item has a count field and ×; an item search adds items. "Remove this spot".
  - **Right-click → "Add quest spot here":** type to narrow the quests, click one (Enter takes the first). The spot gets the top object on that square as its icon (none on bare floor) and opens in the window.
  - The first change to a quest's spots copies its automatic spots into the file, so they can be changed. Ticking Checked alone keeps using the automatic spots.
- **Any item can be picked:** the converter now adds every named item that can be picked up or holds items to the sprite sheet (2396 items, was ~1300), so rewards and objects that aren't on the map still show.
- **For the built site** (Ryndean's), run the converter after editing, so quests.json has the changes.
- **Fitting the side panel (user, 2026-11-15: "both route and quest are falling off the screen"):** the quest window no longer uses the door window's no-shrink rule. The route panel shrinks, and its result (the legs) scrolls. The checklist takes at most 30% of the height (at least 110 px) and the quest window the rest (at least 140 px), each scrolling inside. Checked with a Thais → Darashia route, the checklist and Alawar's Vault open together.
- Tested in the browser (on a second dev server, port 5182): opened Battle Axe Quest (no spot), added a spot in the Thais temple, added a battle axe, changed the object to a chest, ticked Checked. The file held exactly that, and was then restored to the list.

### Slice 11: climbing and dropping with exani hur and parcels (built 2026-11-15)
- **Asked by the user:** some places can be reached a floor up or down with 3 parcels or exani hur up / exani hur down. The user corrected me that parcels also work **down**: throw them onto the tile below and walk into the open air.
- **Worked out once, not at every search (user's choice):** the map doesn't change, the check looks at three floors and four directions for every tile, and few tiles qualify. With a list, the spots can also be shown and corrected. The converter (`tools/lib/climb.js`) writes them to `links.json` as `climbs: [[x,y,z, tx,ty,tz, ways]]` (ways: 1 = the spell, 2 = parcels). The router loads them as extra moves from the tile you stand on.
- **Rules, from the TVP server** (`data/scripts/spells/support/levitate.lua`; `src/game.cpp` internalMoveCreature for the parcels; height = items.otb flag 1<<3, e.g. parcels and boxes). You face north, east, south or west (not diagonally). "Open air" means no tile, or a tile without a ground item and without blocking items:
  - **Exani hur up:** open air above you (immovable blockers count), and the tile in front of you one floor up has ground, isn't blocked and isn't a floor change. Not from floor 8 to 7.
  - **Exani hur down:** open air in front of you on your floor, and the tile below that has ground, isn't blocked and isn't a floor change. Not from floor 7 to 8.
  - **Parcels up:** 3 height items on your tile, open air above you (any blocker counts), and the tile in front one floor up has ground, isn't blocked and **has no height item itself**. Not from floor 8.
  - **Parcels down:** open air in front of you, and the tile below it has 3 height items (you throw them down first) and isn't blocked. Not from floor 7.
- **Directions (user, 2026-11-15, corrected):** up only while facing **north or west**, down only while facing **east or south**, with the spell and with parcels. TVP allows all four directions, so this rule comes from the user and not from the TVP source.
- **Kept simple on purpose:** the tile you stand on and the landing tile must be walkable in the router's sense (nothing blocking, also no moveable crate; the spell would ignore those). Walkable is taken to mean parcels can be put there. Landing on a floor change is left out (the server would do it for parcels down, then move you on).
- **The 7.1 map** (2026-11-15, with the direction rule): 4902 climbs up and 4902 drops (each drop is a climb backwards, e.g. up facing north = down facing south). Only 1 works with the spell alone and none with parcels alone. Per floor: 0:14 1:80 2:166 3:289 4:667 5:1475 6:3566 7:2569 8:43 9:101 10:58 11:20 12:41 13:226 14:347 15:142. (Before the direction rule: 5880 each way.)
- **Route panel:** two ticks under the boots of haste: "Exani hur (levitate)" and "3 parcels". Both are **off by default** so existing routes don't change, and they're remembered with the other character settings (`tm-char`). Changing them searches again.
  - With both ticked, the spell is used (it's faster).
  - The panel shows "Exani hur: N casts, 50·N mana" and "Parcels: 3 each time, 3·N in all (they stay behind)". The legs say "2× exani hur" / "1× parcels".
  - Level, magic level and premium aren't checked: TVP has magic level 3 and premium, and the 7.1 values aren't known. The tick is the player's own call.
- **Time (rough guesses, to tune with the user):** one step on the landing tile, as with every floor change, plus 1 s to say the spell or 2 s to put the parcels down (`CLIMB_MS` in `router.js`). Parcels cost no gold in the router; the parcel count is shown instead.
- **On the map:** a climb is a floor change like the others: the up/down arrow on the tile you stand on and a dot where you land.
  - **What you need there (user, 2026-11-15):** an item icon beside the arrow, a **spellbook** for exani hur and a **parcel** for parcels. Both are 7.1 items, so nothing that isn't in the game is drawn. The converter adds both to the sprite sheet and writes their client ids to links.json (`climbIcons`).
  - **Clickable (user):** hovering a route's climb arrow shows the floor it leads to, and clicking goes there, as with stairs. Only the climbs on the shown route are clickable, not all ~12,000 spots.
  - Checked in the browser: 32603,31852,7 → 32589,31846,4 with exani hur is 13 s instead of 1 min 04 s (3 casts, 150 mana); clicking the first arrow goes to floor 6.
- **`?debug=walk`:** a bar on the tile's edge you face, orange for up and blue for down. Solid means the spell works there; an outline means parcels only.
- **"Not connected"** (the walking-area graph) takes climbs into account only when the character has them ticked.

### Minimap (built 2026-11-15, asked for by Ryndean)
- **Where:** at the top of the side panel, where the client has its minimap. It **replaces the compass rose**: dragging the map does the same job, and the arrow keys still pan. The zoom and floor buttons stay under it as before, with the floor and layer lines beside them.
- **What it shows:** like the client's minimap, the map's floor only, each tile one pixel in its automap colour (not the sprites). The converter writes these again as `minimap/<z>/<mx>_<my>.png` (256×256 tiles per image, 1 px per tile, about the same code as the minimap colours that were dropped from the far zoom on 2026-11-12): a tile's colour is the automap colour of the last item in its stack that has one, from the client's 8-bit palette.
- It **follows the map's zoom**: at zoom 32 it has 1 client pixel per tile, the client's own minimap scale, and further out it stops once the whole world fits. Zoomed in it shows sharp squares; shrunk below 1 px per tile it's smoothed. The map's view is a white frame on it.
- It is centred on the map's centre, except near the world's edge, where it stops at the edge and the frame moves off centre instead.
- **Click** on it: the map goes there (same floor, zoom and layers). **Drag** it: the map is pulled along, like dragging the map itself but faster. Hovering shows the position under the mouse.
- **Wheel** on it (Ryndean 2026-12-05: "zooming towards where your cursor is on the minimap, like it does for the visual window"): the map zooms around the spot under the mouse on the minimap, as the wheel does on the map (same speed-up, Ctrl + wheel a floor). Since the minimap follows the map's zoom and centre, that spot stays under the mouse on the minimap too; zoomed all the way out, where the minimap stands still, the map's frame on it shrinks towards the mouse (or grows away from it). The spot can be outside the map's view: then the view moves towards it as it zooms in.
- Size: `MINI_W` × `MINI_H` (158 × 158 client pixels, inside a 1 px inset border); the scale is `MINI_PER_TILE` in `TibiaMap.jsx`.

### Faster routes (built 2026-11-14, user: "path finding is kind of slow")
- **Measured first** (Node benchmark on the real data, level 8, no haste):
  - The slow part was the cheapest route: walking only, and walking routes wind around water and mountains, so the search covers 200k–600k tiles.
  - "No route" searched the whole map twice (locked doors closed, then all open): 6–14 s.
  - Each tile cost about 5 µs, mostly bookkeeping: Maps with large number keys, small arrays, and an estimate that looked at every passage and forcefield for every tile.
- **Ideas considered and dropped:**
  - A quick first path, improved afterwards: the usual way (weighting the estimate ×2, so the search heads straight for the goal) made it 2–4 times *slower*. Islands and winding tunnels lead the straight line into dead ends.
  - Ignoring ground speed behind a checkbox: a tighter estimate only saved 5–20% of the work, and routes would no longer be the fastest. Level and character speed cost nothing in the search: level only decides the Oracle, and speed scales every step equally.
  - A Fastest/Cheapest mode switch before searching: the user preferred showing the fastest first and the cheapest after.
- **What was built** (the routes are exactly the same as before: steps, gold and time, checked on 6 routes):
  - **Fastest first:** the fastest route is shown as soon as it's found. When it costs gold, "Looking for a cheaper way..." shows while the cheapest is searched, and the Fastest/Cheapest buttons appear when a cheaper one exists. A new route request (or Clear route) stops that search: it pauses every 65,536 tiles to let messages in.
  - **Typed arrays:** every tile has a number (its place in walk.bin), and tiles the search uses (walkable, or a link's start or end) have a compact number, so the bookkeeping is in typed arrays reused between searches. Links and locked doors are flagged per tile, so most neighbours need no lookup. Neighbours inside a chunk are found by offset (±1, ±32).
  - **A better estimate:** Manhattan distance instead of Chebyshev (a diagonal step costs 3 straight ones, so walking takes at least the Manhattan distance in steps). It's worked out once per tile per search. For the cheapest route, passages that cost gold are left out of it.
  - **"Not connected" at once:** at load, the map is split into walking areas (all doors open; stairs, holes and forcefields don't join areas), joined one way by floor changes and passages (with their level). A small search over that graph rules out impossible routes before the real search. Locked doors still need the real search (with doors, then all open).
- **Result** (same machine; before: both routes together):

  | Route | Before | Fastest shown | Cheapest too |
  |---|---|---|---|
  | Thais → Carlin | 3.0 s | 20 ms | 0.3 s |
  | Thais → Darashia | 5.8 s | 73 ms | 0.5 s |
  | Fibula → Demona | 7.1 s | 0.3 s | 0.6 s |
  | Thais → Fibula dragons (not connected) | 12.3 s | 1 ms | – |

  - Loading the router (once, on the first route) takes about 0.3 s and 54 MB.
- **Later, if long routes are still too slow:** a network of main routes prepared by the converter (hierarchical path finding).

### Named locations (built 2026-11-13, user)
- **What the user asked:** add searchable locations by right-clicking → "Add location here" and typing a name; more than one name per square; the names are searchable. "Later on we can remove the function to add locations … I just want to use this to mark some locations with new names."
- **Stored in the repo** (`tools/data/custom-places.json`, `[{ n, p }]`), so the names stay when the adding goes. The dev server has a small endpoint for it (`/__custom-places` in vite.config.js: GET the list, POST `{ add }` or `{ remove }`); the file is kept out of Vite's file watching.
- **Right-click menu:**
  - "Add location here" opens a name field in the menu (Enter or Add saves, Escape cancels; up to 60 characters).
  - Each name already on that square shows as "Remove '…'" (for typos).
  - Only when the dev server answers, so on a built site (Ryndean's) the menu doesn't offer it.
- **Search:** the names are "Location" results; picking one flies to the square (a jump, Back returns). New names are searchable at once.
- **The converter** adds them to places.json (kind `custom`), so they're searchable without the dev server too. In development the live list from the dev server replaces those.
- A failed save shows as a line under the search, not over the map.
- Seen in the browser: two names on one square in the Thais temple, both found in the search, both removed again (the file is empty).

### Slice 10b–10c: quest chests on the map (built 2026-11-13)
- **10b, data** (`tools/lib/quests.js`, quests.json `[{ n, v, reward, chests: [{ p, id, items: [[id, count, key?]] }] }]`):
  - The converter's pass over the 7.6 map (for key numbers) also notes every item with an action id 1000–2000: TVP's quest spots (220).
  - **On the 7.1 map** (changed after user feedback): the user pointed out that quest items don't only come from chests ("like the blood herb quest, you click a tree in 7.1").
    - The first rule (the same object on the 7.1 tile, or next to it) found only 69 spots. The 7.1 map often has another object there: a chest where 7.6 has a box, a sycamore for a dead tree, the Paradox Tower rewards lying on a counter.
    - Now: on the spot itself any object that isn't ground or a wall counts; next to it, the same object or any container-like one (chest, box, crate, coffin, dead body, …). That gives 97 spots on the 7.1 map.
  - **The quest:** a spot belongs to a wiki quest when the wiki's reward names items TVP has there (keys by number, "Key 4603"), and the spot is within 200 tiles of the quest's coordinates. The shared placeholder 32356,32171,7 doesn't count; a quest without coordinates needs two items in common.
  - **Contents: only the items the wiki names**, with the wiki's count where it gives one ("30 Burst Arrows", "two …"); bags and backpacks aren't shown.
  - **Result: 55 spots in 31 quests**, e.g. Time Ring Quest (3), Katana Quest (3), Minotaur Hell (4), Demon Helmet (4), Black Knight (2), Blood Herb (1), Alawar's Vault (3).
- **10c, map:**
  - From zoom 16, where their floor is shown (`npcFrame`): each quest spot gets a gold ring (white when its window is open) with the spot's item inside, and the quest's name in gold above each group of its spots (same floor, within 6 tiles).
  - **Quest window** (click a spot; after NPCs and searched monsters, before monsters and doors): the quest name, the version ("Came in 7.1" / "Version unknown"), the position, how many spots, "Found here" (the confirmed items; click for the item window), and the quest's whole reward as TibiaWiki gives it.
  - **Quests are in the search:** picking one jumps to its first spot and opens its window (Back returns).
- Seen in the browser:
  - The Time Ring Quest's three chests at 33038–33040,32171,9 with the label; the middle one holds the time ring.
  - "Blood Herb" in the search flew to the dead tree in the swamp (32769,31968,7), with the blood herb.
- Not yet: the quest chests that are missing from the converted 7.1 map (see the plan).

### Slice 6d: monster search (built 2026-11-13)
- **Monsters are in the search** ("Monster" results): every kind that spawns on the map.
- **Picking one:**
  - Every monster of that kind is drawn **bigger** with a **gold ring**, on **every floor** and at every zoom (also zoomed far out, where other monsters aren't shown). Those on other floors are fainter (55 %).
  - The size is 1.5× the normal monster size, but never smaller than 60 % of the game size, so zoomed far out they don't crowd each other. Counts ("3x") sit at the ring's bottom right.
  - Markers and the split per tile from zoom 64 work as for other monsters (6b).
- **The view fits them all**: centred on their spawns, at the closest zoom (up to 32) where they all fit, ~~on the floor where most of them are~~ **on the surface, floor 7** (user, 2026-11-13: it sometimes went underground). Those on other floors show there, fainter, with their ring. This is a jump, so Back returns.
- **Clicking a searched monster**: on another floor, the map goes there (a jump, zoom at least 32), then opens its monster window; on this floor, just the window. Within a ring counts as a hit; this floor's monsters come first, then the nearest.
- **The search ends** when the search field is cleared or another result is picked.
- Seen in the browser: "Dragon" fitted all dragon spawns at zoom 1 on floor 10 (most dragons are there). Clicking the one between Ab'Dendriel and Edron went to floor 9, where its spawn shares a group with 4 orc leaders, and opened the window.

### Slice 6c: from loot to the seller, and Back (built 2026-11-13)
- **From loot to the seller** came with 6b: a loot item opens its item window (sold by / bought by, best price first). Clicking an NPC there flies to them and opens their window.
- **Back:**
  - Before each **jump**, the map remembers where you are: the exact view (position, floor, zoom, layer cut) and the open windows (NPC, monster, locked door, item).
  - Jumps are: picking a search result (place, NPC, depot, position), an NPC in an item window, and a boat trip in an NPC window. Panning, zooming, clicking things on the map and fitting a route are not jumps.
  - The **Back** button (next to Route above the search) returns to the last place remembered, with its windows. It's greyed out when there's nothing to go back to. Up to 50 places are kept.
  - **The browser's back key does the same** when the map keeps its view in the URL (`syncUrl`):
    - Each jump marks the current history entry (`tmBack`) and adds a new one.
    - Going back to a marked entry restores that place.
    - The hash updates keep that mark (`replaceState` with the current state).
    - The Back button then simply goes back in the browser's history, so both stay in step.
  - Embedded without the URL (Ryndean's site, `syncUrl` off), only the button works, from its own list.
- **Home** (added 2026-11-13, user: "its easy to get lost"):
  - The Home button (next to Back) and the Home key show the whole world: the surface (floor 7) with all layers, centred on the map's bounds, at the closest zoom step where it fits.
  - It's a jump, so Back returns to where you were.
- Seen in the browser: troll spawn → wooden shield (loot) → Willard in Edron (flew there) → Back: the troll spawn again, with the troll and wooden shield windows open.

### Slice 6b: monsters on the map (built 2026-11-13)
- ~~Only on the floor they spawn on~~ → **where their floor is shown** (fixed after user feedback, 2026-11-13), from zoom 16 (`MONSTERS_FROM`), drawn under the doors' keys and the NPCs, at the same scale as NPCs.
  - The user: "Some monsters are missing? I don't see the 2 dragons above Edron, did I say we shouldn't draw monsters that are upstairs?" They spawn on floor 6 (33100,31696 and 33089,31702), on the mountain.
  - The first version drew only the floor being looked at. But on the surface the map draws floors 0–7 together, so 314 spawn points on floors 1–6 were missing.
  - Now the NPCs' rule (`npcFrame`): underground only their own floor; on the surface every surface floor that is drawn (above the layer cut), shifted like that floor. So "only the floor they spawn on" means not through the ground, not hiding upper surface floors.
  - Seen in the browser: both dragons on the mountain above Edron from floor 7 at zoom 16.
  - **Changed back 2026-11-15 (user):** at Darashia's minotaurs it was unclear which floor each monster belongs to, so monsters (not NPCs) now show **only on the floor you are on**, surface too (`monFrame`). Monsters upstairs show when you go up a floor (Ctrl + wheel), or when you search for them (search still shows every floor).
  - Fix (user: "when I go up and down with the stairs it works, with the scroll wheel it does not"): on the surface Ctrl + wheel only moves the layer cut, `z` stays. "The floor you are on" is now the **top floor drawn** (`monsterFloor`): the first floor with map data from the cut down; with all layers (cut 0, zoomed out) the view's own floor. Monsters of an upper layer are drawn shifted like that layer.
- **Markers** (zoom 16–32):
  - Monsters of one kind in one spawn group, within 3 tiles of each other (chained), are one marker. It shows one outfit with "3x" in the client's outlined font (white) at the tile's bottom right, at the spawn point nearest their middle.
  - The count is all of them together (spawn amounts added up).
- **One per tile** from zoom 64 (`MONSTERS_SPLIT`): each spawn point's monsters stand on their own tiles, spread from the centre outwards within the spawn's radius. The first stands on the spawn's home tile, the others in a formation running anti-clockwise around it, starting on its east side (east, north-east, north, …), ring by ring, as the game places them (2026-11-25; before, the order went north, east, south, west).
  - The server picks random tiles in the radius, so this only shows *about* where they are.
  - ~~It doesn't check whether the tile can be walked on (that would need the 7 MB walk data on the page).~~ Since 2026-12-03 (Ryndean: spread out, "monsters stand on things they can't stand on", and with Creatures pop out off they're spread at every zoom, see "Labels and markers" under slice 2c) the formation only uses tiles a monster can stand on: walkable (walk.bin) and not a protection zone (pz.bin, house tiles included) (`spawnSpots`, `World.monsterCanStand`). Those two files load the first time monsters are spread out on screen; until then the spread monsters wait, as tiles that are still loading. A spawn with no such tile in its radius keeps the whole formation (on 7.2 two poison spider spawns on floor 5, 3 monsters). Counted on 7.2: 483 of the 12,274 monsters stood on a tile they can't, now 3.
  - Each monster is hidden on its own under a roof or a floor drawn above it (`covered`), as markers are; before, only the spawn's home tile was checked, so with all layers drawn the rest of the formation could show on top of an upper floor (Ryndean 2026-12-03: a ghoul at 32813,32264,7, a mountain tile, showed on the Plains of Havoc temple's floor 6). The spawn timer goes with the first monster that shows.
- **Floors below, faded (user 2026-11-25: "when you go floors up you dont see the monsters on the main floor"):** on a surface floor above the ground floor, the monsters (markers and one per tile) of the floors between yours and floor 7 are drawn at the faded NPCs' opacity (`NPC_ELSEWHERE_ALPHA`), behind your floor's monsters, at their shifted frame position (`monBelow`). Hidden where a floor drawn above them covers them (`covered`), so not under the floor you stand on or under roofs. Underground unchanged.
- **Monster window** (click a monster; NPCs come first, then monsters, then locked doors, then floor changes):
  - The monster's outfit, HP and XP, and the loot (icon, name, "up to N"). The note "No drop chances: none are known for 7.1" sits under the loot.
  - Clicking a loot item opens its item window (who sells and buys it); the monster window stays open.
  - **A spawn with more than one kind** lists them at the top ("In this spawn": outfit, name, total count; click to switch) plus "All loot in this spawn": every item any of them drops, with the highest max count and who drops it, e.g. "meat (troll, wolf), up to 2".
  - The monsters of the chosen kind in that spawn group (or all of them) get a white frame on the map.
- **Spawn timers (Ryndean, 2026-11-29: "All spawns for monsters have a timer in seconds in the map files but we're not presenting it ... in settings make an option to turn off spawn timer (on by default)"; then "I prefer the spawn timer in seconds"):**
  - The spawn file's `spawntime` (seconds; how long a killed monster takes to come back) is drawn above the monsters as "600s", in the outlined font in light blue (`SPAWN_TIME_COLOR`), placed like an NPC's name.
  - Markers (zoom 16–32): one label per marker. A marker joining spawn points with different times shows the range, "500-750s" (about 120 kind-and-group pairs on each map have more than one time).
  - One per tile (from zoom 64): one label per spawn point, above the top row of its formation, centred on that row (`labelSpot`), so it doesn't cover the spawn's own monsters. The monster search draws the label above the ring.
  - Settings: "Show on the map" -> **Spawn timers**, on by default, kept in the browser (`tm-show-spawn-times`, '0' when turned off). Since 2026-12-03 it sits under **Labels and markers** (see slice 2c).
  - The monster window shows "Spawn time: 600 seconds" (or "500 to 750 seconds") for the chosen kind in that spawn, whatever the setting.
  - Data converted before spawn times were kept has no 8th spawn field: no labels and no window line.
- **NPCs underground** were already only drawn on their own floor (`npcFrame`), so they don't show through the ground on the surface. Nothing to change.
- Seen in the browser near 32463,32242 (Troll 8x + Wolf 3x in one group): "3x" and "5x" markers at zoom 32, the window with both kinds, all loot, and at zoom 64 the 3 wolves and 5 trolls each on a tile.
- Note: at zoom 16–32 the sprites are at their game size, so small monsters (wolves, rats) are easy to miss. Monster search (6d) will draw them bigger.

### Slice 6a: monster data (built 2026-11-13)
- **monsters.json + monsters.png** (`tools/lib/monsters.js`), written by the converter:
  - `kinds`: [{ n name, hp, xp, img [x, y, w, h] in monsters.png, d displacement, loot [[client id, max count]] }]
  - `spawns`: [[x, y, z, kind, amount, radius, group, time]] (time: the spawn file's `spawntime` in seconds, added 2026-11-29)
- **Spawns:** from the 7.1 spawn file (`--spawn`): 3,941 spawn points, 10,103 creatures, 71 kinds. Names are matched to the TVP monster files case-insensitively; all 71 have one.
- **Stats, outfits and loot** come from the TVP monster files (7.6 stand-ins). Outfits are drawn facing south with their colours, as for NPCs; all 71 have one.
- **Loot:** the items and their max count. Two lines of the same item are added up (dragon gold coin 60 + 45 = up to 105).
  - **Drop chances are not read at all**, so they can't show by mistake: the user only wants 7.1 rates, and TibiaWiki has none (see the plan).
  - Loot items get into the sprite atlas for their icons (1,750 items now, was 1,650).
- **Spawn groups:** spawn points on the same floor within 10 tiles of each other, chained, are one group (`spawnGroups`). That gives 2,365 groups; the biggest has 20 spawn points, and 498 groups have more than one kind of monster.
- TibiaWiki checked in the browser (the fetch tool is refused by the site): no drop chances older than 8.2.

### Slice 5d: hover preview and click to change floor (built 2026-11-13)
- **Without a route**, zoomed in to 16 or closer: hovering a floor change on the floor you're looking at shows the floor it leads to around where you land. That covers stairs, ramps, holes, ladders, grates, rope spots and stone piles. ~~Forcefields can go far away, so they're left out.~~ Forcefields have their own hover and click, see below.
  - It uses the same see-through drawing as along a route: full for 3 tiles, fading out to 7, at 80 %.
  - The hovered tile itself stays clear, so you still see the hole or stairs you point at.
  - A floor above that is already drawn (the surface at zoom 16, with its roofs) gets no preview.
- **Clicking it goes to that floor** (the floor buttons' rule: zoomed in, this floor only). An NPC or locked door on the tile comes first, as proposed. The cursor is a pointer over floor changes.
- ~~With a route planned there's no hover preview or click to another floor.~~ **Changed (user, 2026-11-13): also with a route.** The hover preview (see-through and arrow) is drawn on top of the see-through along the route (5c), and a click still goes to that floor. Seen in the browser: on the Thais depot route, hovering the stairs shows floor 6 with the orange up arrow.
- **Forcefields too (user, 2026-11-13: "teleporters should also be clickable to go to their location"):**
  - Hovering a magic forcefield draws a purple ring on it. When it leads somewhere on the same floor that's in view, a dashed line goes to a second ring there. There's no see-through preview, because the destination is often far away.
  - Clicking it flies to where it leads, at the same zoom. It's a jump, so Back returns.
  - The route planner already used forcefields since slice 4 (26 on 7.1, Rookgaard ones left out); they show as purple on the route.
- **Code:**
  - The see-through drawing is now one function for a floor in a band (`seeBand`), used by `seeThrough` (route) and `seePreview` (hover).
  - The World loads only links.json (160 KB) for this (`loadLinks`, `floorChangeAt`), when the map has loaded; `loadWalk` (debug view) reuses it.
- Seen in the browser: hovering the hole at 33309,31996,7 showed floor 8 with its stairs around the hole, and clicking it went to floor 8.
- **Up and down arrows** (user, 2026-11-13: "to show if you're going up or down it should show a small up or down arrow on the ladder or hole"):
  - The hovered floor change gets an arrow: orange pointing up, blue pointing down, with a black outline, about 0.6 of a tile (at least 12 px).
  - On a planned route, each floor change gets the same arrow (0.5 of a tile) instead of the big dot, at that floor's visibility (5b). Forcefields and boats on the same floor keep their dots.
  - Seen in the browser: a blue down arrow on the hole at 33309,31996,7; on the Thais depot route an orange up arrow on the stairs and a fainter blue down arrow on floor 6.

### Slice 5c: see-through along the route (built 2026-11-13, an experiment to tune with the user)
- **Where the route is on another floor up to 2 floors away** (above or below), that floor is drawn over the current one in a band along the path. So the floor you're on looks see-through there.
- **The band:** fully see-through within 3 tiles of the path (`SEE_BAND`), then fading from 40 % to nothing at 7 tiles (`SEE_EDGE`, `SEE_FADE`). The distance is measured round (Euclidean), per tile, and smoothed between tiles.
- **How strong:** 80 % for the next floor, 50 % for the one after (`SEE_FLOOR_ALPHA`); the farther floor is drawn first.
- **Floors above** that are already drawn (the surface with its upper floors, below the layer cut) are skipped. Seen from the surface, floors 0–7 are shifted one tile up-left per floor, as the map draws them.
- **Only with the game sprites** (zoom 16 and closer). Each floor is drawn from its own cached chunk pictures into a scratch canvas, cut to the band with a mask of one pixel per tile (scaled up smoothly), then laid over the map. The route lines are drawn on top as before.
- Seen in the browser on Thais → Kazordoon: at 33310,31997 the cave of floor 8 shows through the grass around the hole; on floor 10 near 32622,31935 the corridors of floors 9 and 11 along the route show as a faint band.
- **Changed after user feedback (2026-11-13): the path on the floor you're looking at always comes first.**
  - The user: "the main path on the main layer should always be the most visible … the layer underneath shows over, which is fine when you're a bit away from the path but … it's more confusing than it was."
  - Now nothing shows through around the route on the current floor: clear within 1 tile of it (`SEE_CLEAR`), back to the full band at 3 tiles (`SEE_CLEAR_EDGE`). The band is multiplied by (1 − that).
  - Seen on floor 10 near 32622,31935: the holes on the path show as holes again (before, the floor 9/11 stairs drawn over them hid them), and the corridors of the other floors still show further from the path.
- **Changed after user feedback (2026-11-13): only the way ahead.**
  - The user: "we know a 'to' and 'from' … you only see the layers of the direction ahead of you."
  - A stretch of the route on another floor now only shows through when the route has already been on the floor you're looking at before it. You see where you're going, not where you came from.
  - Example, Thais → Kazordoon going down at 33310,31997: from floor 9 you see 10 and 11 ahead, no longer 8 behind.
  - ~~If the route visits a floor twice, everything after the first visit counts as ahead.~~
  - **Only 2 floor changes ahead** (user, 2026-11-13: "if a path goes down 1 and down 1 again, then up 1 again, it shouldn't show that path yet … otherwise there's too much information on the screen").
    - From where the route leaves the floor you're looking at, only the stretches up to the 2nd floor change show through (`SEE_CHANGES`). The 3rd change and beyond wait until you're further along.
    - Each time the route is back on your floor, the count starts again.
    - Boats and forcefields on the same floor don't count as a change.
  - ~~The route lines on other floors (5b) are unchanged; this is only the see-through.~~
  - **The route lines follow the same rule (user, 2026-11-15):** "when I go from Fibula to Demona and go down the Demona hole, I still see the path behind me on the surface layer". Now lines, arrows, dots and boat arcs on other floors only show when they're ahead (`routeAhead`, shared with the see-through), within 2 floor changes. The start dot behind you goes too; the end dot always shows (as far as `routeAlpha` allows). When the route never touches the floor you're looking at, all of it shows as before, so it doesn't vanish.
- **The surface route always shows (user, 2026-11-15):** on the surface or a floor above it, the route on every floor 0–7 shows. On the floor you're on it's the solid line; on the other surface floors it's dashed, at `ROUTE_SURFACE_ALPHA` 0.8, behind you too. Underground parts still don't show from up there, and underground nothing changes (only your own floor).
  - **Fainter other floors (user, 2026-11-23, Steel Helmet quest):** "the lines are very confusing… the dotted lines for paths on other layers need to be a little more vague and a slightly different color", so overlapping dashes don't read as solid lines. Other-floor lines (the route and the quest legs) are now sparse short dots (`ROUTE_OTHER_DASH` 1.5/6 px), thinner (`ROUTE_OTHER_WIDTH` 1.5 px), pale gold `#e8dca0` (`ROUTE_OTHER_COLOR`) instead of `#ffd700`, and `ROUTE_SURFACE_ALPHA` went from 0.8 to 0.55. The quest legs on other surface floors were solid lines before; now they're dotted too.
- **Switched off (user, 2026-11-15, experiment):** after the fix above the band was still seen on the floor above at Demona; the user: "maybe that feature is just not worth it, try it without seeing the path on the next layer". `ROUTE_OTHER_FLOORS = false`: no see-through band, and the route (lines, dots, arrows, arcs, end dot) only on the floor you're looking at. Hover preview (5d) stays. Set it to `true` to bring 5b + 5c back. **Kept** (user, 2026-11-15: "I honestly think this is better").
- **To tune with the user:** the band width, the fade, the clear zone and the strength per floor (all constants at the top of `seeThrough` in TibiaMap.jsx).

### Slice 5b: route lines on other floors (built 2026-11-13)
- **How visible the route is on floor z when looking at floor vz** (`routeAlpha`):
  - On this floor: full, solid line.
  - Looking at the surface, the other surface floors (0–7): 55 % dashes, as before.
  - Underground floors, and anything seen from underground: up to 2 floors away, 55 % and 30 % dashes; further away it's not drawn. From floor 7 you see floors 8 and 9 of the route; from floor 11, floors 9, 10, 12 and 13.
- The floor-change dots, the dashed "use" lines and the boat arcs follow the same rule (an arc takes the more visible of its two ends).
- Seen in the browser on Thais → Kazordoon, where the route goes down floor by floor (8–15) near 33310,31997. The stairs and holes there are stacked on top of each other, so nearby floors' dashes lie close together. 5c (see-through along the route) should make that clearer.

### Slice 5a: the step onto floor changes (built 2026-11-13)
- **The router keeps the floor change's own tile in the path**, as an entry without time of its own. The time is still counted on the landing entry, so run times don't change (Thais temple → depot: 67 steps, 24 s, as before).
  - `onto`: stairs, ramps, holes and forcefields, which you step onto.
  - `use`: ladders, grates, rope spots and stone piles, used from the tile next to them. Left out when you already stand on it.
- **Straight into a hole when it's just as fast (user 2026-12-02: "always wants to go into a hole from the square north west of the hole"):** stepping onto stairs or a hole diagonally takes no longer than straight (TVP creature.cpp: the x3 is only for a diagonal on the same floor), so ties went to whichever side the search met first, often the north-west. The search now adds 1 ms to a diagonal step onto a floor change (not to the times shown), so the straight way wins a tie. Tested on 30 holes on 7.2 from 3 tiles away on each side: the diagonals left are where a wall makes the straight way a step longer.
- **On the map:**
  - The yellow line goes onto the stairs or hole, so you can see which one to take.
  - A used ladder or rope spot gets a short dashed line from where you stand.
  - The floor-change dot (orange up, blue down, purple forcefield) sits on the stairs, hole or ladder itself.
- The step counts and the legs in the panel don't count these entries (they're part of the move to the other floor).
- Seen in the browser: the Thais depot stairs.
- Found on the way, not changed: from the Thais temple the route goes up the depot stairs and straight back down to get past them (two steps, a real way in the map data).

### Slice 4c–4e: locked doors and keys (built 2026-11-13)
- **4c, data** (`tools/lib/doors.js`, doors.json `[[x, y, z, door id, open door id, key number, key id]]`, client ids):
  - The converter reads all item attributes (TVP item.h: action id 4, key number 23, keyhole 24, …) and looks inside containers too, for keys in chests.
  - Keys on the 7.1 map carry their number as an **action id**; on the 7.6 map as a key number. Both are read.
  - Result: 309 locked doors; key number known for 101 (4 from 7.1, 97 from the 7.6 map at the same spot), 65 different keys.
  - Only 28 of those doors have a key of known look (a key with that number lies on a map). The rest, and doors with no number, show a **copper key**.
  - Reading the 7.6 map for this takes about 2 s.
- **4d, map:**
  - The key's icon is drawn on each locked door from zoom 16, at 0.8 of a tile (faint when the number is unknown). Note: key sprites are small, so the icon is easy to miss.
  - Clicking a door opens a "Locked door" window: the key's icon, name and number ("Key unknown" without one), the position, Unlock/Lock, and the "Open all locked doors" tick. The tick is also in the route panel.
  - **A key opens every door with its number:** unlocking a door with a known number unlocks all doors with that key (the button says how many). A door without a number is unlocked on its own.
  - An unlocked door is drawn as the open door (server id + 2), with the key still on it; all chunk pictures are drawn again (rare).
  - The state (`{ all, open: ['k25', 'p32100,31569,9', …] }`) is remembered in this browser (`tm-doors`).
- **4e, routes:**
  - Locked doors block unless unlocked or all opened. Unlocking, locking or the tick searches the route again **without moving the view**; a level change across 8 does the same now.
  - When there's no route, the search runs again with all doors open. If that finds one, the panel says which locked doors are in the way ("key 25", or "a door at x, y, z (key unknown)").
- Tested in Node and in the browser: Thais temple → the room behind the key-25 door (32357,32195,7) has no route while locked ("key 25" in the way), a 59-step route once unlocked, and the door is drawn open.
- **Fixed on the way:** stopping the dev server's background task only stopped `npx`, and the old Vite kept port 5180 (the new one moved to 5181 and doors.json wasn't served). The server is now started with `--strictPort`, and the old node process stopped by port.

### Slice 4b: routes with passages (built 2026-11-13)
- **Forcefields:** stepping onto one is one step on the forcefield's own ground (diagonal ×3 as usual), and then you're at its destination.
- **NPC passages:** you can take one from any tile within 3 of the NPC on its floor (TVP npcbehavior.cpp, `areInRange<3, 3>`). It takes 2 s for talking, then you're at the destination, and it costs its price. The Oracle only counts when the level in the panel is 8 or higher. The route is searched again when the level crosses 8.
- **No way back to Rookgaard:** the converter drops any teleport or passage that goes from the mainland into Rookgaard (the box x 31900–32255, y 32000–32300, every floor).
  - Found while testing: a GM forcefield 6 tiles from the Thais temple (32366,32235,7) goes to Rookgaard. With doors counted as open, every route went Thais → Rookgaard → the Oracle for free.
  - Because nothing leads to Rookgaard any more, the Oracle can only be reached from Rookgaard.
- **Two routes:** the fastest, and the cheapest (least gold, then fastest; gold counts 10⁹ ms per gp in the search).
  - The cheapest is only searched when the fastest costs gold, and shown only when it is cheaper.
  - The panel has two buttons (name, time, gold) to switch between them; the fastest is shown first.
- **Estimate with jumps:** a passage or forcefield can cover any distance, so the straight-line estimate alone would over-estimate. The estimate is the smaller of:
  - walking straight to the goal;
  - walking to the nearest jump (counting the talk range), then walking from the jump destination closest to the goal.

  This never over-estimates, so the routes are still the best ones.
- **Panel:** the total time (bold), the gold, the haste casts, and the route in legs: "Walk 64 steps, 2 floor changes (22 s)", "**Captain Greyhound**: to Thais, 110 gp", and so on.
- **On the map:** a passage is a dashed light-blue arc from where you talk to the NPC to where you arrive (curving to the right of the direction of travel). Forcefields get purple dots; floor changes keep their orange and blue dots.
- Tested in Node (level 50, speed 318):

  | Route | Fastest | Cheapest | Search |
  |---|---|---|---|
  | Thais → Carlin | 0:55, Captain Bluebear 110 gp | 7:39, walking | 2.5 s |
  | Thais → Edron | 1:04, Captain Bluebear 160 gp | 7:18, walk to Venore + Captain Fearless 40 gp | 4.2 s |
  | Thais → Venore | 0:45, 170 gp | 6:25, walking | 1.8 s |
  | Carlin → Thais depot | 0:44, Captain Greyhound 110 gp | 7:44, walking | 2.3 s |
  | Rookgaard → Thais, level 1 / 8 | not connected / 0:16 through the Oracle | – | |

  Almost all of the search time is the cheapest route: it walks through 200,000–500,000 tiles, and the estimate checks all 73 jumps for each one. Seen in the browser too (Thais → Edron, both routes and the arc).

### Slice 4a: passage data (built 2026-11-13)
- **Forcefields:** the converter now reads the map's item attributes for text (6, 7) and the teleport destination (8).
  - 64 items have one: 27 become `teleport` links (stepped onto, like stairs), and 37 go to 0,0,0 and are left out (the converter lists them).
- **Passages** are a separate list in links.json, `passages: [[NPC, destination, price, min level, NPC x,y,z, to x,y,z]]`, because they carry a price and a level.
  - That's 47 in all: boats and carpets from 16 NPCs (their trips to places not on the 7.1 map are left out), plus the Oracle's 4 one-way trips (level 8, free).
  - Prices are the normal ones; the quest lines are still ignored (see above).
- **The Oracle** has its own small parser (`parseOracle`): the town comes from a Data value on topic 1, and the "yes" on topic 3 with that Data teleports. The level comes from its greeting (`Level>=8`).
- **Debug view** (`?debug=walk`):
  - Teleport tiles are purple ("T", with an arrow when the floor changes).
  - Teleports and passages are drawn as a line to where they go: purple for teleports, green for passages, dashed when the other end is on another floor, with a dot at the arrival.
  - Next to the NPC there's a label per trip (destination, price, level).
- The router skips teleport links until 4b.

### Slice 3c: run times (built 2026-11-13)
- **Speed** (TVP source, checked): base = 70 + (level − 1).
  - Haste adds floor(base · 30 / 100); strong haste adds floor(base · 70 / 100).
  - Boots of haste add 20 (movement.cpp changeSpeed → +40 in the shown speed).
  - Speed = 2 · (base + extra) + 80, e.g. level 50 = 318.
- **Step time** (creature.cpp onCreatureMove, checked): the ground of the tile stepped **onto**, 50 · ceil(1000 · ground / speed / 50) ms in the server's integer maths; diagonal ×3. Grass (150) at speed 318: 500 ms, 1500 ms diagonal.
  - Note: the server takes the ground speed from items.otb/xml, the converter from the dat's GROUND value. These are assumed to be the same; to verify.
- **Floor changes** are one move to the new floor: one step time on the landing tile, never ×3, because the floor changes.
  - Stairs, ramps and holes, and ladders, grates and rope spots (used from the tile or a neighbour), all work this way.
  - A loose stone pile is two steps: dig, step into the hole, land below.
  - This replaces the rough fixed times from 3b.
- **Each tile on the path keeps its ground speed** (`[x,y,z, how, ground, ground2]`), so `routeTime(path, speed)` works out the time again straight away when the settings change, without searching again. The search itself uses the speed at the time it's started.
- **Haste** (TVP spells; the user's choice: always on): Haste 60 s, 60 mana (magic level 4, every vocation); Strong haste 42.5 s, 100 mana (magic level 8, sorcerers and druids). Casts = ceil(time / duration), shown with the mana.
- **Route panel:** level (1–999), haste (none / Haste / Strong haste), "Boots of haste", speed shown. The time is in bold; the haste line shows casts and mana.
  - The settings are remembered in this browser (localStorage, `tm-char`). Without storage it still works, just not remembered.
  - **Default (user, 2026-11-13): level 8, no haste, no boots of haste** (was level 50; `CHAR_DEFAULT`). Saved settings still win: a browser that already saved others keeps them until they're changed.
  - **Layout (user, 2026-11-13):** level and haste on their own rows, the level box 64 px wide, so its up/down arrows fit (they didn't next to the haste list).
- Tested (Thais → Carlin, 1077 steps):

  | Character | Speed | Time | Haste |
  |---|---|---|---|
  | Level 50 | 318 | 7:39 | – |
  | + haste | 388 | 6:19 | 7 casts, 420 mana |
  | + boots of haste | 428 | 5:44 | 6 casts, 360 mana |
  | Level 100 | 558 | 4:31 | 5 casts |
  | Level 100, strong haste, BoH | 694 | 3:52 | 6 casts, 600 mana |

- **Fixed: the map could crash while loading** (very likely the user's "everything is grey").
  - Cause: React runs the loading effect twice in development, and a dataUrl change does the same. The first World set "ready", then a second, half-loaded World took its place. Any re-render (moving the mouse) then read its missing floor list, and the whole component disappeared.
  - Fix: "ready" is reset when a World starts loading and only set by the World still in use; the panel only gets the world once it's ready.

### Slice 3b: route (built 2026-11-12)
- **Route finder** (`src/map/engine/router.js`): A* in a **web worker**.
  - The worker is built from a function's source (Blob URL), not `new URL(..., import.meta.url)`, so it works the same with Vite and on Ryndean's webpack site, with no extra package.
  - It loads walk.bin, links.json and map.json itself (~7 MB raw, mostly zeros), on the first route.
- **Moves:**
  - **Walking:** 8 neighbours that can be walked on. Step time on the tile stepped onto is ceil50(1000 · ground speed / speed); a diagonal costs ×3.
  - **Step links** (stairs, ramps, holes): stepping onto one moves you to its destination.
  - **Use links** are used from the tile itself or one of its 8 neighbours, with fixed extra times: ladder and grate 600 ms, rope 1000 ms, dig 1600 ms. These are rough figures, to check in 3c.
  - **Estimate:** Chebyshev distance × the step time on the fastest ground (90), so it never over-estimates.
  - At most 4 million tiles are searched.
- **Start / destination on a tile you can't stand on** (a depot locker, an NPC behind its counter) moves to the nearest walkable tile within 3 on that floor.
- Tested in Node: Thais temple → Thais depot 68 steps; Thais → Carlin 1079 steps (4 floor changes, ~0.6 s to find); into the Thais sewers by a grate. Thais → Edron and Thais → Rookgaard are "not connected by walking" (boats come in slice 4).
- **Ways to set it (all three, as the user chose):**
  - **Right-click** on the map: a client-style menu at the mouse with "Route from here", "Route to here", and "Clear route" when there is one. It uses the tile under the mouse on the floor you're on.
  - A **Route** button by the search opens the **route panel**, with From / To fields using the same search (towns, places, depots, NPCs, positions; no items), plus **Swap** and **Show** (fit the whole route).
  - **Route opens with a destination** (user 2026-12-05: people search a place like Hellgate, or move the map there, then open Route to plan from where they are): when From, stops and To are all empty, Route fills **To** with the last searched place (town, place, depot, location, house, NPC, position; not items, monsters or quests) if it is still on screen, else with the tile in the middle of the visible map (right of the quest panel; the seen tile, as with right-click) when zoomed in to 16 or more. Zoomed further out, or with anything already filled in, it just opens.
  - **A quest as From, To or a stop** (user 2026-12-06: picking Double Hero Quest as To did nothing): a quest result is its reward chest on this map version (`world.questChests()`, the gold ring on the map). Quests without a chest here, and other results without a spot, are left out of the field's list.
  - **"Route here"** in the NPC window sets that NPC as the destination.
- **On the map:**
  - The route is a yellow line with a dark edge on this floor, faint yellow dashes on other floors. Surface floors are shifted like the client draws them.
  - Dots: green start, red end; orange/blue where you go up/down (a big dot where you change floor, a small one where you arrive).
  - When a route is found, the map flies to show all of it (the closest zoom where it fits, up to 64), on the floor it starts on.
- **Panel:** steps, floor changes, and a first time estimate "(level 50, no haste)". The real character settings come in 3c.

### Slice 3a: walk data (built 2026-11-12)
- **Converter** (`tools/lib/walk.js`) writes `walk.bin` and `links.json`.
  - `walk.bin` has one byte per tile, in map.json chunk order: 0 = can't walk, otherwise ground speed ÷ 2. It's 7.2 MB raw, mostly zeros, so it compresses well.
  - `links.json` holds the floor changes: `[x,y,z, tx,ty,tz, kind]`.
- **Walkable:** a ground item (the dat's GROUND speed; 0 counts as 100) and nothing with items.otb flag 1 ("block solid"). All door ids from global.lua (78) count as open, as the user chose.
- **Houses are never walked through** (2026-12-08, user: Thais → dragons at 32354,32086,10 went through the Dark Mansion at 32395,32155,7, "only the people owning that building can use that route"). House tiles (OTBM HOUSETILE nodes) are 0 in `walk.bin`, floor changes that start or end on one are dropped from `links.json`, and exani hur / parcels can't land on one. The map's other uses of house tiles (Players in houses spots, pz.bin) are unchanged. An editor's "Make walkable" still opens a single tile. Checked: that route went from 263 tiles through the house to 360 tiles around it (7.2), and from 263 to 345 tiles on 7.1.
- **Floor changes**, as the TVP server does them:
  - **step** (stairs, ramps, holes; items.xml `floorchange`): up = z−1 shifted one tile in the stairs' direction. Down = the tile below, shifted by that tile's own direction (north +y, south −y, east −x, west +x).
  - **ladder** (1386, 3678) and **rope** (ropeSpots 384, 418): one floor up, on the tile south of the spot. If that's not walkable, the first walkable of N, E, W, W, SW, SE, NW, NE (Position:moveUpstairs).
  - **grate** (430): the tile straight below.
  - **dig** (holes 468, 481, 483, loose stone piles): like a hole (down).
  - **well** (added 2026-11-13, user: "the well in fibula is also something that's clickable to go down"): a draw well (an item named "… well") with a ladder straight below it goes down to that ladder's tile, used from the well or next to it, like a grate. TVP has no script for wells, so wells without a ladder below stay plain decoration. On 7.1 that's the Fibula well (32172,32439,7 → floor 8). New kinds go at the end of `LINK_KINDS`, because links.json stores the index.
- **Scripted floor changes** (added 2026-11-13, user: the Demona hole "should also be routable"):
  - Some holes are opened by a lever script, so the map only shows plain floor there.
  - They're listed by hand in `tools/data/scripted-links.json` (`from`, `to`, `kind`, `note`), and the converter adds them to links.json. They then work like any other floor change: hover preview, click, routes.
  - **Demona entrance:** 32483,31633,9 → 32483,31633,10. The lever is at 32528,31724,10, about 90 squares away and one floor down. In TVP's script the hole stays open once pulled (pulling again only moves the lever), so it counts as always open.
  - **Banshee Quest blue flame (user 2026-11-29: "The flame brings you to a room, can you make it go to that room"):** the flame at 32278,31903,13 (item 1397, aid 3098, its own destination 0,0,0) sends you the first time into the small seal room at 32266,31849,15 (TVP banshee_quest_ghost_seal.lua; after that it burns you and puts you back). Added as a teleport here; the room's forcefield leads back to the flame room. Only on 7.2 (the 7.1 map has no such room). The guide's step "Everyone goes through the blue flame" moved into that room (32266,31849,15), so the route from the pick hole goes down, through the flame and in, and the next part leaves through the room's forcefield. The step before it (the pick hole, 32266,31892,12) had been moved there by an editor the same day. `tools/dump-tile.js <otbm> x,y,z` prints a tile's items and action ids (how these were found).
  - **Other lever spots in TVP**, not added yet: the Thais lighthouse entrance (32225,32276,8), the Kazordoon ladder lever (32605,31902,4), Port Hope's dworc hole (not on 7.1), the McRonald pig pen (32400,32239–41,6).
- **7.1 result:** 791,795 walkable tiles; ground speeds 90–200. Links: step 2920, ladder 1195, grate 76, rope 546, dig 108. 2 links have no destination tile and are left out.
- **Debug view** `?debug=walk` (zoom 16+, the floor you're on): red = a tile that exists but can't be walked on; a blue ↓ / orange ↑ square with the kind's letter (S step, L ladder, G grate, R rope, D dig) = a floor change. Checked in Thais (streets, houses, stairs, grates) and on floor 8 below Thais (tunnels, ladders).
- The walk data loads only in debug mode for now; the router (3b) will load it in a web worker.

### Slice 2c: town names (built 2026-11-12)
- **Town names over the zoomed-out map**, below zoom 16; gone once the sprites show.
  - Centred on the temple, white, in the client's outlined font at 2 client pixels per font pixel (whole screen pixels), drawn over everything.
  - Only real towns are labelled; the internal places stay search-only.
  - **"Isle of Solitude" is now a place, not a town:** it's the GM island, not a player town. REAL_TOWNS is now 12 towns.
  - A name that would overlap one already drawn is skipped (e.g. Vega next to Senja on the world view) and shows again when zoomed in.
- Tested: the world view at 0.5 (11 names, no overlap) and Thais at 4.
- **Labels and markers (asked for by a player through Ryndean, 2026-12-03, for cinematic recordings of the map: show or hide town names and NPC names; with the spawn timers, "a main checkbox and sub check boxes"; then Ryndean: "The labels of shops as well as spawn amounts should be hidden as well. Could have their own checkboxes among the sub boxes", and for NPCs "an option to NOT have them pop out when you're zoomed out or on another floor so you can do cinematic recordings of the world as it would be seen above"; "If shop labels are unchecked so should the character of the shop be"; "Yes creatures should be included in the pop out toggle"):**
  - Settings, "Show on the map": **Labels and markers**, with **Town names**, **NPC names**, **Creatures pop out**, **Shops**, **Spawn amounts**, **Spawn timers**, **Quest hints** and **Door keys** indented under it. All on by default, each kept in the browser (`tm-show-labels`, `tm-show-town-names`, `tm-show-npc-names`, `tm-creatures-pop-out`, `tm-show-shops`, `tm-show-spawn-amounts`, `tm-show-spawn-times`, `tm-show-quest-hints`, `tm-show-door-keys`; '0' when turned off, `keptOn`).
  - Folding (user 2026-12-03): the settings under **Labels and markers** fold open and closed with a small raised button (▸ / ▾, 14px so the direction is easy to see, user 2026-12-03) at the right end of its row. Closed by default, each time the page loads; not kept in the browser. Folding only hides the ticks, it doesn't change what's drawn.
  - Turning the switch off turns them all off and keeps their ticks (shown greyed): one click gives the world as the game shows it, one click brings back your choice. Each is on when the switch and its own tick both are.
  - What each one does:
    - Town names: the zoomed-out town names, where and how they were.
    - NPC names: the outfits stay; a click where the name was no longer opens the NPC.
    - **Creatures pop out** (on: as before). Off: NPCs and monsters only as the game would show them. Clicks follow what's drawn. The monster search's gold rings are left as they are.
      - NPCs (`npcShownFrame`): from `SPRITES_FROM` like the monsters (none over the zoomed-out overview), at their real size (`npcRect` with k 0: no `OUTFIT_MIN` floor), only on floors that are drawn and not under a roof or a floor above (`covered`), and none of the faded NPCs of other floors in a one-floor view.
      - Monsters (`visibleMonsters`): each on its own tile at every zoom, as from `MONSTERS_SPLIT` (no marker standing for several, so no "3x"), at their real size (at zoom 16 and 24 the markers were drawn at `OUTFIT_MIN`, 1.5 times their size at 16), and the ones on the floors below that no floor covers aren't faded.
    - Shops: the owner, the gold name, star and rating, and the click that opens the shop.
    - Spawn amounts: the "3x" on monster markers, also in the monster search's rings.
    - Spawn timers: as before.
    - **Quest hints** (Ryndean, 2026-12-04: "quest hints and keys on doors that are locked or require a key" could be toggled too): the pressure plates' and levers' gold rings, the dashed rings on what they open, the arrows with a star where a plate makes a way (also the star on the hovered one), the plate box on hover (slices 18 and 20), and the picks on hidden mud holes. The holes and the ways still work as floor changes (hover arrow, click). The quest guide's own steps and route only show with a quest open, so they aren't under it.
    - **Door keys** (same request): the keys over locked doors and the selected door's frame, and the click that opens the door window (as Shops: what isn't drawn can't be clicked). Doors are still drawn open or closed as unlocked.
  - "Players in houses" keeps its own setting (outfits and names together), outside the switch. With it on, a shop owner is still drawn once: `isShopOwner` leaves them out of the house renters (checked 2026-12-03 on Heart's shop, whose renter in the table is Heart Healer).
  - Tested on 7.2: Thais at zoom 16 with Creatures pop out on (NPCs over the roofs, e.g. Quentin on the temple) and off (only the NPCs in the streets, at real size); zoom 4 off: no NPCs; near 32463,32242 at zoom 32, on: a wolf "3x" and a troll "5x" marker, off: 3 wolves and 5 trolls each on a tile (also at zoom 16); Heart's shop with Shops off: no owner, no label (the NPC Gamel next door stays); the "5x" on the trolls with Spawn amounts on and off; Plains of Havoc at 32813,32264 at zoom 24 (off) and 64: the spawn's two ghouls beside the temple (32812,32264 and 32812,32263), none on the mountain under its floor 6 (slice 6b, `spawnSpots`).

### Slice 2b: search (built 2026-11-12)
- **Converter → `places.json`** (`{ n, k: town | place | depot, p }`):
  - **Towns** from the map's town list (OTBM TOWNS), at their temple, only where the temple tile exists: 43 of 47 (Ankrahmun and others aren't on the 7.1 map). Since 2026-12-06 the 7.1 town list is 7.2's (slice 2 plan, Towns): 9 of 9, the 8 towns plus Isle of Solitude, as on 7.2. NPCs in Fibula, Senja, Folda and Vega now count for the nearest of those towns (`townOf`, the Town window).
  - REAL_TOWNS (Rookgaard, Thais, Carlin, Kazordoon, Ab'Dendriel, Edron, Darashia, Venore, Fibula, Senja, Folda, Vega, Isle of Solitude) are `town`. The other 30 internal names are `place` (the user wanted them included).
  - **Depots:** found by their lockers (items.xml "locker", 218 on the map). Lockers within 16 tiles of each other on any floor are one depot, since depots span floors (Thais 5–8, Ab'Dendriel 3–8). It's placed on its floor closest to 7 (where you walk in), on the locker nearest the middle there. Named after the nearest **real** town; at first "HellsGate" claimed the Ab'Dendriel depot. Result: 8 depots (Ab'Dendriel, Carlin, Kazordoon, Thais, Edron, Venore ×2, Darashia).
- **Search field** in the side panel replaces "Go to position". It searches places, depots, NPCs, the items NPCs trade, and coordinates.
  - **Ranking:** names starting with the text, then a word starting with it, then containing it; shorter names first; at most 12 results.
  - **Keys:** arrow keys and Enter, or a click; Esc closes the list. Enter with nothing highlighted takes the first result.
- **Picking a result flies the map there** (eased pan, 250–1000 ms by distance). Dragging or zooming stops the flight.
  - **Town / place:** an overview with roofs (zoom 16) from the temple, on the surface unless it's underground.
  - **Depot:** its floor, this floor only, zoom 64 or closer.
  - **NPC:** its floor, this floor only, and its window opens.
  - **Position:** that tile.
  - **Item:** opens the **item window**: icon, "Sold by" (cheapest first) and "Bought by" (best price first), each NPC with its nearest real town; clicking one flies there and opens the NPC.
- Travel buttons in the NPC window fly too.
- **Scrollbars like the house planner (user, 2026-11-12: "the scrollbar is not nice").** The NPC/item window and the search results use the client's 12 px scrollbar: stone track, bevelled thumb, arrow buttons from gui.png: raised (-232/-244, -64), pressed only while held down (-234/-246, -122). (User 2026-11-25: we always showed the darker pressed ones.) It's the same CSS as the planner with `tm-` names; Firefox gets a thin dark bar.
- **Checkboxes and Settings like the client options windows (user, 2026-11-25, with a screenshot of General Options):** every checkbox (quest steps, route panel, door window, Settings, editor ticks) is the client's dark sunken 12 px box from gui.png (empty -308,-96; ticked -308,-108) instead of the browser's white one; the quest list keeps its green ✓ Done mark (user: "I preferred the green ticks in front of the quests, but in the steps list, this is better"). Settings: plain stone body (not the darkened window body), each option in a sunken frame, title centred, no ×, an Ok button under a groove (Escape and clicking outside still close it).
- **No colour swatch in Settings (user, 2026-11-25: "I dont like the pink icon in the menu with refreshable tiles, remove it"):** "Refresh tiles" is plain text; the tint on the map is unchanged.
- **Dotted line between step markers (user, 2026-11-25: "a vague dotted line going from image to image with the steps starting at the first ending at the last ... more like navigational steps on a path"):** under the markers of the shown segment, a faint gold dashed line (2 px, dash 3/5, 45% alpha; 20% from a done step) from each marker to the next, straight; skipped where either marker isn't shown on the current floor view.
- Tested: "plate" → plate armor (sold by Kroox, Kazordoon 1200 gp; bought by Willard, Yanni, Turvy, Sam, Shanar 400 gp …); Willard flies to Edron floor 6 with his window; venore / thais dep / al d / coordinates / mists.

### Slice 2a: NPCs on the map (built 2026-11-12)
- **User (2026-11-12): use the 7.6 files for whatever we don't have in 7.1 yet.** Positions are 7.1 (`Tibia71-spawn.xml`). Names, outfits, trade and travel come from the TVP 7.6 NPC files.
- **Converter** (`tools/lib/npcs.js`, `--spawn`): 265 NPCs, 108 traders, 16 with travel.
  - **Travel to places not on the 7.1 map is left out** and logged: Port Hope and Ankrahmun, from Captain Seahorse, Captain Fearless, Captain Bluebear and Petros.
  - **Trade lines:** `"sell",…` = the NPC buys from you; otherwise the NPC sells to you. Price per piece; packs (Amount other than 1 or %1, e.g. sixpacks of worms) are skipped. `Data=` is the fluid type (e.g. "vial of oil").
  - **Travel:** a keyword with `Price=` and `Topic=N`, whose `Topic=N,"yes"` line has `Teleport(x,y,z)`.
  - **Outfits** are pre-coloured in the converter, using the client's 133-colour palette and the outfit's colour mask, facing the spawn direction, standing frame. They go into `npcs.png`; a `typeex` look uses the item's sprite.
  - `items.json` now has item names (`n`) and fluid names; traded items are added to the sprite atlas for their icons.
- **On the map:**
  - **Zoom 32 and closer:** NPCs are drawn on their tiles, after the tile's items like the client draws creatures, so walls south and east of them overlap as in the game. They come off with their floor's layer.
  - **Zoomed out (below 32):** small yellow markers with a black border (white when selected). Floors 0–7 are shifted like the client draws them; underground, only that floor's NPCs.
  - The selected NPC gets a thin white frame around its tile.
- **Click** (a press without dragging) on an NPC opens it, on the outfit or its tile, or within 6 client px of a marker. A click elsewhere closes it. The mouse cursor becomes a pointer over NPCs.
- **NPC window** (side panel, client style, scrolls):
  - name and position
  - **Sells** and **Buys**: item icon in a slot, name, price per piece, sorted by name
  - **Travel**: buttons with price ("free" for 0) that jump the map to the arrival spot
- Tested: Al Dee (sells 26, buys 24); Captain Bluebear → Edron jumps to the Edron ship.
- **Changed after user feedback (2026-11-12): main level and NPCs over the roofs.**
  - **Main level** (user: "when you zoom in close enough it should go to the main level, … main level is the most important level; around Venore it should go to +1, as that is where the normal roads are"):
    - Zooming in to 32 (MAIN_FROM; 64 until 2026-11-13) switches to the main level of the place zoomed into, "This floor only". From there Ctrl + wheel goes up or down. Zooming back out below 32 brings the roofs back.
    - **Moved from 64 to 32 (2026-11-13, user):** one zoom step earlier, so you can see into buildings sooner while zooming in. Go to, search results and "Show" route still fly in to at least 64 (FLY_ZOOM), and routes are still fitted at 64 at the closest.
    - The main level is floor 7, except in MAIN_LEVELS: Venore x 32915–33060, y 32015–32140 → floor 6. The box comes from where floor 6 has many ground tiles (the raised streets around the temple at 32957,32076).
    - The same applies to links opened at zoom 32+, Go to and travel jumps (that floor only), the floor buttons (zoomed in: this floor only), and pinch.
    - Underground (after Ctrl + wheel) the floor stays as it is.
    - This brings back the earlier "inside at 64" switch, now with the main level and Ctrl + wheel to move from it.
  - **Changed (2026-11-22, user): zooming in keeps the floor you have set.** The jump to the area's main level is gone, and with it MAIN_LEVELS (Venore → floor 6, which on the 7.2 map has its streets on floor 7). Zooming in to 32 now only takes the layers above off.
  - **NPCs on other floors and things under roofs (2026-11-22, user):** in a view of one floor (zoomed in on the surface, or underground) the NPCs of the other surface floors, and those one floor up or down underground, are drawn faded (alpha 0.45) with a grey name and a small up/down arrow to their floor, so an NPC on floor 6 no longer looks like it stands on floor 4. Keys and monsters on a surface floor that's under a drawn roof or upper floor are hidden, as in the client (zoomed out with all layers they showed on top of the roofs); NPCs stay over everything.
  - **NPCs** (user: "the yellow markers are a little small, maybe just show the NPC outfit and name over the roofs"):
    - The markers are gone. NPCs are drawn over everything (roofs too) from zoom 4, back to front, with their names from zoom 16.
    - **Names:** the client's outlined font (`font-outlined.png` + `fonts.json` from Tibia.pic, text.js from the planner), centred above the outfit, green #00c000 like a creature at full health, white when selected.
    - **Outfit size:** zoomed out, outfits keep at least 0.75 of their client size (24 client px per 32), so they stay findable like map pins. Name scale: whole screen pixels per font pixel, at least the panel's.
    - They're no longer drawn inside the chunk canvases, so walls in front of them don't cover them any more.
    - **Clicking:** the outfit, its tile or its name opens the NPC; the front-most wins.
    - The white frame around the selected NPC's tile shows from zoom 32.
  - Tested: Thais at 32 (names over roofs), 32 → 64 (this floor only), Venore 32 → 64 (floor 6), Thais at 8.
- **Known:**
  - The close button is a plain "×" for now.
  - One NPC in the sheet has no picture (empty outfit).
  - Names can overlap where NPCs stand close together.

### Slice 1: map viewer (built 2026-11-12, waiting for the user to try it)
- **Converter** `tools/convert-map.js` (`npm run convert`, ~1 min). Readers for dat/spr/otbm/png are copied from the planner. Output goes to `public/map-data/` (about 80 MB). It is generated, so it isn't committed (`.gitignore`), but rerun it after a fresh checkout.
- **Chunks:** 32×32 tiles per JSON file, tiles in row order (`0` = none, a number = a tile with one item, an array = the items). That's 26 MB raw for 7.1, ~11 MB gzipped (7.6 measurements).
- **Overview images instead of minimap colours (2026-11-12).** The user found the switch from sprites (zoom 16) to minimap colours (zoom 8) too hard a transition, and doesn't want a minimap switch either. Measured: drawing the sprites live below zoom 16 is too slow (zoom 8: >10 s to fill a screen; zoom 4: >50 s and a frozen tab). So the converter now pre-draws the map with the real sprites, shrunk to **8 px per tile** (each 4×4 block averaged), and halves that to 4, 2 and 1 px per tile.
  - Images are 1024×1024 px WebP (quality 80), in `overview/<set>/<level>/<bx>_<by>.webp`. The sets: `surface` (floors 7..0 from above, in floor 7's frame) and `8`..`15` (each underground floor alone). Floors 0–6 reuse the surface images, shifted one tile per floor like the client.
  - Total 51.5 MB for 7.1. A screen loads only a few images. The converter now takes ~3 min.
  - It needs `sharp` as a **dev dependency, used only by the converter**, so there's nothing for Ryndean to add.
  - The minimap-colour output is gone.
- **Zoom steps** (screen pixels per tile): 0.25, 0.5, 1, 2, 4, 8 = overview images only; 16 and up = live sprites (roofs come off per building as you zoom over it, see above). From 32 up, a game pixel is a whole number of screen pixels, so it's sharp. The overview images are drawn under the live sprites as a quick placeholder while chunks load.
- **Floors underground** (8–15) are always drawn alone.
- **Controls:**
  - drag to pan, with a short glide after a flick
  - mouse wheel: one zoom step per notch, around the cursor
  - **Smaller, smoother zoom steps (user 2026-11-27, from Slow Vapo: "the zooming is too fast" — each notch doubled the scale).** Steps are now 0.25, 0.375, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 160 (x1.5 / x1.33 per notch, so twice as many). Every threshold (16, 32, 64...) is still a step. The glide between steps is time-based (`ZOOM_TAU` 90 ms, ~1/3 s a step, the same on 60 and 144 Hz screens; was 35% of the way per frame, ~0.15 s). At 24 the 32 px sprites are scaled down (not the 16 px ones blown up); at in-between scales (24, 48) sprites are drawn smoothed, at whole pixels per game pixel sharp as before. Map pieces are drawn with whole-pixel edges (`drawCell`) so there are no hairline seams between them.
  - **Wheel zoom speeds up (user 2026-11-27: "maybe even smaller? ... if you zoom faster/longer it speeds up so you can still have very fine control slowly").** Rather than 4x more fixed steps (many blurry in-between resting sizes, and lots of turning to cross the map), the wheel zooms by a factor: a slow notch is x1.1; each notch within 200 ms (`WHEEL_FAST_MS`) of the one before, same way, adds 10%, up to x2 a notch. The zoom can rest at any scale; within 3% of a step (above) it lands on that step, so the sharp ones stay easy to hit. Buttons and +/- still go to the next step. The URL keeps the zoom to 2 decimals and a reload snaps to the nearest step.
  - pinch follows the fingers and snaps to the nearest step
  - arrows pan, `+`/`-` zoom, Page Up/Page Down change floor
  - the client's compass rose pans half a screen; the client's zoom and floor buttons (from `Tibia.pic`, as in the planner)
- **Panel:** a 176-client-pixel stone side panel (under the map on phones), scaled with CSS `zoom` to whole screen pixels per client pixel. It shows the floor ("Floor 8 (-1)"), the position under the cursor, and a "Go to position" field (any separators, z optional). Going to a position zooms in to at least 64.
- **Text is plain Verdana 11px for now.** The client's bitmap font, as in the planner, may come later.
- **URL:** `#x,y,z,zoom`, updated 250 ms after the view stops. Pasting a link into the same tab also jumps there. Start position: Thais (32369, 32221, 7) at zoom 32.
- The view centre stays inside the map's bounds.
- **Black squares on grass-stone edges (fixed 2026-11-12, reported by the user at 32427..32430, 32141..32144, 7).** 61 map items in this dat (grass and edge grounds such as 170–181, 244–279) have `patternZ = 2`. The engine picks the set by `z % 2`, as the client does, so floor 7 uses the second set. That set is a different look (rougher stone) and is completely empty for some items, e.g. 272, which drew nothing. **Fix:** an empty sprite in the chosen set falls back to the first set.
- **The converter no longer empties the live data folder (2026-11-12, user: "everything is grey").** It used to delete `public/map-data` first and rebuild it over ~3 min, so a page opened or reloaded meanwhile found no data: grey, or tiles remembered as missing until a reload. It now builds into `public/map-data.building` and swaps it in at the end (old folder → `.old` → removed); both side folders are ignored by git and Vite.
- **Trying other map versions (2026-11-21, user: Ryndean sent the 7.2 map).** `map72.otbm` plus `map-spawn.xml` (and `map-house.xml`, not read yet) are in the same format as the 7.1 files: TVP item ids, same OTBM header, `tvpspawn` lines. So the converter takes them as they are: `node tools/convert-map.js --map "<dir>/map72.otbm" --spawn "<dir>/map-spawn.xml" --out public/map-data-72`. The dev page shows another data folder with `?map=72` (`/map-data-<name>`), and plain `/` stays on 7.1. All `public/map-data*/` folders are ignored by git. Everything else (client files, TVP data, quest chests from the 7.6 map, the quest database) is still the 7.1 setup, so quest guides keep their 7.1 positions.
- **Moveable blocking items don't block the route (2026-11-21, user: Deeper Fibula's step 6 → 7 had no route).** Two barrels stand in the corridor between the minotaur area and key 3980's hole, and they counted as walls, so the area you teleport into looked closed. A blocking item that is also moveable (items.otb flag 64: barrels, boxes, chests, furniture) is walkable now, because you push or throw it aside. Walls, rocks and other fixed things still block.
- Dev gotcha: Vite only serves public files that existed when it started. After a convert that adds new files, restart the dev server.
- **Not done in slice 1:**
  - water and other animations (phase 0 only)
  - roofs cut away per building
  - the client's bitmap font

## Before release (checklist)
Things to do on Ryndean's site and in Supabase before the map (with the quest guides) goes live. Add to this list whenever something comes up.
- [ ] **Supabase redirect URL for the map's page:** Authentication → URL Configuration → Redirect URLs: add the map's page on Ryndean's site (e.g. `https://www.ryndean.info/<map page>/**`). Without it the editors' Discord login lands on the Site URL, which is the house planner (found 2026-11-20 with localhost).
- [ ] Ryndean passes `supabaseUrl` / `supabaseKey` to `<TibiaMap>` (same values as the planner) (13b).
- [ ] **Players in houses (17c):** database step 28 (`0028_map_house_renters.sql`, done 2026-11-25) and step 29 (one-off fill) run, and Ryndean's daily job (`docs/house-renters-job-v2.md`) running with the service_role key kept on his server, so `map_house_renters` is filled. (The old CORS/proxy problem is gone: the browser no longer calls the Project Fibula API.)
- [ ] **Map data on its own domain (map.ryndean.info, Cloudflare R2):** the bucket's CORS policy allows GET from the site's origin for **all** files, the PNGs too. Since Ryndean's patch (2026-11-26) `loadImage` asks for images with `crossOrigin = 'anonymous'` (else the player-outfit canvas is tainted and `getImageData` throws), so an image without the CORS header doesn't load at all.
- [ ] Ryndean has `@supabase/supabase-js` in his package.json (already there for the planner) (13c).
- [ ] Database steps run in Supabase: step 1 (`0001_map_quests.sql`, done 2026-11-19), step 2 (`0002_map_quest_editors.sql`, with both editors' Discord IDs filled in, done 2026-11-20), step 3 (`0003_map_quest_steps.sql`), step 15 (`0015_map_tile_fixes.sql`, editors' tile fixes, 14a), step 16 (`0016_map_quest_key_steps.sql`, Key steps, 13l), step 17 (`0017_map_quest_wiki_drafts_paradox.sql`, Paradox Tower draft, needs 16), step 18 (`0018_map_quest_delete.sql`, editors delete quests, 13n), step 19 (`0019_map_quest_wiki_drafts_batch_3.sql`, quest drafts batch 3, needs 16), step 20 (`0020_map_quest_wiki_drafts_batch_4.sql`, quest drafts batch 4, the last 17 quests, needs 16).
