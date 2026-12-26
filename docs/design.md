# Pokéco atlas and Pokédex design

English | [中文](../zh_CN/docs/design.md) · [Project README](../README.md)

[Platinum field survey and building reservations](sinnoh-survey.md)

[Sinnoh surface design](terrain-texture-plan.md#sinnoh-surface--platinum) covers the Coronet height field, snowfields and marshes, sources, transitions and tile checks.

The browser SDK, standalone Wasm geometry, and embed contracts are in the [atlas API design](api.md). The [map design and implementation plan](map-design.md) connects those interfaces to regional content, custom overlays, layers, spatial queries, and routing. The Rust workspace splits shared primitives (`rust/core`), the online world compiler/Wasm (`rust/world-core`), and the dedicated vector map editor Wasm/CLI (`rust/editor`, `MapOverrideV1` contract in [vector editor design](vector-editor-design.md)).

## Product scope

Pokéco is a browser-based atlas and Pokédex that can be embedded in a blog. The world overview leads to regions, towns, landmarks, and detailed maps. The Pokédex searches every species and form in the pinned upstream snapshot. The [coverage matrix](region-coverage.md) tracks core titles, DLC, spin-offs, and other works according to the available evidence.

A `catalogued` entry is indexed. A `schematic` region has browsable original geometry. A `reviewed` scene has had its locations and connections checked against a specific edition. All nine core regions have schematic maps. The Johto–Kanto border is the first tile scene and illustrates the verified topology with independent cartography. Announced regions stay in the index until there is enough evidence to place them.

The [evidence-led terrain and map expansion design](evidence-led-cartography.md) specifies how reviewed Pokémon geography, original cartography, and computed presentation work together. It sets the next HGSS and Emerald pilots and records the alohayo-world methods they use.

## Geographic and version model

| Layer | Responsibility | Published API 1.10 coverage |
| --- | --- | --- |
| World overview | The 1440 × 900 logical sheet places the nine core regions. Each `placement = [x, y, w, h]` is a presentation rectangle. | Nine selectable regions |
| Regional geometry | Coastlines and landmarks use local coordinates in `[0,1]` from the top left. The renderer projects them into the overview. | Eight edition sheets span nine core regions |
| Local tile scene | The scene owns its own integer cell grid, ordered terrain layers, route geometry, and version label. | Embedded surface detail and independently accessible scenes |
| Places and routes | Places have stable local IDs and optional PokéAPI IDs. Connections carry a mode and a source. | Edition routing graphs with cited conditions and directions |
| Insets and other works | The `parent` and `role` fields describe off-map areas, eras, portals, and works. | Published insets plus indexed, unplaced settings |
| Floors and editions | Independent views or registered overlays describe floors, settings and editions. | Shared-grid depth, local floor and independent portal views |

[`atlas.json`](../data/world/atlas.json) stores stable locations and edges. [`layout.json`](../data/world/layout.json) owns presentation coordinates and [`geography.json`](../data/world/geography.json) indexes reviewed sources and relationships. The Rust build combines them into the browser atlas. [`terrain.json`](../data/world/terrain.json) stores local overview geometry and [`scenes.json`](../data/world/scenes.json) stores tile scenes. See the [geography review](world-geography.md) before editing the overview. Keep PokéAPI IDs in their own namespace. Cite the title, edition, and source for new locations and routes. Record restrictions and conditions when the source provides them.

Keep Kanto and Johto adjacent. Blueberry Academy belongs to Unova, while Kitakami stays geographically unplaced. Hisui and Sinnoh can share place identities across separate era scenes. Use insets for the Sevii Islands, the Isle of Armor, and the Crown Tundra. Show links into Ultra Space and Hyperspace Lumiose at their entrances. Give interiors and other floors their own scenes, and index spin-offs and animation by continuity.

## Tile scene format

| Field | Meaning |
| --- | --- |
| `size` | Width and height in cells. The border uses 160 × 96 cells, rendered at 16 × 16 native pixels per cell for a 2560 × 1536 canvas. |
| `layers` | Terrain ordered from background to foreground. Integer polygon vertices sit at cell boundaries. The last polygon containing a cell center determines its terrain. |
| `routes` | Orthogonal waypoints on cell centers. Each segment has a travel mode and an odd width in cells. The sample distinguishes land, Surf, and cave segments. |
| `places` | An existing `region-id/place-id` with a scene-local cell. Labels come from the atlas. |
| `regions`, `edition`, `sources` | Region entry points, the reference edition, and sources for the depicted geography. |

The border depicts Johto to the west, Kanto to the east, and a shared ridge containing Mt. Silver. The southern connection follows New Bark Town, Route 27 and Tohjo Falls, then Route 26. The detail retains its native cell coordinates, and the world map projects the surface scene through its declared footprint and guides. Moving a region updates the projected placement.

The browser reveals and redraws embedded surface detail as the camera approaches. Independent scenes remain accessible through their own views. The Rust validation used in CI checks scene dimensions, references, integer coordinates, terrain types, and route geometry. Terrain, scale, and contour design are original, with the games serving as references for named places and connectivity.

## Normalizing map generations

| Map type | Preserve | Method |
| --- | --- | --- |
| Generations I–IV, top-down and grid-based | Clear route order and landmarks, contrasting Gen III terrain, and layered Gen IV relief | Check node order and orientation. Author original shores, tiles, and routes on square cells. |
| Generations V–VII, fixed-view and partly 3D | Distinct cities and island chains | Anchor places by orientation and adjacency. Split dense cities, loop roads, or islands into local scenes. |
| Generations VIII–IX, open areas | Waterways, elevation and exploration structure | Use verified overhead views and non-collinear control points. Normalize to north-up 2D, quantize elevation, and model caves and vertical links as separate topology. |

World placement is cartographic and provides no geographic distance scale. Local scenes use square tiles and independent scales. Render terrain and symbols with pixel geometry and keep text in regular browser fonts. At world scale, prioritize region labels. At local scale, show individual places, terrain cells, and route modes.

## Pokédex and data pipeline

- `data/pokeapi/` tracks the license and manifest with the source commit, byte sizes, and per-file SHA-256 checksums. `scripts/sync-pokeapi.ts --restore` downloads the original `data/v2/csv` bytes and verifies them before installing the local snapshot. Monthly updates download one archive from a specific commit and submit a pull request after verification.
- The build joins species, varieties, forms, types, and localized names by stable IDs. It makes a compact JSON index available on demand for searches by number, name, generation, or type. Species numbers and form IDs use separate fields.
- The Pokédex opens each species by national number, for example [Eevee](https://garfieldzhu.github.io/Pokeco/#pokedex/133). It loads a profile per species with six base stats, abilities, flavor text, a species-level evolution tree, and learnsets grouped by variety, game edition, and learning method. The shared move catalog supplies type, category, and snapshot values for power, accuracy, and PP. The list of editions reflects the learnset records available in the snapshot.
- Profile artwork is served by [PokéAPI Sprites](https://github.com/PokeAPI/sprites). The profile tries the selected variety's artwork and then its sprite. Missing variants show a placeholder. The Pokémon imagery belongs to its respective rights holders.
- The published encounter index links locations and editions. An encounter joins `location → location_area → encounter → pokemon → species` and can be filtered by edition, method, conditions, and level. Use `no_source_data` for missing coverage. Record confirmed unavailability separately.
- Offline analysis can load the same CSV snapshot into SQLite with local import tools or produce Parquet for DuckDB. The browser loads static JSON as needed to keep the approximately 57 MB upstream CSV snapshot out of the initial transfer.

The build publishes a versioned data index and validates source, placement and topology joins in CI. The [map data handbook](map-data.md) describes ownership, coordinate transforms, custom inputs and reproducible SQL.

## Web architecture

| Option | Decision |
| --- | --- |
| Rust/Wasm, Canvas 2D, HTML, and TypeScript | Current stack. Rust owns data validation and geometry helpers. Canvas renders maps. The DOM provides keyboard controls, forms, and accessible labels. |
| Leptos / Yew | A possible option if the interface grows complex. |
| WebGL/WGPU and tile streaming | Planned for close-up synthesis (`>= 16 px/cell`): keep pre-baked L1–L8 rasters for overview/regional zoom and use [Field Pack v1 + WebGL2 / Rust-Wasm procedural synthesis](procedural-terrain-architecture.md) for L16/L32/L64+ without full-sheet raster bloat. |
| Leaflet / MapLibre | Suitable for standard tile systems. This atlas has independent local coordinates and a synthetic world placement. |

The Wasm projection exports use a numeric ABI. The frontend uses relative asset URLs so static deployments and iframe embeds work under subpaths. The initial compressed budget is 250 KiB for the app, Wasm, and map combined, with 180 KiB for the on-demand Pokédex. Check pointer and keyboard navigation, 360 px layouts, and parity between searchable species and the pinned snapshot before release.

The demo shell (`main.ts`) coordinates navigation and locale. `atlas-app.ts` owns the map UI and ecology panel. `pokedex-app.ts` owns the Pokédex and is imported on first navigation to it. `map-camera.ts`, `map-hit-testing.ts` and `map-minimap.ts` own the camera math, place hit policy and minimap cache, respectively. Browser automation uses the explicit webdriver-only demo entry and typed renderer diagnostics. Tests inspect cache snapshots and observe paint timing without altering renderer internals or rewriting shipped modules.

The build uses a process-scoped promise cache for each pinned CSV, a compiler-only Rust feature for native validation, and bounded batches of 64 profile writes and release file hashes. Pokédex generation and Wasm compilation run concurrently. Catalog registration, transfer validation, localization and routing publication have separate functions. In a same-machine warm build against `d916819`, the baseline took 15.1 seconds and the refactor took 13.4 seconds (single samples). The gzip-compressed initial JavaScript modules decreased from 102,062 to 100,310 bytes with the Pokédex shell deferred. Generated catalog, encounter, Pokédex and Wasm assets matched the baseline. [Issue #108](https://github.com/GarfieldZHU/Pokeco/issues/108)

## Delivery plan

| Phase | Deliverables | Acceptance |
| --- | --- | --- |
| P0 | Snapshot, validation, CI, monthly updates, region index, and contribution guidance | Reproducible builds and retriable snapshot updates |
| P1 | Johto–Kanto crossing, Hoenn sea and underwater connections, Paldea and Area Zero | Source-backed places and routes, independent scenes, shared navigation |
| P2 | Core regions and DLC, alternate editions, floors, and encounter lookup | Review per-title coverage and expose gaps in the index |
| P3 | Spin-offs, animation, and card-game catalogues with local scenes | Each scene identifies its work and evidence |
| P4 | Map contribution workflow, profiling, and embed documentation | Static deployment, keyboard and touch checks, recoverable data updates |

## References

- [PokéAPI repository](https://github.com/PokeAPI/pokeapi) · [API documentation](https://pokeapi.co/docs/v2)
- [Pokémon Center region map poster series](https://www.pokemon.com/us/news/adventure-from-kanto-to-paldea-with-the-pokemon-center-s-region-map-posters)
- [Pokémon asset use guidance](https://support.pokemon.com/hc/en-us/articles/360000634094-Can-I-use-Pok%C3%A9mon-images-or-materials)
- [Rust and WebAssembly guide](https://rustwasm.github.io/docs/wasm-bindgen/)
- [Johto geography](https://bulbapedia.bulbagarden.net/wiki/Johto#Geography) · [Route 27](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_27) · [Tohjo Falls](https://bulbapedia.bulbagarden.net/wiki/Tohjo_Falls) · [Route 26](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_26)
