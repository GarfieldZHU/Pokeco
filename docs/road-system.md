# Road system design

English | [中文](../zh_CN/docs/road-system.md) · [Map architecture](map-design.md) · [Feature #160](https://github.com/GarfieldZHU/Pokeco/issues/160)

## Opt-in road surfaces

Use the legend or open `?roads=surface#map`. Classic mode loads neither the road modules nor the inventory on startup. See the [API](api.md) for overrides. Original Canvas patterns use 64 or 128 pixels depending on device resolution. Each map caches up to 48 patterns and downloads no road textures.

The build joins edition records to layout anchors in `roads.json`. Logical edges retain sources, directions and conditions. Edition variants can share a paint key. Materials, widths and shoulders are illustrative. Rendering and picking use the same distance-based runs. Add half a cell to indexed centerlines for drawing. Door positions already use continuous coordinates. Narrow shoulders before narrowing cores. Uncertain water spans retain fine lines, with existing bridge overlays painted separately. Terminals and overlaps are review candidates.

| Sheet | Edges | Runs | Edges with fallback | Settlements without exteriors |
|---|---:|---:|---:|---:|
| black-white |72|108|0|2|
| emerald |116|121|0|0|
| hgss |190|251|2|0|
| platinum |97|174|1|0|
| scarlet-violet |71|140|0|12|
| sun-moon |99|152|0|9|
| sword-shield |70|111|0|11|
| x-y |72|130|0|16|

[Classic](assets/roads/legacy.png) · [Surface](assets/roads/surface.png) · [Schematic](assets/roads/schematic.png) · [New Bark](assets/roads/town-on.png) · [Roofs hidden](assets/roads/town-no-roofs.png)

Row order from left to right is Johto 29, Kanto 1, Hoenn 113, Sinnoh 216, Skyarrow Bridge, Kalos 1, Alola 1, Galar 1, Poco–Mesagoza, Hoenn 119 bridge, Sinnoh 217 and Kanto 17.

Run `node scripts/check-roads.ts --matrix` after building. Local Chromium on Route 29 sampled 80 frames after 20 warm-up frames. The table gives classic → surface P95 frame intervals in ms. At 1366 × 820 DPR 2, both were 33.8 ms before [#169](https://github.com/GarfieldZHU/Pokeco/issues/169). Frames over 25 ms fell from 62 and 61 to zero. These are desktop measurements with emulated viewports.

On Canvas2D world maps above 2.5 million backing pixels, two successive camera changes less than 80 ms apart temporarily cap density at 1.25. After 100 ms without camera changes the renderer restores the original density. Isolated jumps, small screens, detail scenes and the GPU compositor retain their usual density. CI verifies picking during movement, idle resolution, camera stability and layer restoration.

| CSS px | DPR 1 | DPR 2 |
|---|---|---|
| 1366 | 17.3 → 18.2 | 17.1 → 17.2 |
| 360 | 16.8 → 17.2 | 17.3 → 18.1 |
| 320 | 17.9 → 18.3 | 18.2 → 17.3 |

All six pairs measured 16.7 ms P50. The largest P95 increase was 5.2%, with zero frames over 25 ms. Navigation to initial map readiness took 177–262 ms. Peak sampled JS heap was 23.1 MB, excluding GPU resources. [Both ports with roofs hidden](assets/roads/berths.png) show the ferry enabled above and hidden below.

### Local acceptance candidate · #140 and #160

Restore the HGSS base and close-up with the v19 manifest. Repeat the local checks above on Pages after deployment.

- Of 320 exteriors, 284 doors meet streets directly, 14 use authored approaches, seven use short spurs, six meet regional roads and six use steps. The two Mt. Moon mouths and the Victory Road exit at the Hoenn league retain cave semantics. These categories describe atlas geometry and grant no travel permissions.
- Regional centerlines use short local paths via facade corners only where obstructed. Original logical edges remain intact. CI checks exported regional centerlines against building interiors, checks door alignment and probes all 1,179 runs in each of surface and schematic modes. This does not cover every shoulder, roof overhang or edited exterior.
- 18 unresolved wet spans on 15 edges use thin dashed guides without pavement. These cover both Johto 47 landings, Sinnoh 227, Unova 16/18 and Lostlorn Forest, Kalos 9/17/18, Alola 5/15 and Seafolk Village, and Paldea wetlands and Socarrat Trail. See `runs[].fallback` and `source` in `roads.json` for intervals and references. The longest is 31 cells in the southern Paldea wetlands and still needs source review.

## Landmark bridges and ferry berths · #168 and #170

The Black/White bridge profiles in `typescript/road-model.ts` use the route centerline. Surface mode adds original vector details at 8 CSS pixels per cell and finer ribs at 12. Schematic mode retains the deck colors. Classic retains its existing route symbols. Widths, spacing, tower positions, palette and projected elevations are schematic. No new water geometry or travel permissions are inferred.

- [Skyarrow](https://bulbapedia.bulbagarden.net/wiki/Skyarrow_Bridge) uses suspension cables and tower pairs. [Driftveil](https://bulbapedia.bulbagarden.net/wiki/Driftveil_Drawbridge) uses a red lifting span with a transverse joint.
- [Tubeline](https://bulbapedia.bulbagarden.net/wiki/Tubeline_Bridge) uses short steel trusses. [Village](https://bulbapedia.bulbagarden.net/wiki/Village_Bridge) has repeated masonry arches. [Marvelous](https://bulbapedia.bulbagarden.net/wiki/Marvelous_Bridge) has long through arches.

The HeartGold/SoulSilver [Olivine](https://bulbapedia.bulbagarden.net/wiki/Olivine_City) and [Vermilion](https://bulbapedia.bulbagarden.net/wiki/Vermilion_City) berths cover the walk endpoints and port doors. Each boarding platform, bollard pair and mooring ring aligns with the adjacent offshore waypoint. The berth shape and mooring rings are atlas symbols. The ferry visibility switch controls drawing and picking independently of buildings. It does not extend the sailing line across land or add a walk edge.

[Local crossing samples](assets/roads/crossings.png) include the five bridges, Route 119 as a wooden control and both ports.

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

### Registered shoreline checks · #160

The X/Y [Saison Canal](https://bulbapedia.bulbagarden.net/wiki/Saison_Canal) now has three schematic street crossings. Glittering Cave and Brooklet Hill use dry approaches. The Route 15 and Casseroya transitions stay at the waterline, and the south Paldea trail skirts the wetland. These are atlas coordinates inferred from the terrain polygons, not game tiles. Feature sources and conditions are in each edition's roads and places.

`node scripts/check-roads.ts --matrix` checks adjacent material endpoints and cumulative distances before rendering. The only permitted water fallback is an unpaved connection within two cells of a shared Surf endpoint. The current three are the two Route 47 shorelines and the Route 226/227 junction. A repeated road key requires identical geometry and mutually exclusive Black and White variants. Shared partial street alignments still require review.

### Street joins

Surface streets use short overlapping elbows where surveyed legs share an endpoint. Door caps stay flat. A cached path holds the public lanes and each draw adds only the active entrances. At Canalave Library a short link reaches the rounded west bank turn. The road check compares its endpoint with the emitted port centerline, without changing the bridge, routing graph or terrain pack.

Surface mode checks intersecting ground-level walking and trail centerlines, including T junctions and shared tips. A short radial fade over the two road cores joins unlike paving without covering nearby land. The street pass clips the lane against the surveyed public surface before fading its approach. This preserves the main road’s texture and night lighting. Keep bridge decks, uncertain water spans and cycle markings independent. This paint operation adds no routing nodes or hit areas.

Lumiose uses four original variations of the existing stone material. Small grey setts follow the ring, pale limestone flags mark the avenues, blue-grey granite slabs lead to the station and warm brick pavers distinguish local streets. The station walk follows the eastern avenue from the tower to cell (456, 267) before bending toward the station door. This schematic alignment keeps the two pavements on one axis in the shared block. These patterns interpret the X/Y atlas street hierarchy. They do not assert exact paving in Legends: Z-A. Explicit color and material settings override the defaults.

### Surface transitions and bends

[Matched close-ups before and after](assets/roads/joins.png) show snow, gravel, earth, grass, sand and timber. Landscape references include [Johto 29](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_29), [Hoenn 113](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_113), [Sinnoh 216](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_216) and [Unova 4](https://bulbapedia.bulbagarden.net/wiki/Unova_Route_4). Pavement geometry and finishes are atlas interpretations.

At 8 CSS pixels per cell, surface mode replaces paired round caps with a quadratic strip. Each arm uses at most 42% of the adjacent leg and 1.35 cells. Width changes on the wider side only. World-aligned textures crossfade, except at decks where a 0.48-cell limit and a clean timber edge preserve the landing. Isolated town elbows share one curve. Entrances and branch ends retain their survey coordinates. The graph, route conditions and texture phase stay unchanged.

Of 588 adjacent run pairs, 579 allow interpolation. Three shore contacts retain dashed guides. Six short or tight turns on Hoenn 127 and Johto 40, 47, Olivine Lighthouse and Battle Frontier access retain their original joins to avoid folding the inner edge. The 209 shared alignment candidates include common approaches and version variants. Do not infer new connections from painted overlaps. Missing exteriors are listed in each sheet's `missingExteriors` field.

After deployment run `node scripts/check-roads.ts --matrix --live https://garfieldzhu.github.io/Pokeco/ <full-commit>` to verify the deployed index and browser asset version. The captures in `target/roads` use desktop Chromium with emulated viewport sizes and pixel densities.

### Black and White bridge elevations

[Village Bridge](https://bulbapedia.bulbagarden.net/wiki/Village_Bridge) has homes above the river. The buildings switch controls the schematic roof groups along the north parapet. Their spacing and count are illustrative. [Tubeline Bridge](https://bulbapedia.bulbagarden.net/wiki/Tubeline_Bridge) shows a recessed Battle Subway track along the lower edge. Both details fade in from 6 to 10 CSS pixels per cell on textured surface roads. They add no walk edges, stops, doors or encounter locations. The existing bridge keeps its selection and travel rules.
