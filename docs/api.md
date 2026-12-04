# Pokéco atlas API

English | [中文](../zh_CN/docs/api.md) · [Map design](map-design.md) · [Tracking issue #2](https://github.com/GarfieldZHU/Pokeco/issues/2)

## Availability and integration

The static Demo and plain iframe embed are available today. The Demo uses a Canvas renderer and calls two numeric exports from its bundled Wasm. The public SDK, ABI negotiation, overlay API, and message bridge below are proposed contracts. Their names are reserved for the phases in the [implementation plan](map-design.md#implementation-plan).

| Integrator | Entry point | Typical use |
| --- | --- | --- |
| Blog or CMS | Plain iframe today, controlled iframe bridge in P2 | Display a browsable map, then synchronize selected places or view changes with the host page |
| Browser app | Exported ESM and TypeScript declarations in P1 | Mount the same map controller as the Demo, drive its camera, add overlays, and listen for changes |
| Headless JavaScript or Wasm host | Atlas data client or numeric Wasm geometry in P1 | Read map metadata and search places without a DOM, or call the same geometry functions without loading an atlas |

A plain iframe loads the site URL with the existing hash routes. Give it a descriptive title and enough height for navigation. An ESM consumer can self-host the release under any subpath. A cross-origin ESM or direct data consumer needs CORS for the modules, Wasm and JSON it requests. The plain iframe runs on the map's own origin.

## Discovery and compatibility

Publish `api/v1/manifest.json` at the deployment base. It identifies one release and carries `apiVersion` (SemVer), `schemaVersion` (compiled data), `geometryAbi` (numeric Wasm ABI), `releaseId`, `assetBase`, and relative paths `entry`, `types`, `wasm`, and `catalog`, plus a list of versioned `capabilities`. Resolve `assetBase` against the manifest URL and all asset paths against that base. Resolve and validate paths before use. All files of one session come from the resolved release base. A self-hosted release keeps its own pinned copy. If a hosted update removes an older asset before a running session can fetch it, report `ASSET_UNAVAILABLE` and let the host restart from fresh discovery.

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
  capabilities: readonly string[];
}
```

An additive API change bumps the minor version. A breaking contract gets a new major discovery path. A receiver rejects an unsupported data schema or geometry ABI before activating the map. A capability identifies optional operations independently of the discovery version. Asset hashes identify builds, and the underlying HTML, JSON internals, and Canvas renderer are private. The public contracts are this API, the discovery format, and the versioned Wasm exports.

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

- A `ViewRef` owns a coordinate space. The world uses atlas logical coordinates. Regional sheets and scenes use continuous cell coordinates. All axes start at the top left and y increases downwards. Cell `[col, row]` has center `[col + 0.5, row + 0.5]`. Screen points use CSS pixels from the map container's top left. Camera scale is a multiplier of the current view's fit scale. Pass a view or use the current view explicitly when converting coordinates.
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

`mountAtlas(container, { client, initialView?, locale?, activation?, signal? })` resolves to a controller once the first view is interactive. It owns its Canvas, scoped styles, and keyboard-accessible feature controls inside the supplied element. Default controls reproduce the Demo's pointer, touch, keyboard and reduced-motion behavior. Map instances maintain separate camera, selection, and overlays and can share a client. Navigation leaves host URLs under the integrator's control. The Demo adapts its own hash routing. With `activation: 'navigate'` (default), activation opens the configured follow-on view or zooms in. Use `activation: 'notify'` if the host handles activation.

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

### Example using the proposed P1 API

The following host example assumes the release is served under the same subpath as the host document. In a bundler or pinned deployment, the host can import the ESM directly and pass its matching manifest.

```js
const manifestUrl = new URL('./api/v1/manifest.json', document.baseURI);
const response = await fetch(manifestUrl);
if (!response.ok) throw new Error('Pokéco discovery failed');
const manifest = await response.json();
const assetBase = new URL(manifest.assetBase, manifestUrl);
const { createAtlasClient, mountAtlas } = await import(new URL(manifest.entry, assetBase).href);

const client = await createAtlasClient({ manifestUrl, manifest });
const view = { kind: 'region', sheetId: 'emerald' };
const map = await mountAtlas(document.querySelector('#atlas'), { client, initialView: view });
map.setOverlay({
  id: 'blog',
  view,
  features: [{ id: 'note', label: 'Trip note', geometry: { type: 'Point', coordinates: [370, 350] }, interactive: true }],
});
const unsubscribe = map.on('selectionchange', ({ payload }) => {
  document.querySelector('#selection').textContent = payload.selection?.id ?? '';
});
// On unmount: unsubscribe(); map.destroy(); client.dispose();
```

Only import modules from a deployment trusted by the host. With a remote iframe, use the message bridge instead of loading executable map modules into the parent page.

## Standalone WebAssembly geometry (P1)

Publish `loadGeometry({ wasmUrl, signal? })` and the in-memory form `loadGeometry({ wasmBytes, signal? })` in the ESM entry point. The loader has no DOM dependency and returns the typed numeric exports. A direct Wasm consumer can instantiate the same module and validate `pokeco_abi_version()` before calling it. Stream compilation when the response supports it and use byte-buffer loading where necessary. [WebAssembly loading](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Loading_and_running)

| ABI v1 export | Signature and semantics |
| --- | --- |
| `pokeco_abi_version` | `() → u32`. Returns `1` once ABI negotiation ships. The current Demo artifact has no version export. |
| `project_axis` | `(origin: f64, extent: f64, local: f64) → f64`. Computes `origin + extent × local`. Callers supply finite values. |
| `snapped` | `(value: f64, grid: f64) → f64`. Rounds to the nearest multiple for positive `grid`, ties away from zero. A nonpositive grid returns the value. |

ABI v1 requires no host-managed buffers. It contains no DOM or network assumptions. Higher-throughput batch geometry, indexing and route search can use an explicitly versioned capability after profiling. A buffer ABI must specify layout, bounds and ownership, allocator pairing, status codes, and the effect of memory growth before publication. The JavaScript client remains usable without mastering the buffer ABI.

## Controlled iframes and advanced API phases

P2 adds `attachAtlasFrame(iframe, { origin })` in the parent and an opt-in child bridge with a fixed set of structured-clone commands. Configure an exact parent origin and verify both sender origin and window identity in both directions. Use a versioned handshake to discover enabled commands and per-session correlation IDs for request and reply pairs. A frame navigation or disposal invalidates the session. Validate operation payloads and sizes before dispatch. Controllers in the parent and child share API result, error and event meanings. A basic iframe keeps working without the bridge configuration. [Window.postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage)

The following method shapes are provisional. Capabilities must be advertised and negotiated before they are used.

| Phase | Candidate interface | Boundary |
| --- | --- | --- |
| P2 | `listLayers(view)`, `setLayerVisibility(layerId, visible)` | Read the view’s layer metadata and change visibility for one map instance. |
| P2 | `queryFeatures({ view, bounds, kinds?, signal? })`, `queryRenderedFeatures(screenPoint)` | Query reported data coverage or hit-test the currently painted view. |
| P2 | `updateOverlay(groupId, { upsert, remove })` | Atomically update a host overlay by stable feature ID. |
| P3 | `planRoute({ edition, from, to, modes, prerequisites, signal? })` | Query the edition graph with no controller dependency. Return legs, transfers, sources and coverage. |
| P3 | `loadChunk({ releaseId, view, layerId, key, signal })` provider hook | Resolve a bounded supplemental layer chunk. Data providers get cancellation and a validated release and view context. |

The [map design](map-design.md) defines the capabilities, content requirements, and delivery gates. Pokédex and encounter query contracts are tracked separately under [#6](https://github.com/GarfieldZHU/Pokeco/issues/6).
