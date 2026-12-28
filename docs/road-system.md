# Road system design

English | [中文](../zh_CN/docs/road-system.md) · [Map architecture](map-design.md) · [Feature #160](https://github.com/GarfieldZHU/Pokeco/issues/160)

## 1.13 opt-in pilot

Use the legend or open `?roads=surface#map`. Classic mode loads neither the road modules nor the inventory on startup. See the [API](api.md) for overrides. Original Canvas patterns use 64 or 128 pixels depending on device resolution. Each map caches up to 48 patterns and downloads no road textures.

The build joins edition records to layout anchors in `roads.json`. Logical edges retain sources, directions and conditions. Edition variants can share a paint key. Materials, widths and shoulders are illustrative. Rendering and picking use the same distance-based runs. Add half a cell to indexed centerlines for drawing. Door positions already use continuous coordinates. Narrow shoulders before narrowing cores. Uncertain water spans retain fine lines, with existing bridge overlays painted separately. Terminals and overlaps are review candidates.

| Sheet | Edges | Runs | Edges with fallback | Settlements without exteriors |
|---|---:|---:|---:|---:|
| black-white |72|110|3|15|
| emerald |116|121|2|16|
| hgss |188|255|16|16|
| platinum |95|175|11|17|
| scarlet-violet |66|142|3|12|
| sun-moon |93|153|3|9|
| sword-shield |68|113|0|11|
| x-y |63|115|3|16|

[Classic](assets/roads/legacy.png) · [Surface](assets/roads/surface.png) · [Schematic](assets/roads/schematic.png) · [New Bark](assets/roads/town-on.png) · [Roofs hidden](assets/roads/town-no-roofs.png)

Row order from left to right is Johto 29, Kanto 1, Hoenn 113, Sinnoh 216, Skyarrow Bridge, Kalos 1, Alola 1, Galar 1, Poco–Mesagoza, Hoenn 119 bridge, Sinnoh 217 and Kanto 17.

After building, run `node scripts/check-roads.ts --matrix`. Local Chromium sampled 80 frames after 20 warm-up frames while panning and zooming Route 29. The table reports classic → surface P95 intervals in ms. Both modes at 1366 DPR 2 had 62 frames over 25 ms and P50 of 33.3 ms. Other cases had zero slow frames and P50 of 16.7 ms. Initial map readiness took 182–258 ms. Coarse JS heap samples measured 10–13.4 MB excluding GPU. CI checks geometry and restoration and logs timings for comparison.

| CSS px | DPR 1 | DPR 2 |
|---|---|---|
| 1366 | 17.6 → 17.6 | 34.4 → 34.3 |
| 360 | 17.7 → 18.0 | 17.7 → 17.7 |
| 320 | 17.9 → 17.7 | 17.8 → 17.7 |

This pilot checks 14 approaches across five HGSS settlements. Remaining exteriors, 41 edges with fallback spans including bridges, landmark treatments and post-deployment mobile verification remain open under #160.

## Design targets and remaining acceptance

The design covers nine core regions on eight edition sheets. Follow Route 29 from New Bark to Cherrygrove at world, district and doorstep scales and in schematic mode. Players should recognize the main road, private lanes, grass verges and entrances while the pavement remains anchored during zoom.

## Scale and hierarchy

The [regional painter](../typescript/regional.ts) batches by travel mode. Walking, trail and bicycle paths use the greater of 2 CSS pixels and 0.45 cells for the core. [Town lanes](../typescript/town-buildings.ts) use a 0.59-cell core and 0.82-cell outer width. At 20 CSS pixels per cell, a regional road measures 9 pixels and a local branch 11.8 pixels. This can reverse the visual hierarchy.

These prototype core widths exclude shoulders and outlines. Calibrate against clear door and bridge spans before tuning individual scenes. They are atlas design estimates.

| Class | Cells | Pixels at 20 px/cell | Close view |
| --- | ---: | ---: | --- |
| City avenue | 1.4–2.0 | 28–40 | Masonry joints, curbs, drainage and continuous junction paving |
| Intercity road | 1.0–1.4 | 20–28 | Packed soil, gravel, shallow ruts and grassy margins |
| Alley or approach | 0.6–0.9 | 12–18 | Apron tapering to the threshold |
| Mountain or woodland path | 0.5–0.8 | 10–16 | Roots, exposed rock, leaf litter or snow, stepped slopes |
| Bridge or boardwalk | 0.8–1.3 | 16–26 | Transverse planks, stone or steel, tapered abutments |

## Data and rendering

1. Read places, conditions, direction and travel mode from [edition inventories](../data/world/editions) and centerlines from [regional layouts](../data/world/regional-layouts). Identify each material run by edition, stable segment identity, direction and distance interval. A route number can span several materials and branches. Revalidate intervals and provenance after geometry edits.
2. Resolve proposed styles from global default through edition, road class, segment interval and local entrance constraints. Clearance takes priority. Record material, core and shoulder widths, orientation, texture density, source and confidence. Inherit missing fields and fall back to simple strokes for unavailable art. Reject negative widths, overlapping intervals, invalid anchors and connections across unrelated floors. Public API names await a versioned contract.
3. Preserve entrances and junctions when rounding bends. Track texture coordinates by cumulative arc length, with separate core, shoulder and verge bands. Union junction surfaces before outlining once. Order ramps, decks and ground by elevation. Share texture origin and seed across tile boundaries and reserve sampling gutters.
4. Minimap and overview use simple lines, direction and essential transfers. Introduce shoulder and material color at medium range. Choose close texture levels by projected device pixels with separate entry and exit thresholds. Schematic mode supports custom colors and strokes. Surf, Dive, ferry, rail and cable car retain distinct symbols.
5. Follow the [semantic scale and GPU plan](gpu-terrain.md). Benchmark shared geometry before assigning work to Rust/Wasm. Keep a Canvas reference. Load visible assets on demand, evict by byte budget and bind asynchronous results to edition and style. Reserve the full outer road width in baked vegetation masks.

## Connections and failure handling

| Contact | Rule | Failure to test |
| --- | --- | --- |
| Building | Use effective bounds, entrance offset and orientation. Meet the threshold at right angles. Keep public approaches and aprons when hiding roofs, removing private spurs | Orphan paths and stale hit areas after edits, filters or restoration |
| Cave | Bind each mouth to its own floor, endpoint and cliff tangent. Shade into the recess and clip inside the opening | Swapped exits, exposed interior paths, return to wrong floor |
| Bridge or raft | Align abutments and orient decking with the bridge. Keep water and lower routes independent | Water crossings, false junctions, blocked Surf lanes |
| Port or Dive | Stop land travel at the landing and begin water travel at the linked transfer. Preserve conditions and return direction | Camera drift, missing gates, occluded entrances |

Use the effective road envelope for picking, label clearance and editor previews. Give narrow paths a separate touch tolerance. Reduce shoulders first, then the core. Block publication on remaining conflicts, retain the last verified geometry and record the affected segment.

## Regional review

These proposed samples require edition and gap checks against the [coverage matrix](region-coverage.md). Record local coordinates and transfers separately for DLC, historical regions and detached scenes.

| Phase | Region and sheet | Samples |
| --- | --- | --- |
| M1 | Kanto · hgss | Pallet thresholds, Route 17 cycling, Cinnabar–Seafoam waterfront |
| M1 | Johto · hgss | Route 29, Goldenrod paving, Bell Tower approach, both Tohjo Falls mouths on Route 27 |
| M2 | Hoenn · emerald | Route 113 ash, Route 119 bridges, Fortree canopy, Pacifidlog decks, Sootopolis steps |
| M2 | Sinnoh · platinum | Routes 216/217 snow, Mt. Coronet mouths, wetlands and elevated crossings |
| M3 | Unova · black-white | Castelia blocks, sand, long bridges and rail transfers |
| M3 | Kalos · x-y | Lumiose ring roads, stone lanes and tree-lined avenues |
| M3 | Alola · sun-moon | Beach sand, volcanic trails and island docks |
| M3 | Galar · sword-shield | Town masonry, Wild Area ruts and stations |
| M3 | Paldea · scarlet-violet | Dirt tracks, passes and Area Zero entry with free exploration preserved |

## Verification and delivery

- M0 exports segments, material runs, entrances, coverage gaps and matched views. Distinguish edition evidence from art direction. Capture cold start, warm cache, P50/P95 frame intervals, dropped frames, transfer bytes and peak memory.
- M1–M3 cover 320, 360 and 1366 CSS pixels at DPR 1 and 2 with Chinese, English and Japanese labels. Zoom both ways and toggle terrain, schematic mode, buildings, categories, roads and lighting. Target ≤1 CSS pixel of settled endpoint error and consistent positions after restoration. Block roof intersections, unsupported water crossings, duplicate pavement and incorrect floors.
- M4 compares legacy, custom and invalid configurations. Check routes, conditions, picking and cave round trips. Targets are zero close texture requests at overview and ≤10% warm P95 frame interval increase on the same device. Add CI gates, rehearse [asset restoration](terrain-assets.md), verify Pages and attach regional evidence before closure.