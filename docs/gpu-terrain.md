# GPU terrain compositor (#143)

English | [中文](../zh_CN/docs/gpu-terrain.md)

## Semantic scale and shared geometry (#148)

`build-atlas` derives optional `contours` from the authoritative regional rings. Each entry identifies a `layer`. The `regional` and `world` arrays list successive removals by original vertex index. World rendering applies both lists. Missing entries use the full polygon. Rust checks every original vertex spanned by a replacement chord against a one-cell regional or four-cell world limit. A swept triangle touching another ring, retired edge, route, place or region cut blocks removal. Each island retains its own ring. Queries, editing, baking and routes use the source coordinates.

| Scale | Vector rendering and visibility |
| --- | --- |
| World | Try world contours up to 0.5 CSS pixels per cell. Region names and major landforms remain visible. |
| Regional | Try regional contours up to 2 CSS pixels per cell. Existing town, route and label collision rules apply. |
| Local | Use full contours at closer scales. Streets and bridges follow existing visibility rules. Buildings fade in over 6–10 CSS pixels per cell with a [short-screen adjustment](town-buildings.md). |
| Scene | Registered scenes supply entrances and traversal mechanics in original cell coordinates. |

The browser retains the original corner handles. The maximum distance from skipped Bézier controls to the replacement chord bounds screen error. Above 0.5 CSS pixels, the painter tries the next finer level. Texture selection stays with the tile scheduler. At world scale, consecutive forests with disjoint bounds share a draw path. Settlement markers represent building groups until exterior detail becomes visible. The browser regression sweeps 13 scales in both directions at Cinnabar and its eastern channel and checks Seafoam and ferry access.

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

Firefox stationary median draw time improved 23 → 3 ms (7.7×), and Chromium on Metal stationary P95 improved 1.4 → 1.0 ms (29%). The shader module and supporting path add 3,199 compressed bytes to the shell. Desktop and 360 CSS px / DPR2 tests passed on each engine. Across the tested screenshots, the worst mean channel error was 0.69/255; fewer than 0.015% of pixels exceeded 20/255, with exact parity on the then-vector Sinnoh sheet. The GPU test also verifies the backing and interaction plane alignment after viewport resizing and the existing bitmap schedule during unavailable preview/tile requests.

The full Chromium shell initially exceeded the 250 KiB limit, and WebKit fetched the renderer bootstrap and Wasm twice (365,281 compressed bytes in the default entry). The demo now shares the original early fetch responses with the atlas client, and the tab icon is a 32 px derivative of the existing mark. WebKit's default shell is 246,684 bytes (32.5% reduction); enabling GPU brings it to 249,883 bytes. A unique-transfer assertion protects both startup resources. GPU pan/zoom gains remain engine-dependent, so the pilot continues to require opt-in. Stage 1b and subsequent integrations require their own benchmark and acceptance checks.

## Follow-up implementation (API 1.12)

**Water and lighting.** The build exports gzip-compressed, cell-aligned water fields from the reviewed regional layout contours, in the same painter order and rounded outline as the existing map. The RGB8 contract packs three linear-filtered channels without a second request or a tile rebake.

| Byte | Water field contract |
| --- | --- |
| R | Wet coverage eroded at shore. Motion and foam use this channel, never the dry bank. |
| G | Optical depth 0–112, ramping from 1.5 to 8 cells offshore with separate limits for shallows, lagoon, water, lake, ocean and deep sea. Waterfall interiors use 255, with zero at the lip. |
| B | Copies R outside open ocean and deep sea. On the first dry land, forest, sand, city or marsh bank cell B is 64 with R zero. Positive B−R gives a stationary dark strip. Vector coverage uses min(R,B). |

These values are illustrative, with no bathymetric or measured viewing-angle data. Textured sheets attenuate red first via per-channel exponential absorption. Vector sheets approximate depth with a translucent blue wash. Partial coverage produces foam and wave crests drive an orthographic approximation of Fresnel sky reflection. The effect follows the authored wet mask, so a painted reef or pier with no corresponding mask edge adds no foam. The existing waterfall lip-to-pool illustration remains visible. Water direction within falls follows the authored vertical relief convention, a presentation model rather than a measured physical velocity. Source polygons are in `data/world/regional-layouts/`; #141/#142 and v16 are the geography evidence. The world ocean uses the existing coastline path; other water fields load only when a visible sheet has sufficient density. The shader modulates color without displacing terrain or routes. Animated frames replay existing GPU quads at up to about 30 Hz with static Canvas2D backing, labels, routes and hit areas retained. `prefers-reduced-motion` freezes phase; loss of context and missing masks keep the stable presentation.

The clock and atmosphere palette reuse the #125 implementations. `timeOfDay`, `lightingEnabled`, `getTimeOfDay`, `setTimeOfDay` and `setLightingEnabled` use the shared isolated clock contract. The fragment shader applies premultiplied multiply/screen grading over baked terrain; Canvas2D grades the base, building roofs use a brightness grade and the original footprint-based window emitters, and minimaps inherit the active period. Independent depth/portal scenes retain their own lighting. Encounter-time filtering remains within PR #135. The controls and shader configuration ship through API 1.12 `terrain-effects.v1` and `time-of-day.v1`.

**Semantic field pilot.** New Bark's aligned 64×64-cell patch `(288,288)` uses 256×256 RGBA8 samples with a 24-cell halo, categorical material ID, square-root shore distance, relief-class interior weight and forest interior weight. Material IDs are nearest-neighbor sampled; continuous channels use interpolation. These are presentation fields inferred from authored terrain, with separate geographic facts untouched. The shader synthesizes hand-ink material color and deterministic fine detail, and fades it into the baked map at the patch edge. API `palette` allows `grassInk`, `seaInk`, `rockInk` customization. The default experimental hybrid retains the baked LOD/carved shores and canopy anchors. The 22,374-byte lossless field is 6.2% of the 361,046-byte original L32 patch. Four intersecting L8 parent tiles plus the field total 267,614 B (74.1% of L32); compact reconstruction measured mean difference ~6.44 and >20-channel error on 4.3% of pixels, above the quality gate (mean <5, strong <2.5%). L16/L32 replacement remains gated. The hybrid measured mean 3.18 with zero strong pixel changes. Field memory is capped at 16 MiB across contexts, independent of the 24 MiB GPU tile LRU and 40 MiB decoded pool. No generated field or baked map asset is committed; fields are rebuilt deterministically from source on every versioned release.

**Instancing.** With WebGL2 and `terrainEffects.instances`, batches of 64 or more ecology points share an atlas. Small, fully visible facades use a separate transparent crop composited after streets and before light and label passes. A batch needs three or more roofs, each at most 74 CSS pixels across. The longest contiguous eligible run uses the GPU. Caves, selected lots and oversized roofs break the run. Equal lengths prefer the earliest run. The native painter keeps the prefix and suffix in order and covers the full run on allocation failure or context loss. This limits uploads to one roof atlas per town draw. The two sprite caches share a 16 MiB limit. Run `node scripts/check-gpu-instances.ts` for real towns plus 2,048-instance stress tests. CPU submission time excludes GPU execution. The demo loads `compact/renderer.json`, grouping repeated fields by column. The public bootstrap stays unchanged. CI compares every decoded field.

**PMTiles v3 (opt-in).** Set `terrainArchive: true` at mount or open `?pmtiles=1#map`. Each textured sheet ships `terrain/<sheet>/tiles.pmtiles` inside the hashed release. Preview and L1 stay loose. L2+ loads the reader lazily, reuses the bitmap cache and groups adjacent ranges up to 512 KiB. Cancellation preserves other consumers. Invalid dimensions, range errors, a changed ETag or a two-second read timeout revert that sheet to individual WebPs for this mount. Retain both sets of files. Cross-origin hosts must expose Content-Range and ETag.

The build adds ~35 MB. `check-terrain-pmtiles.ts` verifies 950 padded tiles in v19. A cold 16-tile local sample including the directory used 3 requests for Unova, 4 for Hoenn and 2 each for Johto–Kanto and Sinnoh. `check-archive-runtime.ts` compares decoded L8 pixels across default delivery, WebGL2 archive delivery and simulated HTTP 200 fallback. Verify actual hosting before changing defaults.

**Shell and spatial index.** The demo and SDK share ESM chunks built by esbuild. Preload only static dependencies of the main entry. Pokédex, GPU and terrain effects remain on demand. Direct module URLs stay stable. Local Chromium (SwiftShader) measured 245,716 B by default, 248,651 B with GPU and 254,957 B with GPU plus effects on the Sinnoh candidate. The gzip budget counts terrain previews and fields separately. Only 1,043 B remain under the 250 KiB ceiling in the last case. [Spatial index design and benchmark](spatial-index.md)

**Platinum integration (API 1.12).** Build with `pnpm run build`. On Chromium SwiftShader, mean absolute GPU vs Canvas2D channel differences at Spear Pillar L8 were 0.87/255 on desktop and 0.58/255 on narrow screens. Unova's vector fallback matched exactly. The effects test toggles water on both Lake Verity and Unova. Compressed shell sizes were 235,676 B by default, 238,714 B with GPU and 245,204 B with effects, all below 250 KiB.

### Verification

Use `node scripts/check-terrain-effects.ts [--metal|--browser=firefox|--browser=webkit]`, `node scripts/check-gpu-instances.ts [--metal]`, `node scripts/check-terrain-pmtiles.ts`, and the original `check-gpu-terrain.ts`. CI runs the Chromium, official archive reader, and Rust/Wasm parity tests. The effect suite independently checks water masking and phase, disabled/reduced-motion behavior, independent-layer lighting, semantic color/reset and compact quality, field/context restoration and the browser-shell budget. In the first Metal measurement (DPR2, desktop), 25 animated GPU submissions over 50 rAF callbacks averaged 0.160 ms CPU submission, P95 rAF interval 18.5 ms, unchanged Canvas draw count and texture uploads, and 2.74 MB resident field textures. Warm 2,048-entity stress tests measured encounter P95 3.5 → 1.3 ms and original roofs 8.4 → 1.2 ms CPU submission on Metal, one instanced draw per frame, with zero atlas uploads after warmup. These numbers describe submission cost, with real-device GPU and frame intervals measured separately. Mixed-layer and compact visual gates remain explicit.

## References

- [MDN WebGL context loss](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/isContextLost)
- [MDN pixel storage modes](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/pixelStorei)
- [Protomaps PMTiles concepts](https://docs.protomaps.com/pmtiles/)
- [Protomaps storage requirements](https://docs.protomaps.com/pmtiles/cloud-storage)

### Cross-origin archive pilot · #143

`node scripts/check-terrain-pmtiles.ts` uses two loopback origins and Chromium with the official reader. The experimental source joins overlapping or adjacent reads from the same microtask up to 512 KiB, isolates cancellation, and rejects a stale ETag, a 200 response or an incorrect Content-Range. Default delivery remains unchanged. On v19 the first 16 highest-level tiles took 17 cold requests per archive without batching. With batching, HGSS / Emerald / Platinum / Black–White took 2 / 4 / 2 / 3 with no increase in transferred bytes. All 950 archive entries were compared with loose files in Node, plus 64 browser comparisons. These are request counts on a test server. Production CORS and device frame times remain unverified.

On Chromium DPR 2, the New Bark compact comparison gave 7.95 mean error and 5.45% strong differences. Keep L16/L32 until both thresholds (5 and 2.5%) pass.

The versioned demo packs scene routes, terrain and town inventory in columns, interns layer descriptions and reconstructs world transfers from regional and inset entries. Each regional polygon and route starts at an absolute pair followed by signed cell deltas. Decoding always starts fresh per path. The build rejects fractional coordinates. The independent API payload stays unchanged. CI compares the complete decoded value with `renderer.json`. On the same 118-view build this reduced the measured effects shell from 258,667 to 254,637 bytes (250 KiB budget).

A Chromium Range probe against the existing Platinum preview on Pages at `421d394` returned HTTP 206 and 64 bytes for bytes 0–63. Only the same-origin reader could inspect ETag and Content-Range. An external embed fetching directly from another origin must use a host exposing both headers via `Access-Control-Expose-Headers`. This tests delivery headers only. No PMTiles archive has been deployed by this experiment.

### Mixed roof ordering regression

The GPU instance check overlays five synthetic lots in Jubilife coordinates. A selected and an oversized lot surround a three-roof batch. Reversing the list must visibly change the reference. Both orders must submit the batch and keep the fraction of channels differing by more than 32 below 0.5% in the local crop. A failed submission must produce byte-identical Canvas pixels. The fixture never changes published placements. Compact image fidelity remains tracked in [#216](https://github.com/GarfieldZHU/Pokeco/issues/216).

### v20 diagnostic for #216 and #220

Run `node scripts/check-terrain-effects.ts --audit-compact --output=target/compact`. Add `--base=https://garfieldzhu.github.io/Pokeco/` only when the local field and tile files match the deployment. Both cameras use the same aligned canvas stack. Chromium DPR2 on a8bd791 measured 7.17 mean maximum RGB channel difference and 4.52% above 20. Both exceed the replacement thresholds. Keep L16/L32.

The second pass hides labels, toggles buildings and roads to isolate their visible pixels, and samples the semantic mask at water boundaries. It estimates visible building edges from adjacent samples. The classes are diagnostic and do not alter the full-frame score. In this view, 17.18% of bank samples, 11.04% of water, 2.85% of open land, 4.48% of building edges and 0.02% of road samples exceeded 20. CI checks for missing classes. The output directory contains the original frames for visual comparison.

In an external Chromium page, a direct read of two Unova tiles from Pages used one HTTP 206 response with hidden validation headers and two fallback WebP requests. An independent loopback server exposing ETag and Content-Range used three range requests and zero fallback requests. Repeating the reads made no further requests and the decoded pixels matched. These browser results do not cover physical phone power or background recovery.
