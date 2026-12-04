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
| Remaining core regions | Batch Sinnoh, Unova, Kalos, Alola, Galar and Paldea by edition, then add referenced variant geometry, DLC, and interiors. Use overhead control points and elevation layers for open-area games. | Publish a per-edition coverage report showing mapped versus total towns, routes, terrain features and facilities. Each promoted region passes import determinism, graph, seam, cache and responsive navigation checks. |

Run the Rust validator in CI and test both the source graph and compiled assets. Include a route crossing a tile seam, a junction shared by two named roads, a bridge without a turn onto the lower road, a reachable ferry or Dive entrance, and a deliberately unexplained gap. The browser review should pan across adjacent regions, inspect the same place in two editions, reach it by search and keyboard, and verify zoom and memory on dense maps. Record acceptance evidence in the tracking issue and link regional deliveries to [#3](https://github.com/GarfieldZHU/Pokeco/issues/3), [#7](https://github.com/GarfieldZHU/Pokeco/issues/7) and [#5](https://github.com/GarfieldZHU/Pokeco/issues/5) where relevant.

## Reference implementation

Use alohayo-world as an engineering reference for authored overlays, terrain layers, deterministic chunks, zoom levels, and the separation of transportation from drawing. Pokéco keeps source-backed geography and route topology and creates original terrain styles and tile art.

- [alohayo-world map system](https://github.com/GarfieldZHU/alohayo-world/blob/bd1c8e1bcffdc98984e72db0e908a81dea2da44e/docs/MAP_SYSTEM.md) covers coordinate layers, chunk lifetimes and level of detail.
- [Authored map configuration](https://github.com/GarfieldZHU/alohayo-world/blob/bd1c8e1bcffdc98984e72db0e908a81dea2da44e/docs/config/MAPS.md) covers ordered terrain patches, stable landmark IDs and portals.
- [Roads module](https://github.com/GarfieldZHU/alohayo-world/blob/bd1c8e1bcffdc98984e72db0e908a81dea2da44e/docs/modules/ROADS.md) and [transport profiles](https://github.com/GarfieldZHU/alohayo-world/blob/bd1c8e1bcffdc98984e72db0e908a81dea2da44e/packages/map/src/transport.ts) separate the graph, structures, traversal and rendering. Use terrain-aware routing only to propose draft geometry for a verified edge, subject to review.
- [Pokéco region coverage matrix](region-coverage.md) links edition references and has the source inventory starting points.

[The Johto–Kanto detail milestone](hgss-inventory.md) is tracked in [#39](https://github.com/GarfieldZHU/Pokeco/issues/39). Its [map register](hgss-register.md) records edition evidence, connectivity, conditions, and unfinished areas.
