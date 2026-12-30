# Terrain texture rollout

English | [中文](../zh_CN/docs/terrain-texture-plan.md)

[P1 tracking issue #96](https://github.com/GarfieldZHU/Pokeco/issues/96) · [Procedural terrain material guide](terrain-material-guide.md)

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
| 3. Extend to Hoenn and Sinnoh | Start Hoenn at Emerald Route 126 and Sootopolis. Give surface sea, the crater basin and the registered underwater layer distinct materials. Then extend the lighting and palette to Platinum’s cold woodland, snow and lake shores. Keep baked L1–L8 (plus sparse close-up patches) as the stable baseline while piloting [chunked Field Pack + procedural synthesis](procedural-terrain-architecture.md) on New Bark Town first. | Verify surface and depth transitions, cave or water exits, coast seams, sheet-to-scene registration, shared 40 MiB multi-sheet cache compliance (no thrashing), and desktop/mobile performance for each region. Record the released commit and next location. |
| 4. Roll out by generation | Continue through Unova, Kalos, Alola, Galar and Paldea. Adopt chunked Field Pack + procedural synthesis as the default close-up tier once the New Bark pilot proves quality, GPU/CPU memory, and frame-time parity. Publish a coverage and fallback report for each edition before enabling its texture by default. | Recheck the full view inventory and remaining gaps in #5 and #15. Pass the shared-memory, seam, performance and visual gates on the exact Pages release. |

## Implementation status · 22 December 2026

Stages 1 and 2 are implemented in [PR #98](https://github.com/GarfieldZHU/Pokeco/pull/98). Stage 3 covers the Hoenn and Sinnoh surfaces. Stage 4 remains queued.

### Stage 3 · Hoenn surface

The 896 × 576 cell [Emerald layout](hoenn-surface-plan.md) now uses a continuous surface. See [routes and overview](../docs/assets/terrain-texture-demo/hoenn-whole.jpg), [Mt. Chimney](../docs/assets/terrain-texture-demo/hoenn-chimney.jpg), [rainforest](../docs/assets/terrain-texture-demo/hoenn-rainforest.jpg) and [Route 126 and Sootopolis](../docs/assets/terrain-texture-demo/hoenn-sootopolis.jpg) in the local atlas.

The preview and L1, L2, L4 and L8 cover the surface. Routes, buildings and Dive interactions remain separate. Check the five Dive patches, lagoon, shallows and shore transfers. Next verify Pages, paint the registered seabed scenes separately and check descent and return positions. Hoenn has no L16/L32 patches yet.

**ORAS geographic review (#138, v16 asset release).** The [Hoenn calibration](hoenn-surface-plan.md#oras-geography-calibration--138) corrects Mt. Pyre, the Weather Institute bridges, Route 126 Dive and Ever Grande. It also adds the shared Desert Ruins, New Mauville and Southern Island anchors, improves Pacifidlog coral and removes the fixed ocean grid. The follow-up extends the Mt. Pyre summit trail and coastal shelf/reef layout, including dry shore anchors and distinct through routes. These changes are included in [terrain-assets-v16](https://github.com/GarfieldZHU/Pokeco/releases/tag/terrain-assets-v16). The v15 screenshots above record the earlier baseline. Pages acceptance is pending the integration of the v16 source and manifest.

### HGSS coastal and landmark audit · #140

The staged HGSS layout moves the shore transitions on [Route 40](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_40) and [Route 47](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_47) to (80,205) and (44,305). [Route 36](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_36) and [Kanto Route 14](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_14) bend around water. Coordinates and turns are schematic. Offline restores verified 129 base files and 126 close files pending batch publication.

The v17 atlas preserves Vermilion Bay and the Route 12 bridgeheads. [Route 41](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_41) now has four separate rocky islands with gated cave approaches. The main Surf lane turns west south of the islands and ends at a walk into Cianwood. The [Route 47](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_47) cliff corridor joins the upper cave to the Safari Zone approach. S.S. Aqua uses the eastern channel. Vector tests check each water ring and the baker floods the final L8 mask.

The [cape and pond](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_25), [Alph court](https://bulbapedia.bulbagarden.net/wiki/Ruins_of_Alph) and [park grove](https://bulbapedia.bulbagarden.net/wiki/National_Park) interpret HGSS landmarks. Local erosion, whirlpool positions, shore handoffs and pavers are schematic. Buildings remain under #39. See the v17 release checks below.

### v18 inland waters · #164, #165, #166

In HeartGold/SoulSilver, [Route 43](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_43) reaches the south shore of the [Lake of Rage](https://bulbapedia.bulbagarden.net/wiki/Lake_of_Rage). The walk ends at (254, 96). The northeast bank and the snowy northwest rim of Platinum’s [Lake Acuity](https://bulbapedia.bulbagarden.net/wiki/Lake_Acuity) now separate lake water from the sea. The islands on [Emerald Route 114](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_114) and [Platinum Route 218](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_218) leave the bridge and Surf passage clear. Coordinates and contours are schematic.

The API test floods water from a two-cell margin around each lake. The baker repeats the test on the eroded eight-pixel mask before encoding. Any four-connected leak to the margin or completely dry basin fails. Open rivers and sea channels are excluded. [Browser samples](assets/isles-v18.png) show the lakes above the two islands.

### v17 water and bridges · #162

HGSS adds the western lake in Violet, the southwest pond in Viridian and the central pond in Celadon. Emerald adds both Petalburg ponds. Route 120 branches to Surf on the north bank before the westbound crossing. The waterway to Scorched Slab passes beneath the bridge without a junction. Platinum keeps a dry strip south of Twinleaf’s pond and ends Canalave’s bridge at the street.

Edition references establish relative locations and travel modes. Shorelines, widths, colors and rails are atlas estimates. The API check scans 62 water, waterfall, lake and lagoon layers across three sheets and checks each cell of 21 bridge spans and five landings against walking geometry. Sinnoh 215 and 222 are elevated and need no water below. Zoom reveals railings and board or metal joints. Broken pale ribbons surround dark whirlpool eyes. Westbound crests fade toward the east.

[Local browser samples](assets/water-v17.png) · [Archive and verification](terrain-assets.md)

[Violet City](https://bulbapedia.bulbagarden.net/wiki/Violet_City) · [Viridian City](https://bulbapedia.bulbagarden.net/wiki/Viridian_City) · [Celadon City](https://bulbapedia.bulbagarden.net/wiki/Celadon_City) · [Petalburg City](https://bulbapedia.bulbagarden.net/wiki/Petalburg_City) · [Twinleaf Town](https://bulbapedia.bulbagarden.net/wiki/Twinleaf_Town) · [Hoenn Route 120](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_120) · [Kanto Route 24](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_24) · [Johto Route 32](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_32) · [Sinnoh Route 210](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_210)

### HGSS and Emerald currents · #158 / #159

Each [Route 41](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_41) whirlpool lies on a distinct Whirlpool-gated cave branch. The southwest branch leaves the main channel at an explicit bend. The northeast vortex uses 65% width for the two-cell clearance. Surf alone permits travel in both directions to the Cianwood shore. The ferry checks the Aqua Ticket independently. Inspect all four with routes on, then hide routes to check the intervening water.

The westbound [Route 134](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_134) current continues from Routes 132 and 133. Coordinate-seeded foam and fading wakes are baked into the tiles. Their tips point toward Slateport, leaving the Dive site and northern turn open. Hide routes with textures enabled to inspect direction. Foam spacing, vortex centers and bends are schematic. Edition data governs traversal.

`check-terrain-seams.ts` decodes L4 and L8 tiles to sample four vortices, three wakes and two calm deep-water sites. `check-atlas-api.ts` independently verifies Whirlpool, ferry access, one-way travel and Dive entry.

### Waterfall and river-system batch · #141 / #142

[terrain-assets-v16](https://github.com/GarfieldZHU/Pokeco/releases/tag/terrain-assets-v16) contains the updated HGSS base, HGSS close-up and Hoenn base archives (431 files); a full manifest restore includes three unchanged v15 pilot-scene archives, for 469 files across six packages.

### Stage 1 and 2 checks

| Stage | Status | Delivered and checked |
| --- | --- | --- |
| 1. HGSS pilot | Complete | Optional versioned terrain assets, renderer integration, independent texture toggle, and vector fallback. Compared the border, cliff coast, and Route 29 at 1366, 360, and 320 CSS px; missing-asset fallback passed. |
| 2. Continuous Johto–Kanto terrain | Complete | Published the continuous HGSS terrain and water tiles at multiple resolutions. Checked world water coverage, Johto–Kanto registration, 161 shared anchors, visible tile loading, cache eviction, zoom transitions, tile ordering, and four-tile corners. |

The type check, 34 map tests, 28 `pokeco-world` Rust tests, atlas API and controller checks, render geometry and coverage checks, and full browser checks passed. At 360 × 800 CSS px and DPR 2, the measured terrain resources were about **247.7 KiB**, decoded terrain cache peaked at **38.9 MiB**, and warmed pan/zoom frame interval P95 was about **9.3 ms**. These are within the current 250 KiB, 48 MiB, and 33 ms targets.

## Close-up resolution pilot (#96)

**Pilot native 16 and 32 pixels per cell at both ends of Route 29.** Compare forest edges, ground near entrances and shorelines at identical camera positions before deciding where 64 would help. Keep the regional rollout order above.

### First asset bake

The New Bark Town pilot covers sheet cells `[288, 352) × [288, 352)`. It rasterizes the authored terrain contours at 16 and 32 px/cell, samples the existing 8 px/cell lighting and depth fields and redraws vector details at native resolution. Tree positions and vegetation clearances follow the existing bake. Buildings and routes remain separate.

| Density | Tiles | Encoded size | Worst edge / corner error |
| --- | ---: | ---: | ---: |
| 16 px/cell | 4 | 145.7 KiB | 1.95 / 1.71 |
| 32 px/cell | 16 | 355.4 KiB | 2.19 / 2.56 |

The error is mean absolute premultiplied RGB difference on the 0–255 scale over the shared gutters. The bake also compares a 32 px/cell shore tile across two render origins before encoding. At a fixed 40 output px/cell, the 32 px/cell replay resolves more canopy and coastline detail than the published 8 px/cell map. It still has visible bands from the original water palette. [See the same-camera comparison](assets/terrain-texture-demo/new-bark-closeup.webp).

After `pnpm run build`, run `node scripts/bake-hgss-closeup.ts` to write the comparison, WebP tiles and source hash to `target/terrain-closeup/`. This reproduces the original offline comparison from PR #111. The file sizes above are complete asset sizes for one patch.

### Second pilot · Opt-in continuous-map rendering, 17 December

The original New Bark and Cherrygrove patches cover `[288,352) × [288,352)` and `[224,288) × [320,384)` on the same HGSS sheet. The first sparse package contained 8 level-16 and 32 level-32 WebPs (973.7 KiB combined). Cinnabar and Seafoam add adjacent patches at `[448,512) × [384,448)` and `[512,576) × [384,448)`. Mt. Moon adds the aligned 96-cell patch `[480,576) × [128,224)`, bringing the totals to 25 level-16 and 100 level-32 tiles. The continuous volcanic relief and southwest landing follow the [material guide](terrain-material-guide.md). Source-hash validation and aligned coverage control publication. Regenerate the optional assets with `node scripts/bake-hgss-closeup.ts --publish` after a build, then rebuild.

Open the preview at `/?lang=zh&terrain=hgss&closeup=1#map` and zoom into a covered town or Cinnabar Island. Only the primary canvas requests the manifest when the close camera intersects coverage. A 9/7.5 px/cell upgrade/downgrade threshold selects 16, and 18/15 selects 32. Visible parent and child requests share the four-request and 40 MiB sheet cache limits. The 30-tile working-set cap can reduce the target level. Each clipped part paints once and falls back through 32, 16, 8 and the existing base. Missing assets, timeouts and leaving coverage are handled without changing the authored geography. Ordinary navigation without the flag uses the base pyramid.

| Local Chromium viewport | Device px/cell at maximum | D/L at 32 | D/L at 40 output px/cell |
| --- | ---: | ---: | ---: |
| 1366 CSS px / DPR 1 | 138.8 | 4.34 | 1.25 |
| 360 CSS px / DPR 2 | 94.1 | 2.94 | 1.25 |
| 320 CSS px / DPR 2 | 82.8 | 2.59 | 1.25 |

The world camera's maximum uses the smallest registered world cell, so measured demand exceeds the earlier local-camera example. Actual drawn tiles at these cameras were observed via Canvas draw calls. At 40 px/cell the 32 level improves forest detail. At maximum zoom it still upsamples. To avoid quadratic storage growth (~525 MiB for full-map L16/L32 or ~1.5 GiB for L64), runtime close-up delivery now uses a shared 40 MiB global decoded LRU across all sheets, viewport-center-first scheduling, intermediate L16 skipping when jumping directly to L32 (with 404 fallback), and source-rect `drawImage` without per-tile `ctx.clip()`. Future regions and L16/L32/L64 close-up scaling follow the [Hybrid Low-Res Fields & Procedural Terrain Synthesis architecture](procedural-terrain-architecture.md).

| Existing level 8 | Opt-in level 32 |
| --- | --- |
| ![8 px/cell forest](assets/terrain-texture-demo/runtime-forest-8.webp) | ![32 px/cell forest](assets/terrain-texture-demo/runtime-forest-32.webp) |

The local browser tests cover both towns, the outer coverage edge, 8/16/32 selection, hidden/restored buildings without terrain refetch, manifest failure, both missing levels, partial 32 failure and panning cancellation. Adjacent 16/32 gutters, including the shared town-patch edge, pass the existing RGB error thresholds. No HD requests occur at ordinary entry or outside coverage. The 360 CSS px / DPR 2 pan/zoom run recorded about 16.7–16.8 ms P95 and under 40 MiB resident sheet bitmaps. The broader initial-page compressed estimate was about 264.6 KiB, above the 250 KiB target. HD transfer depends on the path taken. Physical-phone timing, total decoded terrain and transient memory, the independent Route 29 scene and deployed preview remain to be verified before default enablement.

### World overview clarity

At 1366 CSS px / DPR 2 the HGSS sheet spans about 537 device pixels on entry and 1100 pixels at a 2.05 world camera scale. The original overview always enlarged its 240 × 160 preview and resampled it through the overview backing canvas. The primary overview now draws textured sheets directly at device resolution. Small screens keep the preview, views above 0.40 device px/cell request the existing 768 × 512 parent, and the enlarged overview may select visible level-2 tiles above 1.05 px/cell. Registered detail backgrounds and minimaps retain their lightweight overview. No new terrain assets or close-up tiers are required. The additional Retina parent is 62.6 KiB; the prior 250 KiB initial-page target remains a measured constraint.

| Before | Direct adaptive overview |
| --- | --- |
| ![Previous Retina overview](assets/terrain-texture-demo/overview-retina-before.webp) | ![Updated Retina overview](assets/terrain-texture-demo/overview-retina-after.webp) |

### Diagnosing softness

[The continuous HGSS sheet package](../data/terrain/assets-manifest.json) supplies 1, 2, 4 and 8 pixels per cell (restored via `node scripts/sync-terrain.ts --restore`; see [terrain asset management](terrain-assets.md)). [Standalone pilots](../typescript/scene-texture.ts) use 16 pixels per scene cell for detail. Measure the [continuous map](https://garfieldzhu.github.io/Pokeco/?lang=zh&terrain=hgss#map) and [Route 29 pilot](https://garfieldzhu.github.io/Pokeco/?lang=zh&terrain=hgss-route-29-towns#map) separately because their cells can span different geographic areas.

Measure the device pixels per cell D from the canvas transform and divide by the density L of the tile actually drawn. D/L above 1 means upscaling. Log the resident tile, fallback parent and requested level to distinguish temporary softness during loading from a persistent resolution limit. The [sheet selector](../typescript/sheet-texture.ts) reduces density above 30 visible tiles. The [canvas](../typescript/map.ts) caps DPR at 3.

For example, the [local camera limit](../typescript/map-gestures.ts) uses a 16 × 12 cell field. A 320 CSS px wide map canvas at least 240 CSS px high at DPR 2 needs 40 device pixels per cell at that limit. These are calculated linear ratios. Measure the actual canvas and camera for each run.

| Native pixels per cell | 8 | 16 | 32 | 64 |
| --- | ---: | ---: | ---: | ---: |
| D/L at D = 40 | 5× | 2.5× | 1.25× | 0.625× |
| 512 px tiles at this level for the full 768 × 512 sheet | 96 | 384 | 1,536 | 6,144 |

Level 8 occupies 3,836,762 encoded bytes. At 32, a single full RGBA canvas would require 1.5 GiB before masks and distance fields. Start with chunks. One tile-aligned 64 × 64 cell patch requires only 20 tiles across levels 16 and 32 combined. Measure encoded size and build time in the pilot. Enlarging the existing WebP or raising encoder quality cannot recover missing canopy, rock or water detail. Geographic accuracy still depends on authored geometry and evidence.

### Implementation and acceptance

1. **Capture the baseline.** Fix cameras at New Bark, Cherrygrove, Mt. Silver and the Seafoam channel. Capture native screenshots at default and maximum zoom, after panning stops and after tiles settle. Log D/L, request count, transferred bytes, time to detail and reasons for downshifts. Address scheduling first if stale parents or the 30-tile limit dominate.
2. **Render from geometry.** Parameterize the [generator](../scripts/hgss-art.ts). Anchor trees, lighting, noise and clearances in sheet coordinates with stable seeds. Add fine detail while preserving canopy positions, shorelines and shadow extent in cell units. Size the build halo from the maximum filter, canopy and bounded distance radii. Retain a separate 16 px sampling gutter. Compare whole and chunked cores, four-way corners and level transitions. Draw buildings, labels, routes and entrances independently. Inspect ground with buildings hidden. [Layer contract](../data/terrain/README.md)
3. **Load visible coverage.** Keep v1 support in the [builder](../scripts/build-atlas-api.ts) and reader. Fetch an optional coverage manifest keyed by release, view, level, row and column only at close range. Supply level 16 parents for level 32 on the sheet. Give standalone scenes bounded multilevel caching with their own level 16 parents. Request only declared visible tiles. Select by D with separate upgrade and downgrade thresholds. Fall back through parents on missing tiles, timeouts, coverage edges or memory pressure. Cancel stale requests and composite translucent shore pixels once.
4. **Decide whether to expand.** Target a settled D/L of at most 1.5 in pilot areas. Investigate downshifts first. Trial local level 64 only where 32 still falls short and comparisons show a visible benefit. Compare cold loads, sustained pans, repeated zooms, out-of-order arrivals and 404s at matching viewports and network conditions. Exercise 1366, 360 and 320 CSS px with DPR 1/2/3 and verify on physical phones. Require zero extra HD requests on ordinary entry, initial resources ≤250 KiB, sheet cache ≤40 MiB, total decoded terrain cache ≤48 MiB, concurrency ≤4 and P95 frame interval ≤33 ms at 360 × 800 DPR 2. Report transient decode and canvas memory separately. Expand to Mt. Silver, Seafoam and later regions after acceptance. Disable the optional manifest to roll back if budgets fail.

References [MDN device pixel ratio](https://developer.mozilla.org/en-US/docs/Web/API/Window/devicePixelRatio) · [MapLibre raster sources and maximum zoom](https://maplibre.org/maplibre-style-spec/sources/#raster) · [OpenSeadragon tile levels and overlap](https://openseadragon.github.io/examples/tilesource-dzi/)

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

## Sinnoh surface · Platinum

The world and regional views use the same 896 × 576 cell sheet. The preview is 280 × 180. One 7,168 × 4,608 paint pass supplies L1/L2/L4/L8, with 512 px tiles and 16 px gutters above L1. Paths, names, transfer markers and buildings remain interactive overlays. Disabling textures uses the same contours in vector mode.

| Geographic reference | Original rendering model |
| --- | --- |
| [Mount Coronet](https://bulbapedia.bulbagarden.net/wiki/Mount_Coronet), [Route 216](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_216), [Route 217](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_217) | A north–south spine with branching spurs and permanent high snow culminates at Spear Pillar. Relief falls towards the northern port. Snowdrifts and conifers follow the northern snowfield, with cold shallows at Lake Acuity. |
| [Floaroma Meadow](https://bulbapedia.bulbagarden.net/wiki/Floaroma_Meadow), [Great Marsh](https://bulbapedia.bulbagarden.net/wiki/Great_Marsh), [Route 212](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_212) | Flower clusters west of Eterna Forest, small pools and reeds near Pastoria. Wetland color variation has no effect on traversal. |
| [Stark Mountain](https://bulbapedia.bulbagarden.net/wiki/Stark_Mountain), [Route 228](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_228), [Route 223](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_223) | Ash slopes and a dark rim distinguish the northeastern volcano from the snowy divide. Sand streaks cross Route 228. Cliffs flank the waterfall approach to Victory Road. |

Edit coverage and route bends in `data/world/regional-layouts/platinum.json`. The edition graph in `data/world/editions/platinum.json` supplies connections and sources. Heights, lake depths suggested by color, shorelines, harbor approaches and vegetation placements are schematic artist choices in `scripts/hgss-art.ts`. The painter checks straight and rounded paths after erosion, with up to five cells for landings and stricter all-water ferry tracks. Walking markers for Valor, Acuity and Sendoff Spring sit on their banks. Underground and Distortion World transfers retain their feature IDs.

Follow the [archive rehearsal](terrain-assets.md) and run `pnpm run build`. Run `node scripts/check-atlas-api.ts`, `node scripts/check-terrain-seams.ts` and `node scripts/check-hgss.ts` for terrain anchors, gutter pixels, summit snow, preview transfers and the shared 40 MiB cache. Track [archive publication #154](https://github.com/GarfieldZHU/Pokeco/issues/154) and [close-ups and transfers #155](https://github.com/GarfieldZHU/Pokeco/issues/155).

## Local river and waterfall pass · #151

Use [local staging](terrain-assets.md). The Route 32 bends and estuary, Route 47 outlets and outer bay between Vermilion and Route 12 are schematic. The edition graph retains bridge heads and ports. The baker verifies connectivity after erosion. Meteor Falls and Route 119 use bank shadows, eroded curtains, impact spray and two ripple bands. Flow direction is illustrative. See the [Sinnoh survey](sinnoh-survey.md) for the close-ups.

## Unova · Black and White v19 · #172

The v19 adds an 896 × 576 cell sheet at L1, L2, L4 and L8. Keep its generated WebP tiles under `target/terrain-stage/black-white`. This directory is outside v18. The preview assumes the staged HGSS, Emerald and Platinum packages are already available. Start with a vector build so the bake receives current geometry.

```sh
export POKECO_TERRAIN_STAGE=1
POKECO_UNOVA_PREVIEW=0 node scripts/build-web.ts
export POKECO_UNOVA_PREVIEW=1
node scripts/bake-hgss.ts --sheet black-white
node scripts/build-web.ts
node scripts/check-unova-preview.ts
node scripts/check-gpu-terrain.ts
```

[Village Bridge](https://bulbapedia.bulbagarden.net/wiki/Village_Bridge) spans a river. [Tubeline Bridge](https://bulbapedia.bulbagarden.net/wiki/Tubeline_Bridge) has a lower railway. Do not infer a river solely from the bridge name. The five named bridge sources live in `editions/black-white.json`. The river course, dunes, reed density and bank offsets are original schematic choices. Local distance fields blend the marsh and sand into grass before slicing. Check the west approach to Marvelous Bridge, Route 18 and Lostlorn Forest on land. The local review writes nine views in two renderers at three widths to `target/unova-review`.

The v19 (#172) adds 35 original vector exteriors across 13 settlements. This brings the local inventory to 93 sites and 355 buildings, covering 66 of 116 settlement entries. The other 50 include [Black City](https://bulbapedia.bulbagarden.net/wiki/Black_City) and [White Forest](https://bulbapedia.bulbagarden.net/wiki/White_Forest), which share cell [689,306] and are shown separately by the edition selector (#181). See the town sources in `town-buildings.json` for facility identities. Footprints, street paths and door lights are schematic. The v18 baseline had 80 sites and 320 buildings. Village Bridge houses, the lower railway, seasonal marshes, sequel entrances and L16/L32 tiles remain open.

Check the beach walk, Surf and dive boundaries at [Undella Bay](https://bulbapedia.bulbagarden.net/wiki/Undella_Bay). At [Skyarrow Bridge](https://bulbapedia.bulbagarden.net/wiki/Skyarrow_Bridge), check the four main-span towers over water and the cable fade on zoom. Shorelines and tower positions are schematic.

## District geometry before baking · #195–198, #200

These edits use the existing vector sheets. The sources establish connections and landmarks. Polygon vertices, road widths, station offsets and translations of descriptive labels are schematic. Keep them editable in `data/world/regional-layouts/` and keep transport conditions in `data/world/editions/`.

- X/Y · [Lumiose](https://bulbapedia.bulbagarden.net/wiki/Lumiose_City) links five road gates with a ring around Prism Tower, four avenues and canal crossings. Keep the Z-A scene separate. [Snowbelle](https://bulbapedia.bulbagarden.net/wiki/Snowbelle_City) has a local snow field beside Route 20.
- Sun/Moon · [Seafolk Village](https://bulbapedia.bulbagarden.net/wiki/Seafolk_Village) connects floating facilities to Poni by wooden walkways. The ferry retains its own restrictions.
- Sword/Shield · [Wyndon](https://bulbapedia.bulbagarden.net/wiki/Wyndon) keeps its main station and stadium apart from the tower monorail. Supply `tower-access` for the key or postgame. The station carries the Rose Tower name. The landmark retains Battle Tower for encounter matching. Automatic story-dependent naming remains open.
- Scarlet/Violet · [Levincia](https://bulbapedia.bulbagarden.net/wiki/Levincia) joins the two districts across the inlet. Keep the eastern swim requirement. Historical harbor use provides no evidence for a ferry.

Run `node --test tests/regional-landforms.test.ts`, then rebuild and run `node scripts/check-atlas-api.ts`. Recheck the district centers at 320, 360 and 1366 px before authoring roofs or baking tiles.
