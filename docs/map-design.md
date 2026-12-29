# Atlas map architecture and implementation plan

English | [中文](../zh_CN/docs/map-design.md) · [Public API design](api.md) · [Atlas expansion](atlas-expansion-plan.md)

[Road system](road-system.md) · Road widths, regional materials, entrance alignment and acceptance plan · [#160](https://github.com/GarfieldZHU/Pokeco/issues/160)

Use the [Atlas and field Pokédex experience design](atlas-dex-experience.md) for the current UI audit, map scale and edition interaction, and shared verification tasks.

## Runtime boundaries

The Demo and embeds share a map controller. TypeScript owns view state, camera, event dispatch, accessibility, loading and rendering. Rust compiles authored data and enforces references, geometry and traversable topology at build time. The Wasm geometry module has an independent versioned entry point for numeric calculations. Add runtime Wasm work when a measured bottleneck or an independent host needs the same computation. Canvas 2D remains the default renderer. The [GPU terrain compositor](gpu-terrain.md) is the optional, measured rollout for native WebGL2 raster compositing and future shader effects.

The compiled view catalog supplies the Demo and the public `mountAtlas` controller. They share gesture, tile and rendering logic. The Demo wrapper owns its navigation and search. The mount owns per-view state and supports explicit teardown even when multiple maps share a release. [Controller API](api.md#browser-map-controller-p1)

## Data and geometry for new maps

| Entity | Required treatment in new contributions |
| --- | --- |
| Identity and provenance | Keep a stable feature ID and localized names, source, edition and coverage. Locate the feature separately in each published view. Stable identifiers survive moving the world's presentation layout. |
| View and layers | Give each world, regional edition sheet or scene its own coordinate bounds and identity. Separate a visual layer such as terrain or route styling from a navigable floor or era with its own view. Record which map features are indexed but unmapped. |
| Terrain and LOD | Keep authored vertices, terrain classes and ordered patches independent of the camera. Use a schematic overview, region-level places and route labels, then tiles and local details as space permits. Preserve independent shallow water, Dive water, inland basins and underwater terrain metadata where supported by the source. |
| Connectivity | Record edge endpoints, travel mode, allowed direction, condition IDs and source. Store a geometry reference separately. Connect floors or views only through published endpoints. Add junctions only at documented connections. |
| Extensions | Treat custom markers, lines, and zones as namespaced annotations. Built-in features and host annotations share world or view coordinates for rendering and hit testing. The edition graph and its source records remain owned by the atlas compiler. |

The compiled manifest replaces hard-coded knowledge of which regional sheets exist. It points to the catalog and a per-view manifest of bounds, source and coverage, placements, terrain layers, chunk index and known transfers as these become available. Keep the authored formats and compiler output under Rust tests. Validate IDs, layer references and bounds once at build time and validate the relevant published schema at the loading boundary. When a feature moves in a later release, retain its ID. Record genuine removals, replacements or splits in coverage notes and add an alias only when the same identity survives.

World and regional coordinates refer to an atlas layout. A travel distance or ETA can describe a single view's grid if the data supports it. Cross-view units and geographic distances require a published scale basis. Reuse PokéAPI identifiers as optional references to the encounter index with its own version and source. [Coverage matrix](region-coverage.md)

## Terrain style, curves and minimaps

The [terrain style file](../data/world/terrain-style.json) defines the palette, edge and texture ink, motif, and per-map rounding and grain. Map keys cover the world, all nine overview regions, the eight edition sheets, and each local scene. Coast, contour, and route radii use world units on the overview and cells on edition and local maps. Grain controls pattern scale. The layer menu toggles textures separately from terrain. The minimap reuses the active view's terrain and routes and draws a frame around the visible area.

Vector motifs now cover eleven types with resolution-aware texture caches. At town scale, the visible crop of a surface inset is redrawn from its vector paths. [Town exteriors and texture coverage](town-buildings.md)

The [world terrain](../data/world/terrain.json), [edition layouts](../data/world/regional-layouts/) and [local scenes](../data/world/scenes.json) remain the editable geometry. Terrain curves trim only a fraction of each neighboring edge. Route curves preserve the authored endpoints, junctions and named anchors. The regional route hit test follows the drawn curve. The build still publishes the authored cell classifications for chunk readers.

Geographic detail links frame the edition sheet. Every named place in each linked scene must have the same stable ID inside the corresponding sheet bounds. The build publishes their exact world anchors and rejects an incomplete registration. The world map and minimap use the sheet's coastline, terrain and paths throughout zoom. Standalone scene views keep their published local coordinates. Regional highlights fade out before the close view. [Registration audit and release checks](map-fusion-review.md)

The HGSS terrain references are Kanto's broad lowlands, Johto's land connection at Tohjo Falls, and the cold high ground near Mt. Silver. The sheet distinguishes snow around the summit. For Emerald, Hoenn's mainland, offshore islands, dive waters and active Mt. Chimney guide the authored layers. In both sheets the exact outlines, terrain extents and relief are original schematic geometry. [Kanto guide](https://www.pokemon.jp/special/moyadoga/guide/world1.html) · [Johto guide](https://www.pokemon.jp/special/moyadoga/guide/world2.html) · [Nintendo HGSS guide](https://www.nintendo.com/eu/media/downloads/migration_1/BROCHURE_POK_GOLD_SILVER_EN.pdf) · [Hoenn guide](https://www.pokemon.jp/special/moyadoga/guide/world3.html) · [Emerald edition](https://www.pokemon.com/us/pokemon-video-games/pokemon-emerald-version)


The procedural ocean uses the authored coasts to draw depth bands, with an atlas-aligned field of swell marks. Its shading is decorative. The renderer caches the ocean and overview terrain, keeps at most two cached regional terrain images, and returns to vector terrain at close zoom. Route strokes, marker labels, selection, hit tests, and overlays remain live above the terrain. The minimap follows the same layer visibility.

For new shared boundaries, see the [cartography design](evidence-led-cartography.md#terrain-geometry-hydrology-and-presentation) for topology-safe clipping, unconfirmed edges, protected anchors and minimap parity.

### Ocean release benchmark

The comparison uses commit `2627106` and the API 1.4 build on the same arm64 Mac with headless Chrome. Cold runs used gzip, 55 ms latency and 1.6 Mbps download. The table reports the median of six cold loads per build and p95 over 129 pan-and-zoom frames after warm-up. Draw time measures CPU submission, while frame intervals include browser scheduling.

| Metric | Desktop baseline → API 1.4 | 360 px, DPR 2 baseline → API 1.4 |
| --- | ---: | ---: |
| Cold time to first usable map | 1247 → 971 ms | 1246 → 972 ms |
| Initial renderer data requests | 7 → 2 | 7 → 2 |
| Overview p95 draw time | 1.5 → 0.7 ms | 1.6 → 0.5 ms |
| Regional p95 draw time | 0.9 → 0.7 ms | 1.0 → 0.8 ms |
| Close zoom p95 draw time | 1.6 → 2.0 ms | 1.4 → 1.5 ms |
| Frame interval p95 across all three workloads | 16.7 → 16.7–16.8 ms | 16.7–16.8 → 16.7–16.8 ms |

The compressed renderer data changed from 63,029 to 63,523 bytes. These are browser measurements on the development Mac.

## Loading, visibility and interaction

- Load the world shell and geometry first. Load the compact catalog, regional sheet, local scene, and visible chunks on demand. Cache shared assets by release and view identity while keeping per-map camera and state isolated. A late, failed or cancelled view load cannot replace the last committed view. Release view-local requests and draw resources on navigation and teardown. A failed terrain chunk remains a visible coverage or loading gap over the schematic layer.
- Draw terrain before transport and host annotations. Use deterministic ordering by layer, overlay group order, and feature order. Topmost eligible hits win, including for keyboard-equivalent selection. Data queries in P2 can return all matches independently of label collision or render visibility. A feature whose label is suppressed by zoom remains reachable through search. Hidden floors and eras stay out of active hit tests and visible rendered queries.
- Pointer and keyboard commands use the same transitions. Single activation for selection, double-click or keyboard Enter for the published next view, and back returns to the prior view and camera. Existing gesture thresholds, pinch behavior and Escape remain available through the shared controller. Switching editions or opening a floor keeps selection only when that feature is represented in the destination. Requests and events use stable feature references so a host can keep an external sidebar synchronized.
- Keep the existing compressed initial app, Wasm and map budget of 250 KiB. Measure against the terrain-cache target of 48 MiB and the p95 pan and zoom frame target of 33 ms at 360 × 800 CSS pixels and DPR 2 before raising complexity. Record loading time, largest decoded cache, and frame timings on desktop and a representative phone. Test CSS pixel transforms across zoom and display densities. [Expansion performance targets](atlas-expansion-plan.md#terrain-resolution-and-loading)

## Higher-level capabilities

| Capability | Proposed behavior | Milestone |
| --- | --- | --- |
| Layers, floors and editions | Discover compiled view layers, toggle terrain and route groups, filter by travel mode, and transition through a known entry or switch edition with a stable feature identity. The host can set an initial state and read changes. | P2 |
| Spatial inspection | Query the active view over a bounds rectangle, inspect rendered features at a container pixel, and subscribe to viewport or hover changes. Give raw data queries their own named scope and report partial coverage. Add clustering or density hints only where the number of markers requires it. | P2 |
| External annotation feeds | Extend atomic overlay replacement with stable diff updates, named icons or trusted marker presenters. Allow a registered per-view data provider in P3 with cancellation, validation, release identity and tile budgets. | P2–P3 |
| Route planning | Calculate routes over verified edition edges, respecting travel modes, direction, unlocks and explicit departures or transfers. Expose result legs, transfers, sources, and coverage. Keep user annotations outside canonical routing. | P3 |

P3 route requests take a source, destination, edition context, enabled modes, and known prerequisites. Results distinguish a verified path, a blocked path with known missing requirements, and no verified path in the available graph. Carry `complete` or `partial` graph coverage so incomplete research does not imply exclusion. Check features that have multiple entrances and preserve the direction across a transfer. Keep simple routing in the client or worker until measurements justify a Wasm batch ABI. Maintain tests for the Johto–Kanto crossing, the two levels of Hoenn Route 110, and the Route 126 descent and return.

## Implementation plan

P0 records the contract. P1 is the required integration release. P2 and P3 extend it with independently reviewable changes. Design and all implementation stages are tracked through [#2](https://github.com/GarfieldZHU/Pokeco/issues/2).

| Phase | Deliverable | Acceptance gate |
| --- | --- | --- |
| P0 · Design | Public API contract, data boundaries, and implementation issues. | English and Chinese docs agree on public interfaces, coordinates, versioning, teardown, and coverage. |
| P1 · Usable API ([#31](https://github.com/GarfieldZHU/Pokeco/issues/31)) | Version discovery and ESM/types; separate Wasm loader and ABI v1; headless search and view catalog; browser mount, camera, selection, basic overlays, and event subscriptions. | CI builds the docs example, checks the ABI and manifest, and renders the same regional view in the Demo and a host example under a subpath. Verify search, overlays, keyboard and touch behavior, 360 px layout, two instances, cancellation/teardown, and release mismatch handling. |
| P2 · Advanced atlas ([#33](https://github.com/GarfieldZHU/Pokeco/issues/33)) | Add the iframe bridge, layer and edition controls, spatial queries, and overlay extension hooks. Pilot a surface-to-underwater switch with [#7](https://github.com/GarfieldZHU/Pokeco/issues/7). | Tests cover ignored unexpected iframe senders, keyboard-accessible overlays, hidden layer hit exclusion, coordinate parity for queries, and origin/return endpoint continuity across scenes. Report desktop and phone performance. |
| P3 · Large maps and route planning ([#35](https://github.com/GarfieldZHU/Pokeco/issues/35)) | Evidence-aware route planning, extension data providers, optional worker or batch Wasm capabilities, and edition-scale navigation as the [map catalog](https://github.com/GarfieldZHU/Pokeco/issues/15) expands. | Verify route conditions, directions, layers and unknown coverage; benchmark larger editions and provider cancellation. Test backwards-compatible clients and version/capability negotiation from a pinned release. |

Map data work can continue while the API is built. A new sheet intended for the P1 API needs stable IDs, edition and coverage metadata, and its own bounds. A navigable dive, cave or floor intended for P2 needs documented entry and return nodes. A route intended for P3 needs a verified graph edge and its conditions as well as a visible line. Update the [map expansion issue](https://github.com/GarfieldZHU/Pokeco/issues/15) and regional plan when a dataset advances one of these fixtures.

## Renderer benchmarks

The browser batches route-stroke hit tests and screen label collision checks in Rust/Wasm. Routes are packed from rounded cell geometry and reused across queries. Label collision checks use screen rows to limit comparisons. The Canvas renderer measures and draws text and keeps the existing label priority. Geometry ABI 1 still supports the standalone projection and snapping functions, and older Wasm modules use the JavaScript fallback.

Measured against the published `8225643` build with macOS arm64 Chrome 158. Each result is the median of three runs with 20 warm-up and 80 sampled frames per workload. Each sampled frame includes 40 rendered-feature queries over the viewport. Both versions returned the same ordered hits in all workload samples. Draw is CPU time in the Canvas submit callback, and frame interval is measured with `requestAnimationFrame`.

| CSS width | Workload | 40 queries p95, before → after | Mean draw + queries speed-up | Draw p95, before → after |
| --- | --- | --- | --- | --- |
| 1366 | Overview | 1.5 → 0.4 ms | 2.3× | 0.5 → 0.5 ms |
| 1366 | Regional | 8.5 → 1.0 ms | 7.2× | 0.7 → 0.9 ms |
| 1366 | Close-up | 8.1 → 1.0 ms | 8.0× | 0.3 → 0.5 ms |
| 360, DPR 2 | Overview | 1.5 → 0.4 ms | 2.6× | 0.5 → 0.5 ms |
| 360, DPR 2 | Regional | 8.4 → 0.9 ms | 7.2× | 0.9 → 1.4 ms |
| 360, DPR 2 | Close-up | 8.1 → 0.9 ms | 8.5× | 0.3 → 0.4 ms |

Frame-interval p95 was 16.7–16.8 ms before and 16.7 ms after. The Wasm transfer increased by 9.6 KiB in gzip. The 360 px run uses desktop Chrome's mobile emulation.

Run the comparison with `node scripts/check-atlas-browser.ts /path/to/baseline/dist` after building both versions. CI runs `node scripts/check-render-geometry.ts` to compare published Wasm results with the fallback and runs the browser script without a baseline to verify behavior at 320, 360 and 1366 px.
