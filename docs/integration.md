# Integrate Pokéco

English | [中文](../zh_CN/docs/integration.md) · [Customize the atlas](customization.md) · [API reference](api.md)

| What you need | Start here |
| --- | --- |
| An interactive map in a blog, CMS, or static page | [Embed an iframe](#embed-an-iframe) |
| A map inside your app with its own controls, state, or overlays | [Mount the Web SDK](#mount-the-web-sdk) |
| Place search from a service, Worker, or script | [Use the headless client](#use-the-headless-client) |
| Projection and grid snapping in a WebAssembly host | [Use standalone Wasm geometry](#use-standalone-wasm-geometry) |

## Embed an iframe

Paste this into an HTML-capable page. It loads the map on GitHub Pages with its built-in controls.

```html
<iframe
  src="https://garfieldzhu.github.io/Pokeco/#map"
  title="Pokéco world atlas"
  loading="lazy"
  style="width: 100%; height: 640px; border: 0"
></iframe>
```

A host that needs to drive the frame or react to selection can use the [controlled iframe bridge](customization.md#control-an-iframe-from-the-host). It requires a deployment whose manifest advertises `iframe.v1`.

## Mount the Web SDK

Run `pnpm run build` after [setting up the project](../README.md#run-locally). Serve the complete `dist/` folder over HTTP(S). Try [the hosted example](https://garfieldzhu.github.io/Pokeco/atlas-example.html) or open `atlas-example.html` on your deployment.

Save the example as `integration.html` beside the deployed `api/` and `assets/` folders, or change the manifest URL to the location of your Pokéco deployment. The manifest is the stable entry point and the resolved module URL identifies a specific release.

```html
<div id="atlas" style="--pokeco-map-height: 460px"></div>
<p id="status" role="status">Loading Pokéco…</p>

<script type="module">
  const container = document.querySelector('#atlas');
  const status = document.querySelector('#status');

  try {
    const manifestUrl = new URL('./api/v1/manifest.json', document.baseURI);
    const response = await fetch(manifestUrl);
    if (!response.ok) throw new Error(`Pokéco discovery returned HTTP ${response.status}`);

    const manifest = await response.json();
    const assetBase = new URL(manifest.assetBase, manifestUrl);
    const { createAtlasClient, mountAtlas } =
      await import(new URL(manifest.entry, assetBase).href);
    const client = await createAtlasClient({ manifestUrl, manifest });

    try {
      const map = await mountAtlas(container, {
        client,
        initialView: { kind: 'region', sheetId: 'emerald' },
        locale: 'en',
      });

      status.textContent = 'Hoenn atlas ready.';
      const off = map.on('selectionchange', ({ payload }) => {
        status.textContent = payload.selection?.id ?? 'No selection';
      });
      window.addEventListener('pagehide', (event) => {
        if (!event.persisted) {
          off();
          map.destroy();
          client.dispose();
        }
      });
    } catch (error) {
      client.dispose();
      throw error;
    }
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Could not open Pokéco.';
  }
</script>
```

For React, Vue, Svelte, and other client-rendered apps, run the mount code after the container exists. Pass an `AbortSignal` to discovery, client creation, and mounting so a route change can cancel an in-progress mount. On unmount, unsubscribe and call `map.destroy()`. Dispose a shared client when its final owner is done. Use `--pokeco-map-height` on the host element to set the Canvas height.

For a pinned TypeScript integration, keep the release's `api.js`, `types/` tree, and relative module imports together. The manifest's `types` entry points to the public declarations. For example, after putting the release files in `./vendor/pokeco/`, use `import type { AtlasController, Overlay } from './vendor/pokeco/types/api.js'`. The type-only import resolves to `types/api.d.ts`. The runtime import still resolves through the matching manifest or pinned entry file.


For the continuous atlas, mount with `initialView: { kind: 'world' }`. To open a standalone sheet, choose a published `ViewRef` from `client.listViews({ regionId: 'paldea' })`. For local captions and navigation, discover scene views through the same method. The [current views table](api.md#current-map-views) lists the eight sheets and example scenes.

### Deploy under a path or across origins

- Keep the complete directory layout, including the stable `api/v1/manifest.json` and its versioned `assets/<release-id>/` tree. Resolve `assetBase` against the manifest URL, then resolve each resource against that base. For repeatable deployments, preserve that exact manifest and asset directory together.
- Same-origin hosting works directly. For cross-origin ESM or resource fetches, the asset host needs CORS for the manifest, JavaScript, JSON, Wasm, and lazy-loaded data. Serve JavaScript with a JavaScript media type and Wasm with `application/wasm` for streaming compilation. Keep the page and imported modules on trusted origins. A plain iframe can load its map resources on its own origin. [CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)
- Cache the release assets by their versioned URLs. Let clients revalidate the stable manifest. If an older hosted release is no longer available, discover the latest manifest and create a new client and controller together.

## Use the headless client

Run the same manifest discovery and ESM import in Node.js, a Web Worker, or another JavaScript runtime with Fetch and ES module support. Use a full HTTP(S) manifest URL outside a document, and call `createAtlasClient({ manifestUrl, manifest })` as above. Then query the catalog directly.

```js
const view = { kind: 'region', sheetId: 'emerald' };
const { items, nextCursor } = await client.search({ text: 'Route 110', view, limit: 10 });
console.log(items.map(({ ref, names, placements }) => ({ id: ref.id, name: names.en, placements })));

if (nextCursor) {
  const next = await client.search({ text: 'Route 110', view, limit: 10, cursor: nextCursor });
  console.log(next.items);
}
```

Use `listViews()` to discover available maps, `getView()` to inspect bounds and transfers, and `getFeature()` for a known feature. Use an `AbortSignal` for requests and dispose the client when finished. See the [data API](api.md#data-client-and-coordinate-model-p1) for response contracts.

## Use standalone Wasm geometry

The Wasm ABI exposes numeric projection and grid snapping. Use the Web SDK for the map UI, catalog queries, overlays, and events.

### JavaScript host

Once you have resolved `assetBase`, use the SDK loader or instantiate the same bytes directly. The SDK accepts `loadGeometry({ wasmUrl })` or `loadGeometry({ wasmBytes })`. Byte loading also works with files read by a server runtime.

```js
const { loadGeometry } = await import(new URL(manifest.entry, assetBase).href);
const geometry = await loadGeometry({ wasmUrl: new URL(manifest.wasm, assetBase) });
console.log(geometry.project_axis(10, 100, 0.42)); // 52
console.log(geometry.snapped(-0.5, 1)); // -1
```

For a direct consumer, use the `wasm` URL from the same manifest.

```js
const response = await fetch(new URL(manifest.wasm, assetBase));
if (!response.ok) throw new Error(`Wasm download returned HTTP ${response.status}`);

const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
const { pokeco_abi_version, project_axis, snapped } = instance.exports;
if (typeof pokeco_abi_version !== 'function' || pokeco_abi_version() !== 1 ||
    typeof project_axis !== 'function' || typeof snapped !== 'function') {
  throw new Error('Pokéco geometry ABI 1 is required');
}

console.log(project_axis(10, 100, 0.42)); // 52
console.log(snapped(-0.5, 1)); // -1
```

### Native Wasm host

Copy the artifact at the manifest's `wasm` path or build the module locally with Cargo.

```bash
rustup target add wasm32-unknown-unknown
cargo build --locked -p pokeco-world --lib --profile atlas --target wasm32-unknown-unknown
```

A Wasm host instantiates `target/wasm32-unknown-unknown/atlas/pokeco_world.wasm` as a core WebAssembly module with an empty import set. Call `pokeco_abi_version` first, then bind the numeric functions using the [ABI signatures](api.md#standalone-webassembly-geometry-p1). For a quick CLI check in Wasmtime, invoke an export by name.

```bash
wasmtime run --invoke pokeco_abi_version target/wasm32-unknown-unknown/atlas/pokeco_world.wasm
wasmtime run --invoke project_axis target/wasm32-unknown-unknown/atlas/pokeco_world.wasm 10 100 0.42
```

The expected results are `1` and `52`. Use the typed exports in your application. [Wasmtime CLI](https://docs.wasmtime.dev/cli-options.html#running-custom-module-exports)

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Manifest or chunks return 404 | Verify the deployment base and that the resolved versioned asset directory is present. Keep the trailing slash when resolving a deployment base URL. |
| Module import is blocked | Check the response media type, CORS headers on cross-origin loads, and the host page's content security policy. |
| `INCOMPATIBLE_VERSION` | Check the manifest API major, compiled schema, and Wasm ABI. Load all resources from one release. |
| `NOT_MAPPED` after a search | Inspect the feature's `placements` and open the corresponding `ViewRef` before focusing it. |
| Controlled iframe never connects | Check `iframe.v1`, both exact origins, iframe embedding policy, and that scripts and the frame's origin are available. |
