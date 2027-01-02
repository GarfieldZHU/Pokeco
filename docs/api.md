# Pokéco atlas API

English | [中文](../zh_CN/docs/api.md) · [Map design](map-design.md) · [Tracking issue #2](https://github.com/GarfieldZHU/Pokeco/issues/2)

**PMTiles v3 (opt-in).** Set `terrainArchive: true` at mount or open `?pmtiles=1#map`. Each textured sheet ships `terrain/<sheet>/tiles.pmtiles` inside the hashed release. Preview and L1 stay loose. L2+ loads the reader lazily, reuses the bitmap cache and groups adjacent ranges up to 512 KiB. Cancellation preserves other consumers. Invalid dimensions, range errors, a changed ETag or a two-second read timeout revert that sheet to individual WebPs for this mount. Retain both sets of files. Cross-origin hosts must expose Content-Range and ETag.

## Wyndon story progress

Choose a stage in the Galar index or open `?wyndon=key#map`. Switching reloads the map and keeps the choice in browser history. Use `createAtlasClient({ manifestUrl, wyndon: 'key' })` for a client scoped to one stage. Restart pagination when switching clients.

| wyndon | Tower and platform labels | Monorail from the plaza |
|---|---|---|
| locked | Rose Tower | Blocked before obtaining the key |
| key | Rose Tower | Available with the key |
| postgame | Battle Tower | Available after the story |

An explicit stage overrides `tower-access` for Sword and Shield only. Omit it to retain the original names and manual prerequisite. The stable ID `galar/battle-tower`, encounter records, main railway and stadium remain unchanged. Platform labels are atlas descriptions based on [Wyndon story events](https://bulbapedia.bulbagarden.net/wiki/Wyndon).

## Unova edition selection

Pass `unova` to `createAtlasClient({ manifestUrl, unova: 'white' })` or choose a version in the Unova index. The demo opens a new document with `?unova=white#map`, so refresh and browser history restore the selected version. API clients keep the choice for their lifetime. Create a new client when switching. Omit the option for the combined index, which adds no overlapping exteriors.

| Value | Visible site at [689,306] |
| --- | --- |
| `black` | [Black City](https://bulbapedia.bulbagarden.net/wiki/Black_City), fewer than four Trainers, Pokémon Center |
| `black-market` | Black City with at least four Trainers, Pokémon Center and market |
| `white` | [White Forest](https://bulbapedia.bulbagarden.net/wiki/White_Forest), Pokémon Center and Mayor’s House |

The demo and client filter the original Black/White site, search and routing. The shared route geometry is drawn once. Building positions are schematic. A resident roster is needed to determine White Forest grass, pools and encounters. The selector never adds species or sequel facilities. Raw catalog files retain both records.

## Where to start

Use the [integration guide](integration.md) for iframe, browser SDK, headless JavaScript, and standalone Wasm setup. Use the [customization guide](customization.md) for overlays, events, filters, and controlled iframe examples. This page documents the API contracts and versioned capabilities.

## Day, night and building lights (1.14)

Check for `time-of-day.v1`, `exterior-lights.v1` and `encounter-time.v1`. See [periods, rendering and evidence](day-night-lighting.md).

```ts
const map = await mountAtlas(container, { client, timeOfDay: 'auto', lightingEnabled: true });
const unsubscribe = map.on('timechange', ({ payload }) => {
  console.log(payload.mode, payload.previousResolved, payload.resolved, payload.enabled);
});
map.setTimeOfDay('dusk', true);
map.setLightingEnabled(false);
const { resolved } = map.getTimeOfDay();
unsubscribe();
```

A new map defaults to day with lighting off. Modes are `auto | morning | day | dusk | night`. The one-argument setter preserves the switch. With 1.14 a second argument updates both fields atomically and emits at most one event. Invalid inputs return `INVALID_ARGUMENT` without changing state. The controlled iframe accepts `await frame.request('setTimeOfDay', 'dusk', true)`. With 1.13 set mode and switch separately.

```ts
const key = { sheetId: 'hgss', ref: { namespace: 'pokeco', id: 'johto/elm-lab' } };
map.updateBuildings([{ op: 'patch', key, changes: {
  style: { lights: [
    { at: [0.26, 0.78], radius: 0.22 },
    { at: [0.74, 0.78], kind: 'warm' },
  ] },
} }]);
map.setTimeOfDay('night', true);
```

`ExteriorStyle.lights` takes up to eight emitters. Coordinates in `at` are fractions of the fitted image rectangle from its upper left, both in [0,1]. Radius is a fraction of its shorter side in (0,1], default 0.21. Kinds are `warm` (default), `lighthouse` and `portal`. An empty array turns the lights off. Pass `null` to reset the profile or omit the property to preserve it. Cave mouths never glow. The existing building batch validates all updates atomically.

```ts
const conditions = encounterTimeConditions(index.conditions);
const { mask, evidence } = encounterTime(row, conditions, index.duskVersions?.includes(row[3]));
const visible = (mask & periodMask(map.getTimeOfDay().resolved)) !== 0;
```

Import these three helpers from the same SDK release. Use `encounters/index.json` under the asset base for `index` and an encounter row from a location or species file. Morning, day, dusk and night use bits 1, 2, 4 and 8. Location `timeByVersion` stores the union per version for prefiltering. Evidence is `restricted | unrestricted | detailed | unknown`. If the version is absent from `timedVersions`, indicate missing time data. `dayFallbackVersions` lists editions that share the day condition at dusk. Retain records for legacy indexes without time fields.

## Road styles (1.13)

Check for `road-style.v1`. Omit `roads` for the classic map. The SDK and controlled iframe accept `setRoadStyle` as a full replacement. Await it before picking. Unknown targets and invalid values reject with `INVALID_ARGUMENT` and leave the current rendering intact. A missing renderer reports `ASSET_UNAVAILABLE`.

```ts
const map = await mountAtlas(container, {
  client,
  roads: {
    mode: 'surface',
    width: 1.08,
    sheets: { platinum: { density: 1.2 } },
    features: { 'hoenn/route-113': { material: 'ash' } },
    segments: { 'johto/route-29:walk:258,334>289,334': { color: '#d9b579' } }
  }
});
await map.setRoadStyle({ mode: 'schematic' });
await map.setRoadStyle({ mode: 'legacy' });
```

Overrides apply per field in global, sheet, feature and segment order. Only the top level accepts a mode. Core `width` is 0.45–2 cells, each `shoulder` 0–0.25 cells, `density` 0.25–3 and `color` a `#RRGGBB` string. Clearance may reduce actual width. Materials are `earth gravel stone wood steel ash sand snow grass cycle`. Read `sheets[].segments[].key` from `roads.json` under the manifest's `assetBase` for land segment overrides. See the [road system](road-system.md).

## Discovery and compatibility

Publish `api/v1/manifest.json` at the deployment base. It identifies one release and carries `apiVersion` (SemVer), `schemaVersion` (compiled data), `geometryAbi` (numeric Wasm ABI), `releaseId`, `assetBase`, and relative paths `entry`, `types`, `wasm`, `catalog`, and `views`, plus a list of versioned `capabilities`. Resolve `assetBase` against the manifest URL and all asset paths against that base. Resolve and validate paths before use. All files of one session come from the resolved release base. A self-hosted release keeps its own pinned copy. If a hosted update removes an older asset before a running session can fetch it, report `ASSET_UNAVAILABLE` and let the host restart from fresh discovery.

```ts
interface AtlasManifestV1 {
  apiVersion: string;
  schemaVersion: number;
  geometryAbi: number;
  releaseId: string;
  assetBase: string;
  entry: string;
  types: string;
  wasm: string;
  catalog: string;
  views: string;
  data?: string;
  capabilities: readonly string[];
}
```

An additive API change bumps the minor version. A breaking contract gets a new major discovery path. A receiver rejects an unsupported data schema or geometry ABI before activating the map. A capability identifies optional operations independently of the discovery version. Asset hashes identify builds, and the underlying HTML, JSON internals, and Canvas renderer are private. The public contracts are this API, the discovery format, the versioned Wasm exports, and the versioned data tables.

API 1.2 advertises `continuous-world.v1`. The world camera draws published regional sheets at their world placement using the same coordinates as the world entries in the feature catalog. Zooming preserves `{ kind: 'world' }`. The regional views remain available for hosts that need sheet-cell coordinates. A release asset named `map-inventory.json` lists the snapshot's location and area IDs, including records that have no geometry.

API 1.3 advertises `terrain-style.v1`. The renderer loads the release’s terrain style and exposes `terrain:textures` as a child of `terrain`. The style changes rendering while preserving the coordinate, topology and transfer contracts.

[Grass & flowers](vegetation.md) · Optional layer `terrain:vegetation` · [#227](https://github.com/GarfieldZHU/Pokeco/issues/227)

The staged catalog adds the opt-in `terrain:unova-winter` layer. Zoom to Unova in the world view or open the `black-white` regional sheet to use the legend switch. Each view stores its own setting. Check `map.listLayers().some(l => l.id === 'terrain:unova-winter')` before calling `map.setLayerVisibility('terrain:unova-winter', true)`. Pass `false` to restore the default. Hiding the parent `terrain` layer also hides ice. Routes, encounter data and traversal rules remain unchanged.

API 1.4 advertises `world-ocean.v1`. The world view exposes `terrain:ocean` under `terrain`. It controls decorative depth bands, currents and swell marks independently of `terrain:textures`. The parent `terrain` layer masks both. Regional sheets and local scenes keep their own terrain controls. Ocean artwork leaves feature geometry, spatial results and navigable connections unchanged.

API 1.4 also advertises `renderer-bootstrap.v1`. The bundled client shares the renderer bootstrap and Wasm across mounts on the same release and defers the full catalog until a feature query needs it. A query-only client can still request the view index or catalog independently. The SDK reads earlier releases through their individual assets. Always import the ESM from the same manifest used to create the client.

API 1.5 adds `registered-layers.v1`. Discover layer entrances in `getView({ kind: 'world' }).transfers`. A registered scene exposes `coordinates: { kind: 'world', sheetId, origin, cell }`. Its camera, feature placements, bounds, spatial queries and overlays use atlas world units. Convert a scene cell center using `origin + ([x, y] + 0.5) × cell`. A paired return can start at another documented feature, such as a research station warp panel. Use `goBack()` to restore the preceding view and camera. [Layer coverage](layered-atlas.md)

A release with `directed-layer-transfers.v1` can publish a one-way `AtlasTransfer`. Paired transfers include `reverseId`. A one-way story entry omits it and publishes any onward exit in the current view’s `transfers`. Browser and SDK history can still restore the previous browsing position.

API 1.10 adds `atlas-data.v1`. Resolve the manifest’s optional `data` path against its versioned asset base. The index lists the NDJSON tables, row counts and map assets for offline joins, geographic audits and custom maps. The SDK loads no analysis files unless the host requests them. `queryFeatures` indexes placements per view and retains catalog order and its existing result shape. Discovery compatibility is unchanged for earlier 1.x releases. [Data handbook and SQL examples](map-data.md)

Two independent surface insets can publish paired `elevator` transfers. When followed within the continuous world view, they pan and zoom to the destination inset. A portal entered from the continuous map returns to its source inset or layer. An otherworld shared by multiple editions lists the return associated with the latest portal entry. Host routing code may read documented game requirements through `requires`; the map preview permits browsing any published scene.

### Current map views

The continuous world contains nine core regions on eight edition sheets. Discover availability with `listViews({ regionId, edition? })` and select a returned `ViewRef`. World view placements use the same registered geometry as the corresponding edition sheet. The shared Johto–Kanto sheet has separate world region bounds at the internal cut. The portrait Galar sheet retains its own bounds at either zoom.

| Region | Standalone `sheetId` | Example local `sceneId` |
| --- | --- | --- |
| Johto and Kanto | `hgss` | `johto-kanto-border` |
| Hoenn | `emerald` | `hoenn-route-126-seabed` |
| Sinnoh | `platinum` | `platinum-lake-verity` |
| Unova | `black-white` | `bw-pinwheel-skyarrow` |
| Kalos | `x-y` | `xy-coumarine-azure-bay` |
| Alola | `sun-moon` | `sm-hauoli-iki` |
| Galar | `sword-shield` | `swsh-south-wild-area` |
| Paldea | `scarlet-violet` | `sv-poco-mesagoza` |

Paldea uses named connectors and numbered province areas. To search its paths, omit `kinds` or include `connector`. For example, search for `paldea/poco-mesagoza-corridor` and select the placement that matches the active view. All eight sheets expose mode layers based on the compiled paths. Use `getView(view).layers` before choosing a mode. [Edition coverage and sources](atlas-expansion-plan.md)

## Data client and coordinate model (P1)

```ts
type Point = readonly [x: number, y: number];
type Bounds = readonly [minX: number, minY: number, maxX: number, maxY: number];
type ViewRef =
  | { kind: 'world' }
  | { kind: 'region'; sheetId: string }
  | { kind: 'scene'; sceneId: string };
type FeatureRef = { namespace: string; id: string };
type Camera = { center: Point; scale: number };
type FeaturePlacement = { view: ViewRef; anchor: Point; bounds?: Bounds };
```

- A `ViewRef` owns a coordinate space. The world and scenes registered to it use atlas logical coordinates. Standalone regional sheets and unregistered scenes use continuous cell coordinates. All axes start at the top left and y increases downwards. Cell `[col, row]` has center `[col + 0.5, row + 0.5]`. Screen points use CSS pixels from the map container's top left. Camera scale is a multiplier of the current view's fit scale. Pass a view or use the current view explicitly when converting coordinates.
- Built-in features use namespace `pokeco`. Region IDs such as `hoenn` and qualified place or route IDs such as `hoenn/route-110` are stable. A feature can have placements in several sheets and scenes, or be indexed without a placement. Floor and edition views receive separate view IDs when published. The catalog supplies the relationships.
- The data client is independent of Canvas. Hosts obtain one with `createAtlasClient({ manifestUrl, manifest? }, { signal? })`. A supplied manifest pins the same release used to import the ESM. `dispose()` cancels the client's outstanding work. A map given a shared client borrows it and can be destroyed independently.

| Method on the client | Contract |
| --- | --- |
| `listViews({ signal? })` | List published view metadata, including ID, bounds, edition or layer, and coverage. |
| `getView(view, { signal? })` | Read one view’s bounds, edition, scope, and entry or return relationships. |
| `getFeature(ref, { signal? })` | Look up a built-in feature with names, kind, provenance, coverage and `FeaturePlacement[]`. Anchors and optional bounds use their placement’s view coordinates. Return `null` for an unknown ID. |
| `search({ text, view?, kinds?, limit?, cursor?, signal? })` | Search a compact catalog by name and identifier. Return `{ items, nextCursor }` with view availability. Default limit 20, maximum 100. Cursors are opaque and scoped to the release and query. Equal-ranked entries sort by ID. |

Synchronous commands throw and promises reject with `AtlasError` containing a stable `code` and a displayable `message`. Required codes are `INVALID_ARGUMENT`, `NOT_FOUND`, `NOT_MAPPED`, `UNSUPPORTED`, `INCOMPATIBLE_VERSION`, `ASSET_UNAVAILABLE`, `ABORTED`, and `DISPOSED`. An indexed but unmapped feature is searchable and cannot be focused. Use an optional `AbortSignal` for requests. Aborting one consumer of a shared request leaves other consumers active.

## Browser map controller (P1)

`mountAtlas(container, { client, initialView?, locale?, activation?, renderer?, signal? })` resolves to a controller once the first view is interactive. It owns its Canvas, scoped styles, and keyboard-accessible feature controls inside the supplied element. Default controls reproduce the Demo's pointer, touch, keyboard and reduced-motion behavior. Map instances maintain separate camera, selection, and overlays and can share a client. Navigation leaves host URLs under the integrator's control. The Demo adapts its own hash routing. With `activation: 'navigate'` (default), activation opens the configured follow-on view or zooms in. Use `activation: 'notify'` if the host handles activation.

API 1.11 advertises `gpu-terrain.v1` for the optional terrain renderer configuration. Set `renderer: 'webgl2'` to opt into the experimental [GPU terrain compositor](gpu-terrain.md). The default is `canvas2d`. The GPU path automatically falls back on unsupported contexts, context loss or ineligible views. Camera, layers, selection, feature events and overlays keep the same controller contract. The demo equivalent is `?gpu=1#map`. The returned foreground canvas represents the interaction plane during GPU rendering, so capture a screenshot of the map container to include all composited layers.

With WebGL2, enabling night lighting or calling `setTerrainEffects` after mounting loads missing shaders on demand. The latest settings apply when loading finishes. The instance module loads on first use. Destroying a map prevents pending imports from recreating its layers.

API 1.12 exposes `terrain-effects.v1` and `time-of-day.v1`. Use `mountAtlas(container, { client, renderer: 'webgl2', terrainEffects: { water: true, semanticFields: true, instances: true }, timeOfDay: 'night', lightingEnabled: true })` for the opt-in effects pilot. `getTimeOfDay()`, `setTimeOfDay('auto' | 'morning' | 'day' | 'dusk' | 'night')` and `setLightingEnabled(boolean)` share #125's isolated clock and emit `timechange`. Independent scenes have their own lighting. `getTerrainEffects()` and `setTerrainEffects({ water?, semanticFields?, instances?, palette? })` update the prepared compositor without navigation. `palette` accepts optional `grassInk`, `seaInk`, `rockInk` as `#RRGGBB`; `{ palette: {} }` restores the field palette. Pass `terrainEffects: { instances: false }` when mounting if instance opt-in will be switched on later. Missing WebGL2, missing field data, mixed overlay ordering and lost contexts retain the appropriate static/Canvas2D presentation. The controlled iframe bridge supports the same commands. Demo: `?gpu=1&effects=1&water=1&light=night&fields=1&instances=1#map`. [GPU design and verification](gpu-terrain.md) · [Spatial indexes](spatial-index.md)

| Controller method | Contract |
| --- | --- |
| `getState()` | Snapshot of the committed `view`, `camera`, and `selection`. |
| `setView(view, { signal? })`, `goBack({ signal? })` | Open a view or restore the previous view and camera. Back at the root is a no-op. Requests commit only after required view metadata is ready and superseded loads reject with `ABORTED`. |
| `setCamera(camera, { animate? })`, `fitBounds(bounds, { padding?, animate? })` | Move the camera in the current view. Animation honors reduced motion. Padding is in CSS pixels. |
| `project(point)`, `unproject(screenPoint)` | Convert between the current view and container-relative CSS pixels using the current camera. These calls can return coordinates outside the content bounds. |
| `focusFeature(ref, { animate? })`, `setSelection(refOrNull)` | Center a placed feature on a visible layer in the active view, including off-screen and unlabeled features, or change selection. Each command acts independently of the other. Navigate with `setView` first when a feature is placed in a different view. |
| `setOverlay(overlay)`, `removeOverlay(id)` | Replace an overlay group atomically or remove it by ID. |
| `on(type, listener)`, `destroy()` | Subscribe and get an unsubscribe callback. Destroy is idempotent and releases DOM nodes, listeners, observers, pending view loads and draw work. After destruction commands fail with `DISPOSED`. |

`setOverlay` takes a group `{ id, view, order?, features }`. Its features contain a local `id`, `geometry` (`Point`, `LineString`, or `Polygon` with one exterior ring), and optional `label`, `style`, `interactive`, and JSON-compatible `properties`. Coordinates use the target view, with one closing ring edge inferred. Interactive features require a plain-text label and are reachable by keyboard. P1 styles are data tokens for color, stroke width, marker size and alpha. Apply bounds and complexity limits. The group ID is the feature namespace and must differ from other groups and `pokeco`. IDs within a group are unique. Invalid replacements leave the old group intact. Overlays affect rendering, accessibility and hit testing. The atlas catalog and travel graph are read-only from the overlay API.

Use trusted host code to attach custom panels or popups outside the renderer. The SDK never evaluates feature data as HTML or code. P2 can add named icon assets and pluggable marker presenters for trusted hosts without changing the data contract.

### Events

Listeners receive a typed envelope with per-instance monotonic `sequence`, the committed `view`, `source` (`pointer`, `keyboard`, or `api`), and a type-specific payload. State is committed before events are delivered. A successful async navigation resolves after its commit event. A request loses its right to commit when it is cancelled or superseded. Queue changes requested from event handlers until the current dispatch ends and isolate listener errors.

| Event | Payload and timing |
| --- | --- |
| `viewchange` | `{ previousView }` after a committed view switch |
| `camerachange`, `cameraidle` | `{ camera }` with at most one change per frame during motion and an idle notification when motion settles |
| `selectionchange` | `{ selection, previousSelection }` when the effective selection changes, including when a view or overlay removal invalidates it |
| `featureactivate` | `{ feature, point? }` for semantic activation such as double-click or keyboard Enter. A host can observe activation. The configured controller behavior determines navigation. |
| `error` | `{ code, message, recoverable }` for background failures such as terrain requests; rejected commands already report failure to their caller |

## Standalone WebAssembly geometry (P1)

Publish `loadGeometry({ wasmUrl, signal? })` and the in-memory form `loadGeometry({ wasmBytes, signal? })` in the ESM entry point. The loader has no DOM dependency and returns the typed numeric exports. A direct Wasm consumer can instantiate the same module and validate `pokeco_abi_version()` before calling it. Stream compilation when the response supports it and use byte-buffer loading where necessary. [WebAssembly loading](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Loading_and_running)

| ABI v1 export | Signature and semantics |
| --- | --- |
| `pokeco_abi_version` | `() → u32`. Returns `1`. |
| `project_axis` | `(origin: f64, extent: f64, local: f64) → f64`. Computes `origin + extent × local`. Callers supply finite values. |
| `snapped` | `(value: f64, grid: f64) → f64`. Rounds to the nearest multiple for positive `grid`, ties away from zero. A nonpositive grid returns the value. |

The standalone ABI uses the numeric exports above and requires no host-managed buffers. The Web SDK batches screen label placement and rendered route hit testing in internal Rust/Wasm kernels. Earlier ABI 1 modules use the SDK's JavaScript fallback. Use the controller's public methods to access rendered geometry. [Renderer benchmarks](map-design.md#renderer-benchmarks)

## Advanced map API (P2)

API 1.1 advertises `layers.v1`, `spatial.v1`, `transfers.v1` and `iframe.v1`. Hosts can keep using the 1.0 contracts and check capabilities before using these additions.

| Interface | Behavior |
| --- | --- |
| `client.listViews({ regionId?, edition?, signal? })` | Filter the published views, then open a selected edition or scene with `setView`. |
| `map.listLayers(view?)`, `map.setLayerVisibility(layerId, visible)` | Read and toggle per-instance, per-view layers. Route modes use IDs such as `route:bike`; the route group controls all modes. Toggle events use `layerchange`. |
| `client.queryFeatures({ view, bounds, kinds?, layerIds?, limit?, signal? })` | Intersect source feature placement bounds with the requested view rectangle. Return `{ items, coverage, truncated }`. This query includes indexed geometry independent of render visibility. |
| `map.queryRenderedFeatures(screenPoint)` | Inspect current, visible elements at a container-relative CSS pixel. Interactive overlays are returned in order from topmost, then built-in markers, regions and named regional route strokes. |
| `map.updateOverlay(groupId, { upsert?, remove? })` | Update an existing group by ID using the same validation and atomic commit as replacement. |
| `map.followTransfer(id, { signal? })` | Navigate from an explicit transfer in the current view and focus its destination anchor. Discover transfers via `getView(view).transfers`. On the continuous world map, use the published regional sheet’s transfer IDs. Surfacing from a scene entered from the world map returns to the world view at the previous scale and focuses the exit. Each link has a reverse ID, source, travel mode and game requirements; browsing a map leaves those requirements as reference metadata. |

The Emerald pilot supports descent at Route 126, a schematic Sootopolis approach, and explicit exits at both ends. See [Hoenn detail #7](https://github.com/GarfieldZHU/Pokeco/issues/7) for the remaining seabed areas and scene work.

### Controlled iframe

Opt in with the `parentOrigin` query parameter on the map URL. Use an exact origin without a path or trailing slash. The child checks the configured origin and parent window, while the host checks the iframe origin and content window. The bridge uses a versioned handshake, bounded payloads, an allowlist and per-session request IDs. Detach with `destroy()`; reattach after navigating the frame. Plain iframes continue to work when no parent origin is configured. [Window.postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage)

See [the complete parent-page example](customization.md#control-an-iframe-from-the-host). Frame requests take structured-clone data. The bridge exposes `cameraidle` for host synchronization.

## Edition route planning

API 1.6 advertises `route-planning.v1`. `listRoutingEditions()` lists the compiled game editions and `planRoute({ edition, from, to, modes?, prerequisites?, signal? })` queries one at a time. Use exact graph-node IDs where a named place has several entrances. A stable place ID works when it identifies a single endpoint.

- `verified` returns a path with every prerequisite satisfied by the input.
- `blocked` returns a documented candidate and the missing prerequisite IDs.
- `unknown` describes a gap in the reviewed graph for the requested modes.

Legs include the feature ID, travel mode, layer, source and a published transition ID when available. The planner minimizes the number of reviewed graph legs. Costs, time estimates, unreviewed edges and atlas-only interscene browsing links remain outside this result. [Route planning #35](https://github.com/GarfieldZHU/Pokeco/issues/35)

## Future data providers

A future `loadChunk({ releaseId, view, layerId, key, signal })` hook can extend the atlas with bounded supplemental data. Batch geometry and Workers depend on measured demand. [Map plan](map-design.md)

## Town buildings

API 1.9 advertises `town-buildings.v1` and `building-controls.v1`. World and regional views with surveyed exteriors report the `buildings` layer. Use `map.focusTownExterior('johto/new-bark-town')` in the world view or its published HeartGold / SoulSilver regional view to focus a town while preserving the active view.

When `manifest.capabilities.includes('building-controls.v1')`, hosts and controlled iframes can filter building categories (`listBuildingCategories()`, `setBuildingCategoryVisibility(id, visible)` — including `cave-entrance`), inspect footprints (`listBuildings(sheetId)`), apply instance-scoped runtime edits (`updateBuildings(changes)` with `patch`, `add`, `remove`, `reset`), and subscribe to `buildingchange` events. Building footprints and multilingual names are also available through feature and spatial queries. `town-building-coverage.json` records exterior counts per settlement. [Building layer controls](building-controls.md) · [Pilot and rollout](town-buildings.md)

## Continuous surface detail

API 1.8 advertises `surface-details.v1`. For every surface scene, `getView({ kind: 'scene', sceneId })` returns `surfaceDetail.bounds` in world coordinates and identifies it as a regional `surface` or an independent `inset`. A regional surface includes its `sheetId`. Use `map.focusSurfaceDetail(sceneId, { animate: false })` to fit the footprint in the current world view. It changes the camera while preserving the view and selection. The controlled iframe accepts the same command.

Explicit `setView({ kind: 'scene', sceneId })` retains the existing standalone view and local coordinates. Otherworld and depth navigation use their registered transfers. [Surface coverage and authoring](layered-atlas.md#continuous-surface-detail)

## Map language

API 1.7 adds `map-locales.v1` for Simplified Chinese (`zh`, `zh-CN`), English (`en`), and Japanese (`ja`). Pass `locale`, `viewLocales`, and `layerLocales` to `mountAtlas`. A layer override takes precedence, followed by the exact view, the view kind, and the global language. View keys include `world`, `region`, `region/emerald`, and `scene/hoenn-route-124-seabed`. Layer keys include `ui`, `regions`, `places`, `routes`, `terrain`, `scenes`, `annotations`, and sublayers such as `route:surf`.

```ts
const map = await mountAtlas(container, {
  client, locale: 'en',
  viewLocales: { scene: 'ja', 'scene/hoenn-route-124-seabed': 'zh' },
  layerLocales: { routes: 'ja', 'route:surf': 'en' },
});
map.setLocale('ja');
const settings = map.getLocale();
```

A language string changes the global default. An options object replaces the language settings. Locale changes preserve the camera, selection, and visible layers. The SDK and controlled iframe expose `setLocale`, `getLocale`, and `localechange`. Feature, layer, view, and transfer `names` retain `zh` and `en` and include `ja` where available. Search accepts all three languages and both kana scripts. Interactive overlay features can supply `labels: { zh, en, ja }` or use a single `label`.

The map prefers Japanese from the pinned PokéAPI snapshot and includes reviewed names and descriptions for authored features. `map-language-coverage.json` tracks localization of mapped features and view titles. Ecological metadata may fall back to English. [Japanese map references](https://www.pokemoncenter-online.com/feature/20261112.html) · [Location names by language](https://bulbapedia.bulbagarden.net/wiki/List_of_locations_in_other_languages) · [Encounter localization coverage](https://github.com/GarfieldZHU/Pokeco/issues/50)
