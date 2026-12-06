# Detailed atlas expansion

English | [中文](../zh_CN/docs/atlas-expansion-plan.md) · [Design](design.md) · [Coverage matrix](region-coverage.md) · [Tracking issue #15](https://github.com/GarfieldZHU/Pokeco/issues/15)

Use the [map API design and implementation plan](map-design.md) for browsable view IDs, feature placement, host overlays and the gates for navigation and routing.

## Baseline and scope

The original baseline had nine schematic core regions, 35 places across them, and four verified links for the Johto–Kanto crossing. Its only tile scene covered 160 × 96 cells at the border. The next atlas needs a browsable regional map with every documented city and town, every named or otherwise informative map feature, and the full verified travel network for each edition in scope.

| Inventory | Include | How it appears |
| --- | --- | --- |
| Settlements | Every city, town, and village in the edition, with its documented entrances | Regional footprint, name, search result, and links to local streets or entrances |
| Routes | Numbered and named routes, unnumbered documented connectors and branches, intersections, and access conditions | Continuous, mode-styled network with labeled junctions and route numbers |
| Terrain and water | Coasts, offshore islands, mountains, passes, cliffs, rivers, lakes, forests, wetlands, caves, and other recognizable landforms | Regional silhouettes and a closer view with original terrain cells and elevation bands |
| Places of interest | Named landmarks and informative facilities such as gyms, stations, ports, gates, stores, ruins, entrances, and encounter areas with documented positions | Searchable points or footprint layers, with a source and an entry to a local scene where appropriate |
| Transfers and floors | Bridges, ferries, rail, Surf and Dive, tunnels, gates, floor changes, and documented portals | Explicit connections by mode, with each endpoint tied to a mapped access point and its edition |

Coverage is measured against a reviewed inventory per edition and feature class. Record every in-scope item as mapped, indexed with a documented geometry gap, or explicitly excluded with evidence. A region is complete once all in-scope items are mapped and the inventory and route graph pass review. The coverage report keeps unresolved items visible. Use a source-supported connection with schematic geometry when only adjacency is known, and label the geometry accordingly. Undocumented connections stay out of the verified network.

## Continuous world map and source inventory

Click a region to focus it, then continue zooming to see roads and the regional cell grid. The HeartGold / SoulSilver, Emerald, Platinum, Black / White, and X / Y sheets supply terrain, settlements, and mode-styled routes to the world camera. Johto and Kanto use one sheet and one coordinate transform across Mt. Silver and Tohjo Falls. Local scenes and changes of floor, such as Dive, open explicitly from their entrances.

The build uses world placements from [layout.json](../data/world/layout.json). [world-sheets.json](../data/world/world-sheets.json) selects each published surface edition and defines any internal region pick boundaries in sheet cells. The sheet fits the width of its world placement with uniform scale and centered north–south alignment. Its [regional layouts](../data/world/regional-layouts/) own the ordered terrain polygons, water, node positions, and route geometry. The runtime uses the same vector outlines at every world zoom. Roads fade in by zoom, town labels take priority at regional scale, and the grid uses sheet cells. The smallest available cells set the world camera's field-of-view limit.

The build publishes `map-inventory.json` under the release asset base. It preserves every location ID and area ID from the pinned PokéAPI snapshot, selected localized names when available, and region-level version groups. An overview marker is an explicit existing Pokéco association. Region-level version groups give research starting points for edition audits. A route graph requires separately sourced entrances, connections, directions, and geometry.

| Core region | PokéAPI locations | PokéAPI areas | World surface map |
| --- | ---: | ---: | --- |
| Kanto | 96 | 159 | HeartGold / SoulSilver, shared with Johto |
| Johto | 67 | 119 | HeartGold / SoulSilver, shared with Kanto |
| Hoenn | 110 | 172 | Emerald |
| Sinnoh | 128 | 165 | Platinum surface and Battle Zone |
| Unova | 122 | 167 | Black / White surface with its edition-specific destinations |
| Kalos | 106 | 79 | X / Y surface |
| Alola | 101 | 136 | Sun / Moon surface and ferry network |
| Galar | 92 | 387 | Sword / Shield surface, Wild Area and railway |
| Paldea | 84 | 0 | Scarlet / Violet surface and Zero Gate |

Counts above come from the pinned snapshot and describe source records. Consult the [coverage matrix](region-coverage.md) for game references, DLC and other settings. Before promoting a region, compare its edition-specific inventory with the source, author original geography, and verify routes through entrances, joins, and map seams.

### Sinnoh, Unova and Kalos surface coverage

All three edition sheets use a 896 × 576 cell grid and appear directly in the world map. The numbers count distinct searchable records in the rendered sheet. Road geometry, coastlines, and travel distances are original schematic cartography. Each route points to its edition evidence.

| Sheet | Settlements | Numbered routes | Mapped features / segments | Local scene |
| --- | ---: | --- | ---: | --- |
| [Sinnoh · Platinum](../data/world/editions/platinum.json) | 17, including the three Battle Zone areas | 30, Routes 201–230 | 87 / 91 | Lake Verity and Route 201 |
| [Unova · Black / White](../data/world/editions/black-white.json) | 15 across both editions, including the Black City and White Forest alternatives | 18, Routes 1–18 | 67 / 72 | Pinwheel Forest to Skyarrow Bridge |
| [Kalos · X / Y](../data/world/editions/x-y.json) | 16 | 22, Routes 1–22 | 68 / 61 | Coumarine Coast and Azure Bay |

- **Sinnoh.** The northern and southern Mt. Coronet approaches have separate entrance nodes. The cycling road and Wayward Cave approach have different geometry. Ferries reach Iron Island and the Battle Zone. The Underground, Distortion World, and the Oak’s Letter event locations remain indexed. [Official Sinnoh guide](https://www.pokemon.jp/special/moyadoga/guide/world4.html) · [Platinum walkthrough](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Platinum)
- **Unova.** Bridges have their own features. The Anville Line starts at Gear Station, and Routes 14 and 15 carry separate Black and White access conditions at their shared geographic site. Route 17 includes the P2 Laboratory spur. Direction through individual currents remains unreviewed. Routes 19–23 and the sequel’s Victory Road belong to Black 2 / White 2. [Official Unova guide](https://www.pokemon.jp/special/moyadoga/guide/world5.html) · [Black / White walkthrough](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Black_and_White)
- **Kalos.** Route 8 follows the upper cliff from Connecting Cave to Ambrette and the lower coast onward to Cyllage. The Coumarine monorail connects the seaside and hillcrest stations. The TMV serves Kiloude with its postgame pass, and Routes 21 and 22 meet at the Victory Road gate. The complete Lumiose street plan, cave interiors, and the Legends: Z-A edition remain separate work. [Official Kalos guide](https://www.pokemon.jp/special/moyadoga/guide/world6.html) · [X / Y walkthrough](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_X_and_Y)

### Alola, Galar and Paldea surface coverage

The three sheets use the same continuous zoom, textured terrain, minimaps and search as the earlier maps. Alola and Paldea use 896 × 576 cells. Galar uses a 640 × 800 portrait sheet, keeping the southern settlements, Wild Area and northern stadium district on the same map. The geometry is original schematic cartography.

| Sheet | Settlements | Road or area coverage | Mapped features / segments | Local scene |
| --- | ---: | --- | ---: | --- |
| [Alola · Sun / Moon](../data/world/editions/sun-moon.json) | 9 | Routes 1–17, four main islands and Aether Paradise | 109 / 93 | Hau’oli City to Iki Town |
| [Galar · Sword / Shield](../data/world/editions/sword-shield.json) | 11 | Routes 1–10, Meetup Spot and 17 Wild Area zones | 86 / 68 | Southern Wild Area and Lake Axewell |
| [Paldea · Scarlet / Violet](../data/world/editions/scarlet-violet.json) | 12 | 15 numbered province areas and 35 named corridors | 86 / 66 | Cabo Poco to Mesagoza South Gate |

- **Alola.** Ferry legs connect the islands and Aether Paradise. The Moon and Sun lake and altar approaches have edition conditions in the source graph. The Reverse World, Ultra editions and Aether Paradise interiors are indexed for separate maps. [Alola locations](https://bulbapedia.bulbagarden.net/wiki/Alola#Locations) · [Water transportation](https://bulbapedia.bulbagarden.net/wiki/Water_transportation_in_the_Pok%C3%A9mon_world)
- **Galar.** Stations, rail lines, mines, and the Wild Area's land and water crossings have separate features. Circhester Bay and the lake crossings carry the Rotom Bike water-mode condition. The two Expansion Pass areas and building interiors remain indexed. [Wild Area](https://bulbapedia.bulbagarden.net/wiki/Wild_Area) · [White Hill Station](https://bulbapedia.bulbagarden.net/wiki/White_Hill_Station)
- **Paldea.** The 15 numbered places are province areas. The graph records gates, mountain passages, trails, and water access across the open surface. Zero Gate retains the Area Zero search entry, and the research stations, Zero Lab, Area Zero Underdepths and DLC regions are indexed for future maps. [Paldea locations](https://bulbapedia.bulbagarden.net/wiki/Paldea#Locations) · [Dalizapa Passage](https://bulbapedia.bulbagarden.net/wiki/Dalizapa_Passage) · [Zero Gate](https://bulbapedia.bulbagarden.net/wiki/Zero_Gate)

### Desktop and narrow-screen timing

A same-machine test used headless Chrome 158 on arm64 macOS and compared against `3bfaac2`. It sampled 118 frames after warm-up at 1024 × 680 CSS pixels (DPR 1) and 360 × 430 CSS pixels (DPR 2). The world workload panned at a fixed overview zoom. The Emerald workload panned around the same surface cells at 2.1–7.3 CSS pixels per cell in both renderers.

| Measurement | Baseline | Continuous map |
| --- | ---: | ---: |
| World background RGBA buffer, excluding the display canvas | 40 MiB | 3.78 MiB |
| Overview draw P95, desktop / narrow | 0.5 / 0.6 ms | 0.7 / 0.6 ms |
| Emerald draw P95, desktop / narrow | 1.0 / 0.6 ms | 0.7 / 0.8 ms |
| Frame interval P95 across both workloads | 16.7–16.8 ms | 16.7–16.8 ms |

The two-sheet terrain bundle measured in this baseline was 14.7 KiB gzipped. The viewport, texture tiles and browser compositor have their own buffers. These headless measurements cover this Mac.

### Demo verification

The default-branch [Pages deployment](https://github.com/GarfieldZHU/Pokeco/actions/runs/47371337472) served commit `32e5dd9` in `release.json`. Browser checks at 1366 and 360 CSS pixels covered continuous zoom, keyboard navigation, Route 27 across the Johto–Kanto boundary, local scenes, the Eevee profile, and the SDK example under `/Pokeco/`. The Demo check found that surfacing from Hoenn switched to the standalone sheet. The follow-up build passed browser checks at both widths for restoring the world view and its zoom at the Route 126 and Sootopolis exits.

## Spatial layers and road graph

| Layer | Coordinates and authority |
| --- | --- |
| World overview | Use the [reviewed geography and adjustable placements](world-geography.md) from [#16](https://github.com/GarfieldZHU/Pokeco/issues/16). Preserve supported directions and adjacency. Keep entries without a world coordinate in the index. |
| Region and edition | Use a north-up integer cell grid with a stable regional origin for each edition. Keep named places and connectivity from the source edition. Place terrain, coastlines, water, buildings, and streets in independent authored layers. |
| Local scene | Use an independent grid for dense settlements, interiors, caves, underwater layers, and floors. Store explicit entrances with the parent feature and the destination scene and cell. |
| Place records | Reuse stable Pokéco IDs across layers and keep PokéAPI IDs as optional references. Version-specific names, positions, and entrances attach to the shared identity where supported by evidence. |
| Routes | Store a graph of entrances, junctions, and transfer nodes. Each edge records its endpoints, mode, direction, edition, prerequisites, spatial geometry, and source. A named road can contain several edges. |

The road graph defines connectivity. Rendered strokes, widths, and surface materials consume it. A bridge over a route has a separate elevation or layer and becomes a connection only at a mapped junction. Ferry and train edges terminate at ports and stations. Transitions such as entering a cave or diving reference both endpoints explicitly. Validate all connections, including transitions across region and chunk boundaries, then report known disconnected components such as intentionally isolated islands. When editions differ, store edition-specific geometry or edge changes and keep the shared identity.

## Terrain, resolution, and loading

- Keep the 16-pixel detail tile convention. Size each regional grid from the reviewed road distances, settlement spacing, and coastline shape. Prototype Johto–Kanto on a grid of at least 768 × 512 cells and expand the bounds when the inventory requires it. Preserve distinct route junctions and city entrances at regional zoom.
- Author base land and relief, water, land cover, and built geography in independently reviewable layers. Apply small terrain patches, source-backed landmarks, and controlled overrides in a declared order. Unknown neighboring chunks remain unknown at the boundary until loaded, so a missing tile cannot create a false coastline or terminate a route.
- Compile authored data and the graph into a versioned static manifest and viewport-loadable chunks. Begin with 64 × 64 cells per chunk and stable region, edition, floor and integer chunk keys. Fetch on entry and pan, retain a small neighborhood, cancel obsolete loads and evict distant chunks. Keep Canvas 2D for the pilot and profile before changing renderers.
- Show regional silhouettes and major transport at world zoom, complete named roads and settlements at regional zoom, then facilities, terrain texture, entrances, and dense local streets at detail zoom. Use label priorities and collisions to keep the map legible. Search and keyboard navigation can reach a feature even when its label is hidden at the current zoom.
- Preserve the current 250 KiB compressed app, Wasm, and initial-map budget. For the pilot, target at most 48 MiB of decoded terrain tiles in the retained cache and a 95th-percentile pan or zoom frame time of 33 ms or less at a 360 × 800 CSS-pixel viewport with DPR 2. Record browser, hardware, asset sizes, cache size, and frame timings on a phone and desktop before promoting the pipeline.

## Milestones and acceptance

The inventory phase starts with the [HeartGold / SoulSilver edition audit and graph contract](hgss-inventory.md).

| Phase | Deliverable | Exit check |
| --- | --- | --- |
| World layout | Review the source record and regenerate the configurable [world overview](world-geography.md) first under [#16](https://github.com/GarfieldZHU/Pokeco/issues/16). | Document all indexed entries, separate facts from layout choices, and validate the joined pair and the existing scene. |
| Inventory and schema | Build the edition inventory and overlay/graph contracts. Start with HeartGold / SoulSilver for Johto–Kanto and preserve existing IDs, route modes, and view URLs. | Reviewed feature counts, source and edition for every row, explicit gaps, and tests for duplicate or unresolved IDs and over/underpasses. |
| Johto–Kanto pilot | Compile the expanded map, all its documented cities, towns, landmarks and route branches, and detailed entry points for representative settlements. Migrate the current border scene into the same navigation. | Reconcile the complete edition inventory, including rail and the Route 27/26 and Tohjo Falls connection. Mt. Silver remains the shared mountain barrier. Validate mismatched chunk seams, route continuity, label visibility and interaction using mouse, touch, and keyboard. |
| Hoenn | Start with the [Emerald surface sheet](hoenn-surface-plan.md) under [#28](https://github.com/GarfieldZHU/Pokeco/issues/28). Add detailed surface branches and independently linked underwater scenes under [#7](https://github.com/GarfieldZHU/Pokeco/issues/7). | Reconcile the Emerald inventory, test surface-to-underwater transfer endpoints, and verify that segmented water routes stay continuous across chunks. |
| Further edition coverage | Add sourced variants, DLC and interiors to the nine core regions. Use overhead control points and elevation layers for open-area games. | Publish a per-edition coverage report showing mapped versus total towns, routes, terrain features and facilities. Each promoted region passes import determinism, graph, seam, cache and responsive navigation checks. |

Run the Rust validator in CI and test both the source graph and compiled assets. Include a route crossing a tile seam, a junction shared by two named roads, a bridge without a turn onto the lower road, a reachable ferry or Dive entrance, and a deliberately unexplained gap. The browser review should pan across adjacent regions, inspect the same place in two editions, reach it by search and keyboard, and verify zoom and memory on dense maps. Record acceptance evidence in the tracking issue and link regional deliveries to [#3](https://github.com/GarfieldZHU/Pokeco/issues/3), [#7](https://github.com/GarfieldZHU/Pokeco/issues/7) and [#5](https://github.com/GarfieldZHU/Pokeco/issues/5) where relevant.

## Reference implementation

Use alohayo-world as an engineering reference for authored overlays, terrain layers, deterministic chunks, zoom levels, and the separation of transportation from drawing. Pokéco keeps source-backed geography and route topology and creates original terrain styles and tile art.

- [alohayo-world map system](https://github.com/GarfieldZHU/alohayo-world/blob/bd1c8e1bcffdc98984e72db0e908a81dea2da44e/docs/MAP_SYSTEM.md) covers coordinate layers, chunk lifetimes and level of detail.
- [Authored map configuration](https://github.com/GarfieldZHU/alohayo-world/blob/bd1c8e1bcffdc98984e72db0e908a81dea2da44e/docs/config/MAPS.md) covers ordered terrain patches, stable landmark IDs and portals.
- [Roads module](https://github.com/GarfieldZHU/alohayo-world/blob/bd1c8e1bcffdc98984e72db0e908a81dea2da44e/docs/modules/ROADS.md) and [transport profiles](https://github.com/GarfieldZHU/alohayo-world/blob/bd1c8e1bcffdc98984e72db0e908a81dea2da44e/packages/map/src/transport.ts) separate the graph, structures, traversal and rendering. Use terrain-aware routing only to propose draft geometry for a verified edge, subject to review.
- [Pokéco region coverage matrix](region-coverage.md) links edition references and has the source inventory starting points.

[The Johto–Kanto detail milestone](hgss-inventory.md) is tracked in [#39](https://github.com/GarfieldZHU/Pokeco/issues/39). Its [map register](hgss-register.md) records edition evidence, connectivity, conditions, and unfinished areas.

The [evidence-led cartography plan](evidence-led-cartography.md#incremental-rollout) sequences shared geometry, offline evidence and version-state pilots before adopting them across other regions.

## Edition data roadmap

The [atlas data handbook](map-data.md) specifies editable inputs, evidence scope, coordinate transforms, the API index and SQL workflow. The checked inventory for issues #5, #7 and #43 ships with this implementation.

| Stage | Scope and acceptance |
| --- | --- |
| Current | Publish versioned evidence and analytical tables. Validate feature and view joins, route nodes, names, sources, entry/exit direction and registration. Verify the map without loading analytics dependencies in the browser. |
| Next edition pass · #5 / #15 | Record edition differences by landmark and route, beginning with HGSS, Emerald and documented remakes. For DLC and historical maps, audit Hisui’s camp and area transitions, Terarium interiors and biome entrances, the rest of Kitakami and further Lumiose districts. Require one source and a declared coordinate or uncertainty policy per added scene or connection. |
| Deeper geometry · #7 | Record the Marine Cave’s conditional entry variants, remake-specific Dive sheets, remaining Hoenn room/puzzle links and verified Area Zero side rooms. Validate aligned anchors in both directions and keep unknown entrances out of fixed picks. Capture the distinction between a story prerequisite and a game-state-dependent route. |
| Variable portals · #43 | Inventory Mega Dimension’s fixed mission portals and rotating distortion families. Extend the four coloured Ultra Space Wilds groups with generated encounter rules before linking a browsing view. Verify postgame versus story requirements and named returns without inventing permanent entrance coordinates. |
| Data tools · [#55](https://github.com/GarfieldZHU/Pokeco/issues/55), [#56](https://github.com/GarfieldZHU/Pokeco/issues/56) | Compare release snapshots in CI-visible reports. Prototype optional grid editing and geometry round trips using OpenLayers. Keep angle, alignment and route regression checks as editor exit criteria and keep dependencies out of the public Demo. |
| Scale | Materialize Parquet only when repeated queries or release comparisons justify it. Benchmark an indexed or tiled map when the verified viewport budget is exceeded. Preserve the planar schema and renderer behavior in any backend change. |
