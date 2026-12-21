# Customize the Pokéco atlas

English | [中文](../zh_CN/docs/customization.md) · [Integration guide](integration.md) · [API reference](api.md)

The examples use `client`, `map`, and `manifest` from [Mount the Web SDK](integration.md#mount-the-web-sdk). Start with a mounted controller. Changes apply to that map instance. CI runs the published ESM, manifest, and generated atlas through a world itinerary with points, lines and polygons, a regional cycling map, a registered seabed map, an independent portal inset, and an iframe controlled by its host.

| Customize | Use |
| --- | --- |
| Initial map, camera, and selected place | `initialView`, `setView`, `setCamera`, `fitBounds`, `setSelection`, `focusFeature` |
| Markers, lines, and zones | `setOverlay`, `removeOverlay`, and `updateOverlay` on API 1.1 |
| Host UI and activation behavior | `on`, `project`, `unproject`, and the `activation` mount option |
| Built-in layers and spatial inspection | `listLayers`, `setLayerVisibility`, `queryRenderedFeatures`, `queryFeatures` on API 1.1 |
| Town buildings and category overrides | `focusTownExterior`, `listBuildingCategories`, `setBuildingCategoryVisibility`, `listBuildings`, `updateBuildings`, and `buildingchange` (`building-controls.v1`) |

## Choose the view and focus a feature

`client.listViews()` returns valid IDs. World coordinates are atlas logical units. A registered scene also uses world coordinates when `client.getView(view)` returns `coordinates.kind === 'world'`. Other regional and scene views use continuous cells, so the center of cell `[col, row]` is `[col + 0.5, row + 0.5]`. X increases rightward and Y downward. The screen conversion methods use CSS pixels measured from the map container.

```js
const view = { kind: 'region', sheetId: 'emerald' };
const route = { namespace: 'pokeco', id: 'hoenn/route-110' };

await map.setView(view);
map.setSelection(route);
map.focusFeature(route, { animate: false });
```

Use `fitBounds([minX, minY, maxX, maxY], { padding: 24 })` to fit a view-space rectangle. To position a host tooltip, find the feature's placement for the active view and call `map.project(placement.anchor)`. To place an annotation from a pointer event, subtract the map's top-left screen position and pass the resulting point to `map.unproject()`.

## Add markers, lines, and zones

An overlay group belongs to one `ViewRef`. Use the group ID as the namespace in lookups and selection events. Interactive features need a text label.

```js
map.setOverlay({
  id: 'trip',
  view,
  order: 10,
  features: [
    {
      id: 'meeting-point',
      label: 'Meeting point',
      interactive: true,
      geometry: { type: 'Point', coordinates: [370.5, 350.5] },
      style: { color: '#d85040', markerSize: 8 },
      properties: { category: 'meeting' },
    },
    {
      id: 'walk',
      geometry: { type: 'LineString', coordinates: [[370.5, 350.5], [390.5, 360.5]] },
      style: { color: '#d85040', strokeWidth: 3 },
    },
    {
      id: 'study-area',
      geometry: { type: 'Polygon', coordinates: [[355, 340], [390, 340], [380, 370]] },
      style: { color: '#2f806c', alpha: 0.75 },
    },
  ],
});
```

A polygon takes one flat array of points. The renderer closes the ring. Keep coordinates within the view bounds returned by `getView(view)`. Group and feature IDs use 1–64 characters, starting with a letter or digit, followed by letters, digits, `_`, or `-`. The `pokeco` namespace is reserved for the built-in catalog.

| Style | Accepted values |
| --- | --- |
| `color` | Three- or six-digit hex color, such as `#2f806c` |
| `strokeWidth` | 1–20 CSS pixels |
| `markerSize` | Radius of 2–32 CSS pixels |
| `alpha` | Opacity from 0 to 1 |

Use `setOverlay()` to replace a group. With `overlays.v1` on API 1.1, `updateOverlay('trip', { upsert: [feature], remove: ['walk'] })` patches by ID. Use `removeOverlay('trip')` to remove the group. Invalid writes fail atomically. Keep custom data in the overlay or your application store. The headless catalog exposes published atlas features.

## Connect host UI to map events

Use `activation: 'notify'` in `mountAtlas()` when the host owns the activation behavior. Subscribe to `featureactivate` to open a host detail panel. Use `selectionchange` for syncing a list, `viewchange` to load view-specific overlays, and `cameraidle` to reposition controls when a camera move settles. See the [event payloads](api.md#events).

```js
const off = map.on('featureactivate', ({ payload }) => {
  if (payload.feature.namespace === 'trip' && payload.feature.id === 'meeting-point') {
    document.querySelector('#status').textContent = 'Meeting point opened.';
  }
});

// Later, on unmount:
off();
```

## Control layers and inspect features

Check the manifest before using optional capabilities.

```js
if (manifest.capabilities.includes('layers.v1')) {
  const cycling = map.listLayers().find(({ id }) => id === 'route:bike');
  if (cycling) map.setLayerVisibility(cycling.id, false);
}

if (manifest.capabilities.includes('spatial.v1')) {
  const { items, coverage } = await client.queryFeatures({
    view,
    bounds: [320, 280, 450, 400],
    limit: 20,
  });
  console.log(coverage, items);
  console.log(map.queryRenderedFeatures(map.project([370.5, 350.5])));
}
```

Use `queryFeatures()` to inspect published placements within a view rectangle. Use `queryRenderedFeatures()` to inspect the visible elements under a screen point, including interactive overlays. With `transfers.v1`, read `(await client.getView(view)).transfers` and call `map.followTransfer(id)` for a published scene transition. A transfer's game requirements are metadata for the host.


The world view in API 1.4 supports a separate ocean texture toggle. Check the deployment capability and open the world view before changing the layer.

```js
if (manifest.capabilities.includes('world-ocean.v1')) {
  await map.setView({ kind: 'world' });
  map.setLayerVisibility('terrain:ocean', false);
}
```

This also works through `frame.request('setLayerVisibility', 'terrain:ocean', false)` while the frame is on the world view. The layer setting is stored per map and view.

## Control an iframe from the host

Use this pattern when the map runs in an iframe and the host wants to control its view or receive selection events. Serve the parent in a secure browser context, such as HTTPS or localhost. Start with an iframe element and a trusted deployment that advertises `iframe.v1`.

```html
<iframe id="atlas-frame" title="Pokéco world atlas" style="width: 100%; height: 640px; border: 0"></iframe>
<p id="selection" role="status"></p>
```

```js
const deployment = new URL('https://garfieldzhu.github.io/Pokeco/');
const manifestUrl = new URL('api/v1/manifest.json', deployment);
const response = await fetch(manifestUrl);
if (!response.ok) throw new Error(`Pokéco discovery returned HTTP ${response.status}`);
const manifest = await response.json();
if (!manifest.capabilities.includes('iframe.v1')) {
  throw new Error('This Pokéco release does not provide the iframe bridge.');
}

const assetBase = new URL(manifest.assetBase, manifestUrl);
const { attachAtlasFrame } = await import(new URL(manifest.entry, assetBase).href);
const iframe = document.querySelector('#atlas-frame');
const frameUrl = new URL('#map', deployment);
frameUrl.searchParams.set('parentOrigin', window.location.origin);
iframe.src = frameUrl.href;

const frame = await attachAtlasFrame(iframe, { origin: frameUrl.origin });
const off = frame.on('selectionchange', ({ payload }) => {
  document.querySelector('#selection').textContent = payload.selection?.id ?? '';
});
await frame.request('setView', { kind: 'region', sheetId: 'emerald' });
```

Call `off()` and `frame.destroy()` when removing the embed. Reconnect after changing its URL. Both sides require exact origins and the original window identities. The bridge uses structured-clone request data and exposes a curated subset of controller commands and events. The host's ESM import follows the same [CORS rules as the Web SDK](integration.md#deploy-under-a-path-or-across-origins).
