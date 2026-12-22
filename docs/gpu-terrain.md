# GPU terrain compositor (#143)

English | [中文](../zh_CN/docs/gpu-terrain.md)

## Architecture and rollout

The existing `SheetTexture` scheduler is the authority for terrain requests, source rectangles, fallback crops, shared decoded memory (40 MiB), and LOD. The first iteration adds an opt-in WebGL2 tile sink to this pipeline. Each tile is uploaded once per GPU residency and drawn as a textured quad at the exact device-pixel destination calculated by the scheduler. The shared CPU cache retains its existing behavior. Native WebGL2 has no external runtime dependency and the module is loaded only on request.

The surface uses three composited planes during eligible frames. The existing cached ocean and vector fallback are painted to a Canvas2D backing plane, transparent baked sheets to WebGL2, and routes, buildings, labels and host overlays to the original Canvas2D interaction plane. The backing plane is necessary to retain the translucent coastline over ocean and the existing vector fallback without copying a viewport-sized bitmap to WebGL every frame. The browser composites the planes. There is no cross-canvas readback or per-frame bitmap conversion. The bitmap scheduler emits the same crops for both sinks, including padded tile boundaries and parent fallback. Only non-overlapping sheet bounds are eligible for the split. Registered detail views and overlapping sheets use the original pipeline.

The default renderer remains Canvas2D. Opt into the pilot with `?gpu=1#map` in the demo or `renderer: 'webgl2'` in `mountAtlas`. The original canvas retains events, focus, and sizing. Unsupported WebGL2, context loss, failed texture allocation or shader initialization and unsupported frame sizes use Canvas2D. A restored context can rebuild resources; destroy releases the extra canvases and textures. GPU texture residency is capped at a shared 24 MiB across instances in the same document. Each compositor limits its framebuffer to 8,388,608 pixels and checks the allocated dimensions. The foreground can redraw over the previous composited terrain frame while camera, visible terrain configuration, device size and tile revision remain equal. A tile arrival, camera or layer change, context restoration or document visibility change invalidates reuse. Shader processing initially preserves the baked colors and alpha, including reduced-motion behavior. A programmable terrain pass is the extension point for subsequent source-backed effects.

## Iterations and acceptance gates

| Stage | Work | Release gate |
| --- | --- | --- |
| 1a | Opt-in native WebGL2 baked tile compositing, matching the existing crop/LOD pipeline | Default and opt-in shell ≤ 250 KiB gzip, optional renderer ≤ 8 KiB gzip, stable screenshot and tile seam parity, unavailable/lost context fallback, desktop and narrow DPR2, embedded API, measured CPU and frame times |
| 1b | Integrate lighting uniforms from #125 and water mask/flow from #141 | Effects independently configurable, preserve day colors and labels, no animation in reduced motion, no guessed water mask based on RGB, verify time-of-day and water/pan performance on physical GPUs |
| 2 | New Bark 64 × 64-cell semantic field pilot | Follow [procedural terrain architecture](procedural-terrain-architecture.md), measured compressed bytes versus WebP (20% is an experimental target), deterministic land/sea boundaries and canopy, ≤ 16 MiB field memory, configurable palette, baked fallback |
| 3 | Instance reusable building and ecology geometry | Match placement/evidence and hit tests, benchmark real dense scenes and compare CPU, GPU, memory and visible output |
| 4 | PMTiles delivery prototype | Preserve immutable release hashes, measure cold and warm range requests, verify HTTP 206/Content-Range, ETag and CORS on actual hosting before migration |

The GPU path remains opt-in until physical-device results establish a material improvement without sacrificing fidelity or battery/thermal behavior. The software-rendered CI benchmark reports timings without a hardware-dependent speed threshold. Performance acceptance compares identical camera paths, viewports, DPR and warm/cold cache states. Browser tests cover pixel differences, context fallback and network budgets; the existing full atlas and terrain checks continue to cover the Canvas2D default. No baked asset package or geography is changed in stage 1a.

## Follow-on implementation contracts

- **Water and lighting.** Terrain masks derive from the authored regional polygons and their painter order, including the `waterfall` surfaces now available in the v16 terrain release. Export water coverage and flow vectors at aligned cell coordinates with a feathered interior to avoid bleeding across shores, bridges and adjoining land. Keep categorical material IDs lossless. Animate the water pass through time uniforms, disable it under reduced motion and keep optical lighting (#125) independently configurable. The existing lighting controls and source-backed direction data determine the uniforms. For animated terrain the reuse key must also invalidate when the animation advances; stationary labels and interactions can still reuse the underlying static geometry.
- **Semantic field pilot.** Export `64 × 64` cells at 4 samples per cell, with material class, shore distance, relief and vegetation or water mask in separate channels. Sample material IDs with nearest-neighbor lookup and continuous fields with interpolated lookup. Compare lossless encoded field bytes and decoded memory against identical baked New Bark tiles, preserving the padded source coordinates and deterministic anchor lists. The 20% size target is contingent on measurements and the visual gate.
- **Instances.** Keep the stable feature IDs, source placement, CPU hit testing and layering. Group visible geometry by mesh, material and blending order. Build instance buffers when locations or styles change, update only camera and animation uniforms while panning. Verify full feature and selection parity and measure actual draw calls before enabling each batch type.
- **Range delivery.** For each sheet use a planar PMTiles archive, with level `L` mapped to `z = ceil(log2(max(sheet width, sheet height) / tile size)) + log2(L)` clamped to nonnegative zoom; tile x/y remain the existing column and row. Preview and low-resolution fallback can remain individually addressable. Keep WebP padding and immutable release metadata, test archive directory lookup, missing tile fallback and exact SHA-256 for each original WebP. A small archive can be hosted by Pages; external storage needs cross-origin Range and exposed response headers.

A live transport probe on 2026-12-22 tested `Range: bytes=0-63` against the released HGSS preview at commit `3d22249`. Pages returned HTTP 206, `Content-Range: bytes 0-63/8816`, `Content-Length: 64`, `Accept-Ranges: bytes`, and `ETag`. An `Origin` header also received `Access-Control-Allow-Origin: *`, without `Access-Control-Expose-Headers` for ETag and Content-Range. This establishes range support for a same-origin demo/iframe; direct cross-origin SDK delivery requires a browser-readable header contract or a compatible range client. The archive-format and latency experiments remain a separate gate. [Released asset](https://garfieldzhu.github.io/Pokeco/assets/d1881fac8d1a07b69c71c5bf/terrain/hgss/preview.webp)

## Repeatable verification

```sh
node scripts/check-gpu-terrain.ts --baseline
node scripts/check-gpu-terrain.ts
node scripts/check-gpu-terrain.ts --metal # macOS, Chromium with ANGLE Metal
node scripts/check-gpu-terrain.ts --browser=firefox
node scripts/check-gpu-terrain.ts --browser=webkit
```

The browser test checks DPR2 desktop and narrow layouts at overview, HGSS, Hoenn and an HGSS sparse close-up. It compares composited screenshots, measures 60-frame pan/zoom and foreground-only loops, checks uploaded texture reuse, layer switches, a registered seabed scene, unavailable and lost/restored contexts, Japanese SDK mounting and iframe focus. The PNG comparison gate uses the maximum RGB channel error per pixel (mean &lt; 2.5/255; fewer than 2.5% of pixels above 20/255). The scheduler unit test requires identical padded source/device destination rectangles, including preview and low-resolution scaling. Chromium runs the candidate comparison in CI. The reports include shell size using actual PNG bytes and gzip for text and Wasm, draw submission time and rAF frame intervals.

## Pilot measurements, 2026-12-22

Local Apple M4 Pro, current v16 terrain and API 1.11 candidate, 1280 × 900 / DPR2 desktop. Each row compares the same release, camera trajectory and warm caches; 60 draw submissions with the first 10 excluded from percentiles. CPU values are main-thread draw submission time; frame intervals are rAF time, including browser scheduling. Milliseconds, P95 (Canvas2D → WebGL2).

| Engine | Pan/zoom CPU | Pan/zoom frame | Stationary CPU | Stationary frame | Enabled shell |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium SwiftShader | 0.4 → 0.6 | 28.2 → 30.5 | 0.3 → 0.3 | 27.7 → 18.1 | 244.0 KiB |
| Chromium ANGLE Metal | 1.1 → 1.2 | 18.3 → 18.2 | 1.4 → 1.0 | 18.5 → 18.5 | 246.2 KiB |
| Firefox | 23 → 21 | 24 → 24 | 24 → 5 | 25 → 23 | 246.2 KiB |
| WebKit | 1 → 1 | 13 → 14 | 2 → 1 | 13 → 13 | 244.0 KiB |

Firefox stationary median draw time improved 23 → 3 ms (7.7×), and Chromium on Metal stationary P95 improved 1.4 → 1.0 ms (29%). The shader module and supporting path add 3,199 compressed bytes to the shell. Desktop and 360 CSS px / DPR2 tests passed on each engine. Across the tested screenshots, the worst mean channel error was 0.69/255; fewer than 0.015% of pixels exceeded 20/255, with exact parity on Sinnoh's vector-only fallback. The GPU test also verifies the backing and interaction plane alignment after viewport resizing and the existing bitmap schedule during unavailable preview/tile requests.

The full Chromium shell initially exceeded the 250 KiB limit, and WebKit fetched the renderer bootstrap and Wasm twice (365,281 compressed bytes in the default entry). The demo now shares the original early fetch responses with the atlas client, and the tab icon is a 32 px derivative of the existing mark. WebKit's default shell is 246,684 bytes (32.5% reduction); enabling GPU brings it to 249,883 bytes. A unique-transfer assertion protects both startup resources. GPU pan/zoom gains remain engine-dependent, so the pilot continues to require opt-in. Stage 1b and subsequent integrations require their own benchmark and acceptance checks.

## References

- [MDN WebGL context loss](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/isContextLost)
- [MDN pixel storage modes](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/pixelStorei)
- [Protomaps PMTiles concepts](https://docs.protomaps.com/pmtiles/)
- [Protomaps storage requirements](https://docs.protomaps.com/pmtiles/cloud-storage)
