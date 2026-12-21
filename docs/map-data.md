# Atlas data handbook

English | [中文](../zh_CN/docs/map-data.md)

## Authoritative inputs and provenance

The atlas owns its editable map inputs under [`data/world/`](../data/world/). The build publishes an input ownership list and versioned data index. Edit the file that owns a fact or drawing, then rebuild. A dataset export and a rendered atlas may use the same feature ID with different coordinates.

| Information | Where to edit | How to interpret it |
| --- | --- | --- |
| Places, parent regions, world links | `atlas.json`, `geography.json` | Names, known relationships and bibliographic records. `geography.json` qualifies the strength of each relationship. An unnamed position stays unknown. |
| Version-specific traversal | `editions/*.json` | Places, route nodes, path direction, modes, prerequisites and source keys. An `unreviewed` connection is excluded from verified route planning. |
| Paper-map geometry | `layout.json`, `terrain.json`, `regional-layouts/*.json`, `scenes.json` | The project authors the layout, contours, land use, linework and cells. Sources support the named places, topology or landscape type described by the claim. |
| Registration and view transitions | `world-sheets.json`, `surface-details.json`, `view-transfers.json`, `layer-transfers.json` | The compiler projects registered features. Layer transitions store directions and requirements independently from story route edges. |
| Look, footprints and language | `terrain-style.json`, `town-buildings.json`, `map-names-ja.json` | The original materials and footprints use references for identities and roles. The PokéAPI snapshot supplies names where possible. Reviewed names and atlas-authored descriptors have their own coverage report. |
| Ecology | `encounter-anchors.json`, `encounter-location-aliases.json`, [PokéAPI snapshot](../data/pokeapi/manifest.json) | PokéAPI version, method, condition and encounter records retain upstream IDs. Atlas anchors and aliases are curated. An encounter record does not identify an exact spawn tile. |
| Edition audit | [`coverage-evidence.json`](../data/world/coverage-evidence.json) | Each reviewed claim records the game or DLC, source, coverage status, IDs and known limitation. |

Official Pokémon and Nintendo materials, game text and walkthroughs, Bulbapedia, Serebii and other references are cited where used via the released `sources` table and [geography review](world-geography.md). The table records the purpose of each citation. A `feature-metadata` or `scene-metadata` citation is contextual. A `coverage-claim` row states the specific fact and its limits. `route-topology`, `route-requirement`, `world-topology` and `transfer-requirements` record how the reference is used. The `basis` is null where the citation has no explicit evidence classification. The source titles and basis in `world-geography.json` come from the editable geography registry.

Third-party references supply facts and names. Pokéco publishes original schematic geometry and terrain textures. Code follows the [repository license](../LICENSE) and the pinned [PokéAPI data license](../data/pokeapi/LICENSE.md) covers the snapshot. See each external reference for its own terms. Record the license with any new externally authored asset.

An encounter place with edition-dependent geometry uses `encounter-location-placements.json`. Each row links an upstream location slug, an atlas feature, and a source. Assign the verified game slugs separately for each existing view. The published encounter index stores those game IDs in `versionIds` on the placement and keeps `placementSource` on the location. With a specific game selected, the map and coverage report only count compatible placements. In a view marked `region`, the marker represents the documented location, such as a cave entrance. Detailed spawn tiles are unverified.

Supplemental encounter sources live under [`data/encounter-sources/`](../data/encounter-sources/). `encounters/index.json` publishes `supplementalSources` with a source identifier, record ID interval, immutable revision, license and manifest path. Match a record's first tuple field against its source interval for provenance. Real PokéAPI edition IDs remain unchanged. The three reserved Scarlet/Violet family IDs (`90001`–`90003`) carry `scope: 'edition-family'` and `versionIds` describing the related editions, while preserving uncertainty about exact-version wild availability. Use `coverage.json` for per-source and per-version counts, `missingSpeciesEvidence` for factual species relationships, and `missingPlacements` for location/version pairs awaiting reviewed coordinates. See the [source and crosswalk guide](pokedex-ecology.md#data-and-navigation).

The encounter build prefers the pinned display strings. When those are unavailable it applies the bilingual descriptions in [encounter-terminology.json](../data/world/encounter-terminology.json), joins translated species names, or formats numeric conditions and numbered floors. Read `encounters/locale-coverage.json` alongside the encounter index. It reports per-language counts for methods, conditions, areas and editions. The counts distinguish labels supplied by a dataset, reviewed descriptions or formats, and unresolved fallbacks. Named areas without a checked translation remain in English.

### Coverage states

The edition audit uses four states. `mapped` means a named claim is represented in one or more map views at the documented level of detail. `indexed` means the place or version difference is identifiable from a source and no geometry is claimed by that row. `dynamic` means the result depends on a game variant, event state or generated choice. `pending` marks a reviewed gap awaiting further evidence or drawing. An audit status applies to its claim, including its `limitation`. The feature catalog separately uses terms such as `schematic` and `catalogued` to describe atlas representation.

For proposed per-shape evidence references, inspectable terrain and future data quality checks, see the [evidence-led cartography design](evidence-led-cartography.md#proposed-discovery-contract).

## Release index and API

`api/v1/manifest.json` advertises `atlas-data.v1` and an optional `data` path, introduced in API 1.10. A host can follow that path from the versioned asset base, then fetch individual tables. The Demo and SDK continue to load their usual render assets. The analytical tables and DuckDB add zero requests to the default browser flow.

```js
const discoveryUrl = new URL("./api/v1/manifest.json", atlasBase);
const manifest = await fetch(discoveryUrl).then(response => response.json());
const assets = new URL(manifest.assetBase, discoveryUrl);
if (manifest.capabilities.includes("atlas-data.v1") && manifest.data) {
  const index = await fetch(new URL(manifest.data, assets)).then(response => response.json());
  const coverageUrl = new URL(index.tables.coverage.path, assets);
  // A static, UTF-8 JSON object per line.
  const text = await fetch(coverageUrl).then(response => response.text());
  const claims = text.trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
  console.table(claims.filter(row => row.issue === 7));
}
```

The index includes `schemaVersion`, exact row counts, relative table paths, an editable input registry, and asset paths for full-detail routing, encounter coverage, buildings, terrain and renderer transforms. Pin the release ID across comparable fetches. Each published version is immutable by content hash. For interactive queries use `client.getFeature`, `client.getView`, `client.queryFeatures`, and `client.planRoute`; the [SDK manual](api.md) describes limits, configuration, localization and host overlays.

| Table | Join keys and fields |
| --- | --- |
| `features` | `id` is the stable atlas ID. Contains classifications and `en`, `zh`, `ja`. |
| `placements` | `feature_id → features.id` and `view_id → views.id`. A feature can have multiple placements in a single view. `ordinal` is a release-local row order. |
| `views` | `id` is `world`, `region/<sheet-id>` or `scene/<scene-id>`. Contains edition, layer, bounds, space and optional registration. |
| `transfers` | `(from_view, id)` identifies a directed transfer. `to_view` and feature IDs resolve endpoints. `reverse_id` is null for a one-way route. World-published copies share IDs with their source view. `requires` contains condition IDs for each direction. |
| `geometry` | `view_id`, explicit `space`, `kind`, `subtype`, and arrays of coordinate pairs. `feature_id` is optional for unnamed shapes or routes. |
| `sources` | `url`, citation `subject`, `relatesTo`, and optional `title` and `basis`. The meaning of `subject` depends on citation purpose. |
| `coverage` | `id`, `issue`, `edition`, `subject`, `status`, `basis`, `source`, `claim`, `limitation`, with arrays of view and feature IDs. |
| `routing_editions`, `route_nodes`, `route_ways`, `route_conditions` | Join by edition ID, then by node, feature or condition ID. A way stores an ordered list of node IDs, an ordinal for paths of the same feature, direction, mode and source. |
| `world_links` | Named overview connections with endpoint feature IDs, mode and source. |

On a local Node.js 24 run, 192 bounding-box queries across eight regional sheets and four scenes returned identical results before and after the per-view index. The median of six warmed runs of 5,760 queries fell from 448.7 ms to 123.3 ms (3.64× throughput). This measures the SDK query path, including cloned results, independently from browser rendering.

### Edition inventory

Read `assets.editionInventory` from the release index to fetch the machine-readable inventory for the eight routing editions. Each edition records its PokéAPI version group and version IDs, regional sheets and related scene keys, and the original source URL for every inventoried place or connection. Place status follows the published placements in that edition. Only `mapped` rows have view keys. Route ways retain every path’s direction, mode, ordered node IDs, and requirements, including paths still marked `unreviewed`. Resolve node coordinates via `route_nodes`. For editions outside the routing inventory, read the claim-level `coverage` table.

### Coordinates and calculations

All planes have their origin at the top left and Y increases downwards.

- `world-logical` is the designed world plane, in logical units. The compiler projects a normalized overview point `[u,v]` into its authored rectangle `[left,top,width,height]` as `[left+u*width,top+v*height]`. The ridge position and registered sheets follow declared layout constraints. Distances in this plane cannot be converted to kilometres.
- `sheet-cells` and `scene-cells` have local planar coordinates. Authored terrain vertices are already on cell boundaries. Route vertices in the analytical geometry table are cell indices; add 0.5 on each axis for the center line. API place anchors already include that half-cell offset. Runtime curves, smoothing, textures and terrain tiles remain in their native assets.
- A registered layer exposes world-space placements and view bounds. Its geometry audit keeps original `scene-cells` so edits can be traced. For either local coordinate axis, use `origin + local * world_units_per_cell` after applying the point role above. An independent inset stores separate `surface_bounds`. Its embedded transform lives in `renderer.json` as `surfacePatches`, including nonlinear guides for anchored surface details.
- A fixed portal to an independent otherworld connects view/feature IDs. Its destination uses local cells. A rotating distortion or roaming cave records hypotheses and references without asserting a permanent anchor.

## Offline analysis

The Node.js 24 CLI uses DuckDB as a pinned development dependency. The database opens in memory, uses explicit column types with NDJSON input, and runs without installing extensions. The atlas release has no database service.

```bash
pnpm install --frozen-lockfile
pnpm run build
pnpm run data:analyze validate
pnpm run data:analyze coverage
pnpm run data:analyze summary
pnpm run data:analyze transfers
pnpm run data:analyze unmapped
pnpm run data:analyze --dist ./dist --sql-file query.sql
```

Use `--dist` to analyze an unpacked versioned deployment or a saved local build. Pass a trusted local SQL file. Results are written as JSON to stdout. DuckDB may serialize 64-bit values as strings to preserve precision. Retain the release ID, SQL and source set with published results.

Create `query.sql` to list regional routes by verified travel mode and cite one record per result group.

```sql
SELECT edition_id, mode, count(DISTINCT feature_id)::INTEGER AS features,
       min(source) AS example_source
FROM route_ways
WHERE direction <> 'unreviewed'
GROUP BY edition_id, mode
ORDER BY edition_id, mode;
```

Use the same command with this query to identify coverage that should have no fixed marker, and retrieve the original claim.

```sql
SELECT issue, edition, subject, status, features, limitation, source
FROM coverage
WHERE status IN ('indexed', 'dynamic', 'pending')
ORDER BY issue, edition, subject;
```

For reproducible repeated analysis across releases, export the small normalized tables locally as Parquet with built-in DuckDB SQL. Then query the outputs using a tool that reads Parquet. The project currently publishes NDJSON and native atlas assets.

```sql
COPY (
  SELECT p.*, f.en, v.space
  FROM placements p
  JOIN features f ON f.id = p.feature_id
  JOIN views v ON v.id = p.view_id
) TO 'atlas-placements.parquet' (FORMAT PARQUET, COMPRESSION ZSTD);
```

## Optional planar editor

The [#55 prototype](https://github.com/GarfieldZHU/Pokeco/issues/55) opens the registered Emerald Route 126 seabed and the independent Ultra Sun Megalopolis. It labels both as schematic and lists their sources. It uses a local copy of [OpenLayers 10.11.0](https://openlayers.org/en/latest/apidoc/) with Draw, Modify, and Snap. The public Demo continues to ship the atlas Canvas/Wasm renderer independently.

After building, put the pinned editor assets in a temporary directory and start the loopback server.

```bash
editor_assets="$(mktemp -d)"
curl -fsSL https://cdn.jsdelivr.net/npm/ol@10.11.0/dist/ol.js -o "$editor_assets/ol.js"
curl -fsSL https://cdn.jsdelivr.net/npm/ol@10.11.0/ol.css -o "$editor_assets/ol.css"
node scripts/atlas-editor.ts --ol-dir "$editor_assets"
node scripts/check-atlas-editor.ts "$editor_assets"
```

Open the local URL and choose a scene and geometry. Drag existing vertices, draw replacement geometry, or enter integer coordinate pairs and apply with the keyboard. Terrain uses cell edges. Routes use cell centers and keep both original endpoints and their order. The exported patch contains the release, scene ID, registered transform, and edited geometry. The apply command writes a new `scenes.json` for review and rejects drift in the authored scene. A subsequent full build checks the edited terrain and routes.

To open a published release, pass `--release <base-url> --commit <full-sha>` when starting the editor or applying the exported patch. Change the authored input with `--world <directory>` when replaying against a checkout of that release.

```bash
node scripts/atlas-editor.ts --apply exported-patch.json --output /tmp/pokeco-scenes-edited.json
```

## Customize and verify

1. Choose one edition, expansion and scope. Add a source key or cite a direct HTTPS reference. Write the narrow factual claim and limitation in the edition audit. If another edition changes the connection, use its own evidence row. Enter a stable name and feature ID. Add localized display names through the language source indicated above.
2. Add source-backed endpoints and traversal in the edition graph. Use directed edges and capability IDs accepted by that graph. Draw region and scene polygons on cell boundaries, place features in valid cells and connect adjacent waypoints orthogonally. Leave uncertain entrances out of fixed geometry. Only use a shared grid for verified map relationships.
3. Pick the display strategy. Keep linked surface detail registered through `surface-details.json`. An inset declares its own bounds without overlap. An alternate edition can use `{"detached": true}` in `surface-details.json`. Its scene must name both an unplaced inset and its mapped parent. The inset remains in local coordinates and is opened from the parent directory. Keep underground water levels aligned to an existing sheet. Use an independent portal for otherworlds. The academy elevator links two independent insets by place IDs. If an entrance returns elsewhere, record a separately named directed edge and conditions.
4. Check the generated topology, sources, coverage and transforms with `cargo test --locked -p pokeco-world`, `pnpm run typecheck`, `pnpm run build`, `pnpm run data:analyze validate`, and the [API/browser build checks](design.md). Check the related map interactions and a narrow viewport.
5. For external data without changing the main atlas, use namespaced runtime overlays and `replaceOverlay` or `patchOverlay` in the [customization guide](customization.md). Use a fork or build with changed inputs when the data changes persistent base cartography. Keep encounter variety IDs, species IDs and form IDs distinct.

## Compare two releases

Use two unpacked Pages builds or local `dist` directories. The comparison checks both release manifests, then uses the existing typed DuckDB views to compare features, views, transfers, evidence and placements. The result records both release IDs and the comparison version. A numeric movement is only reported when the coordinate space and registration match. Movement in world logical units is not a physical distance. The report lists changing dynamic claims separately from fixed placements.

```bash
node scripts/compare-atlas-releases.ts /tmp/atlas-before /tmp/atlas-after --output /tmp/atlas-diff.json
node scripts/compare-atlas-releases.ts /tmp/atlas-before /tmp/atlas-after --format markdown --output /tmp/atlas-diff.md
```

## Library decisions and growth

DuckDB enables typed joins, aggregations, exports and release comparisons directly on built data. It runs offline once dependencies and the dataset are available. No database needs to be maintained by Pages. Later uses include incremental coverage reviews, snapshots, data-quality reports and optional cross-release comparisons. [DuckDB Node API](https://duckdb.org/docs/stable/clients/node_neo/overview)

OpenLayers supports custom planar coordinates and drawing and modification interactions. An optional data editor could load one sheet and export edited points and rings for review. Prototype that workflow against registered scene cells before adding it. The public map already uses Canvas, Wasm, its own keyboard interaction and world-to-detail transform that a second renderer would have to preserve. [OpenLayers static image and pixel projection](https://openlayers.org/en/latest/examples/static-image.html) · [OpenLayers draw and modify](https://openlayers.org/en/latest/examples/draw-and-modify-features.html)

MapLibre GL JS supports custom planar CRS experimentally. Re-evaluate worker tiling or use a local spatial index if many more features make the current Canvas rendering or hit testing exceed a 16.7 ms frame at the 95th percentile in sustained 60 Hz desktop zoom. Verify identical hits, local coordinates, layer toggles and accessible navigation before switching. Keep optional editor and analysis tools out of the Demo bundle. [MapLibre custom CRS](https://maplibre.org/maplibre-gl-js/docs/guides/custom-crs/)

[Chinese and Japanese place-name reference](https://wiki.52poke.com/zh-hans/地点列表) records localized Ultra Space names.

See the [edition data roadmap](atlas-expansion-plan.md#edition-data-roadmap) for work beyond this release.
