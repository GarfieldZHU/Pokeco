# Terrain texture rollout

English | [中文](../zh_CN/docs/terrain-texture-plan.md)

[P1 tracking issue #96](https://github.com/GarfieldZHU/Pokeco/issues/96)

## Finished atlas

At world scale, coastlines, mountain ranges and region labels establish the geography. Regional views add woodland, relief and coastal shelves. Close views reveal canopies, rock faces and surface grain. Set the density and palette for each edition and keep enough contrast for towns, paths and cave entrances. Show these details continuously as the camera moves across tile boundaries and between levels of detail.

The current atlas draws palette fills and 11 reusable vector motifs across 30 materials. It caches three raster densities and provides an independent texture toggle. Its motifs repeat at fixed offsets and describe material categories. The pilot uses a shared light direction, irregular woodland groups and gradients governed by terrain boundaries to express how landforms meet. The atlas supplies the authored geography. The rendered shadows, trees and shelf colors are schematic. [Terrain brush](../typescript/terrain-appearance.ts) · [Motifs](../typescript/terrain-motifs.ts) · [Palette and view profiles](../data/world/terrain-style.json)

## Review images

Each pair uses the same released scene from [`d893831`](https://github.com/GarfieldZHU/Pokeco/commit/d893831689464f4f70feb644f014dcf30563bdd0). The left image is the current scene painter with routes hidden. The right is the executable texture prototype using the same input polygons. Both are cropped only at the scene boundary. The final link shows the prototype with its separate route and label overlays.

| Scene | Current texture | Prototype |
| --- | --- | --- |
| Mt. Silver and Tohjo Falls | ![Current Mt. Silver terrain](assets/terrain-texture-demo/johto-kanto-border-before.jpg) | ![Prototype Mt. Silver relief and snowline](assets/terrain-texture-demo/johto-kanto-border-after.jpg) |
| Cianwood and the cliff coast | ![Current cliff coast terrain](assets/terrain-texture-demo/hgss-safari-coast-before.jpg) | ![Prototype cliff coast with shallows and foam](assets/terrain-texture-demo/hgss-safari-coast-after.jpg) |
| New Bark to Cherrygrove, Route 29 | ![Current Route 29 terrain](assets/terrain-texture-demo/hgss-route-29-towns-before.jpg) | ![Prototype Route 29 woodland and shore](assets/terrain-texture-demo/hgss-route-29-towns-after.jpg) |

[Mt. Silver with routes and labels](assets/terrain-texture-demo/johto-kanto-border-routes.jpg) · [Source scenes](../data/world/scenes.json) · [Raw benchmark results](assets/terrain-texture-demo/measurements.json)

The prototype builds the entire scene before cutting 512 × 512 px WebP interiors with a 16 px sampling margin on each side. Across 35 tiles, the uncompressed reassembly equaled the source pixel for pixel. Lossy WebP produced RGB mean absolute errors of 4.04–4.49 in the tile edge bands and 3.30–3.98 in the interiors on a 0–255 scale. Use both metrics and close inspection to flag compression seams. At Route 29, the buildings represent existing scene footprints. Edition-specific exteriors and entrances remain tracked in [#39](https://github.com/GarfieldZHU/Pokeco/issues/39).

| Separate prototype, local Chromium | 1366 × 900, DPR 1 | 360 × 800, DPR 2 |
| --- | ---: | ---: |
| First preview draw, median of three navigations | 21.8 ms | 14.6 ms |
| Visible high-resolution tiles ready, median | 102.6 ms | 57.0 ms |
| Total encoded subresources for the initial HD view | 914 KiB | 526 KiB |
| Pan and zoom frame interval, P95 over 120 frames | 9.2 ms | 9.2 ms |
| Peak decoded image cache estimate across scene switches | 35.7 MiB | 35.7 MiB |

The synthetic desktop link at 4 Mbit/s with 80 ms per-request delay showed the preview in about 420 ms and completed the visible HD tiles in 2.24 seconds. One injected tile 404 kept the preview visible. These measurements cover the isolated prototype. The complete atlas has a separate first-load budget and still needs integrated benchmarks on real devices.

## Staged implementation

| Stage | Implementation | Exit criteria |
| --- | --- | --- |
| 1. ✅ Complete — Integrate the HGSS pilot | Publish an optional, release-relative terrain descriptor and pilot assets through the existing static build. Connect it to the scene renderer behind the texture setting. Start with the border, cliff coast and Route 29. Queue the preview before visible high-resolution tiles. Keep the current vector painter for disabled textures and missing assets. | Side-by-side review at 1366, 360 and 320 CSS px. Compare the committed camera and feature anchors with the baseline. Verify Route 27 and Tohjo Falls, the Route 47 cave approaches and the Route 29 shore. Check toggle, failure fallback and release or edition changes with requests in flight. |
| 2. ✅ Complete — Publish a continuous HGSS sheet | Generate shared terrain inputs from the full regional sheet. Register detailed views with the existing transforms. Add visible-only multi-resolution tiles and gate detail by projected pixel size. Agree on palette, building shadows and keep-clear areas for entrances and paths before expanding the building rollout. | Verify both loading orders, four-tile corners, narrow channels, cache eviction, and zoom transitions. Inspect Johto–Kanto coverage and the same alignment in world, sheet and inset views. Sweep protected entry and return anchors. Pass the full-atlas performance and accessibility gates. |
| 3. Extend to Hoenn and Sinnoh | Start Hoenn at Emerald Route 126 and Sootopolis. Give surface sea, the crater basin and the registered underwater layer distinct materials. Then extend the lighting and palette to Platinum’s cold woodland, snow and lake shores. | Verify surface and depth transitions, cave or water exits, coast seams, sheet-to-scene registration, and desktop and mobile performance for each region. Record the released commit and next location. |
| 4. Roll out by generation | Continue through Unova, Kalos, Alola, Galar and Paldea. Give each edition its own palette and review regional sheets, DLC and independent scenes. Publish a coverage and fallback report for each edition before enabling its texture by default. | Recheck the full view inventory and remaining gaps in #5 and #15. Pass the performance and visual gates on the exact Pages release. |

## Implementation status · 16 December 2026

Stages 1 and 2 are implemented in [PR #98](https://github.com/GarfieldZHU/Pokeco/pull/98). Stages 3 and 4 remain queued in the order above.

| Stage | Status | Delivered and checked |
| --- | --- | --- |
| 1. HGSS pilot | Complete | Optional versioned terrain assets, renderer integration, independent texture toggle, and vector fallback. Compared the border, cliff coast, and Route 29 at 1366, 360, and 320 CSS px; missing-asset fallback passed. |
| 2. Continuous Johto–Kanto terrain | Complete | Published the continuous HGSS terrain and water tiles at multiple resolutions. Checked world water coverage, Johto–Kanto registration, 161 shared anchors, visible tile loading, cache eviction, zoom transitions, tile ordering, and four-tile corners. |

The type check, 34 map tests, 28 `pokeco-world` Rust tests, atlas API and controller checks, render geometry and coverage checks, and full browser checks passed. At 360 × 800 CSS px and DPR 2, the measured terrain resources were about **247.7 KiB**, decoded terrain cache peaked at **38.9 MiB**, and warmed pan/zoom frame interval P95 was about **9.3 ms**. These are within the current 250 KiB, 48 MiB, and 33 ms targets.

## Build and runtime contracts

- **Source and placement.** Compile ordered terrain and shared contours from authored geometry in the sheet or scene plane. Keep the routing graph, stable IDs and transfer anchors authoritative. Use sheet-wide coordinates wherever surfaces are registered. Independent scenes own their own frame. Resolve coastlines against known neighboring terrain before clipping. Unknown neighbors retain the coarser fallback.
- **Extensible texture generation.** Key samples by edition or view ID, world position and style revision. Resolve lighting, tree groups and shoreline treatment from the same coordinate frame at every level. Bound distance and filtering operations and size the build halo to their largest radius when preparing chunks independently. Start with the prototype’s 16 px output sampling margin and validate it per resolution. The sampling margin and the build halo serve separate purposes.
- **Static delivery.** Put descriptors and assets under the versioned release asset base. Key tiles by release, view, layer, resolution and row and column. Draw the light vector overview on initial entry. Prefetch the active view’s preview and schedule visible detail tiles with bounded concurrency, request deduplication, stale-result handling and a decoded-byte LRU. Draw the preview underneath missing tiles. Keep routes, labels, buildings, entrances and encounter overlays in their existing layers.
- **Release verification.** Use `pnpm run build`, `node scripts/check-atlas-api.ts`, `node scripts/check-atlas-browser.ts` and `node scripts/check-atlas-view-coverage.ts` alongside the new seam and loading cases. Record first usable frame, request count, compressed bytes, peak decoded terrain cache, warmed pan and zoom P95, and the test device. Retain the current targets of **250 KiB** compressed for initial app, Wasm and map, **48 MiB** for decoded terrain cache and **33 ms P95** frame interval at **360 × 800 CSS px, DPR 2**. Promote each stage after comparing it with the parent release at the same workload. Confirm the Pages `release.json` commit when verifying published behavior.

## Related documents

- [Evidence-led cartography](evidence-led-cartography.md) · [Map design and loading budgets](map-design.md) · [Atlas API](api.md) · [Map data handbook](map-data.md)
- [Surface registration and seam checks](map-fusion-review.md) · [Expansion plan](atlas-expansion-plan.md) · [Coverage matrix](region-coverage.md) · [Layers and entrances](layered-atlas.md)
- [HGSS inventory](hgss-inventory.md) · [HGSS register](hgss-register.md) · [Hoenn surface plan](hoenn-surface-plan.md) · [Town exterior plan](town-buildings.md)
- [Tom Patterson, multiscale shaded relief](https://www.shadedrelief.com/web_relief/) · [Mapbox, tile buffers](https://docs.mapbox.com/help/troubleshooting/working-with-large-geojson-data/#adjusting-the-buffer) · [MDN, Canvas optimization](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas)
