# Procedural terrain material guide

English | [中文](../zh_CN/docs/terrain-material-guide.md) · [Terrain rollout](terrain-texture-plan.md) · [Terrain asset management](terrain-assets.md)

The atlas uses original, deterministic procedural relief painted into its continuous regional sheets. [`scripts/hgss-art.ts`](../scripts/hgss-art.ts) is the reference implementation for the mountain range, snowline, volcanic terrain, ocean and coast. The Cinnabar Island V5 prototype and its integration use the same noise, palette and hillshading approach.

## Art direction and geographic constraints

- Reference the relevant game's map for shore access, the relative locations of peaks, craters, settlements and entrances, and the direction of elevation changes. Design continuous natural contours and gradients at the atlas scale. Keep the authored regional sheet and stable IDs as the geographic source.
- Use the Mt. Silver relief as the visual reference. Aim for subdued mineral colours, broad eroded ridges, softer footslopes, coherent northwest lighting and fine sediment detail. Keep the contrast and size of terrain features consistent with nearby forests, coastlines and existing mountain ranges.
- Preserve clearance for buildings and walking routes. Check every anchor and every intermediate cell of the authored walk against the land mask, including shore endpoints. Buildings are managed by the separate exterior layer.

## Shared relief recipe

1. Rasterize the authored land, terrain and snow polygons into the regional mask.
2. Compute distance fields to the coastline and the boundaries of relevant terrain classes. Use distances and smoothstep weights to ease between foothills, exposed rock, sand and lowlands.
3. Warp the sampling coordinates with seeded, multi-scale value noise. Combine ridged noise at several wavelengths to form broad relief, branching crests and smaller erosion channels.
4. Estimate the slope with central height differences. The northwest light uses the existing atlas coefficients `0.74` and `0.67`. Shade through the shared rock palette and add small-scale mineral grain and curvature detail.
5. Keep relief fields and decorative features in shared sheet coordinates. Sample them at every tile's origin and density. Bake the full base pyramid once, then replay the same inputs for individual high-resolution patches.

## Mountains, snow and volcanoes

| Material | Relief | Colour and transitions |
| --- | --- | --- |
| Mountain range | Combine ridges at wavelengths 145, 65, 28 and 11 reference art units. Weight the height by distance to upland, exposed rock and peak boundaries. | Slate-grey shadows, muted ochre highlights and a graded lichen/grass transition at the foothill. |
| Snow mountain | Use the same continuous relief for both rock and snow. Vary the snowline with the signed snow-mask distance, directional light and spatial noise. | Cool blue-grey shadow, warm off-white highlight and irregular rocky outcrops. Preserve the visible mountain topography under the snow. |
| Volcano | Begin with a continuous cone, optional asymmetric shoulders and an elliptical crater. Use domain warping and low-amplitude radial drainage, combined with branching multi-scale ridges. | Mix the shared rock palette with warm oxidized rock and dark basalt. Shade the inner bowl, use a thin weathered summit lip and grade the scree into sand through distance and noise. |

Mountain and snow controls currently live in `makeArt`. To introduce another region's ranges, tune their masks, ridge wavelengths, height amplitudes and palettes using the same relative scale and lighting.

![Mt. Silver rock relief and snowline](assets/terrain-texture-demo/johto-kanto-border-after.jpg)

## Reusable volcanic profile

`volcanicRelief` takes a `VolcanicProfile`, a coastline-distance sampler and authored lowland walking paths. The Cinnabar preset specifies a bounding rectangle in sheet cells, the scale in local art units per cell, the summit position, crater radii, cone height, crater depth, secondary shoulders and the sandy bay. To adapt the material to another volcano, author its terrain mask, enter a profile in local coordinates and supply any coastal access path from its regional sheet.

The key controls are:

- **Radial drainage:** rotate and warp the direction from the summit and sample noise around a circle. Modulate a few frequencies by normalized radial distance so channels branch and fade before they reach the shore. Cartesian ridges add irregular variation across the shoulders.
- **Shallow crater lip:** use an exponential outer cone, a smooth depression inside normalized crater radius 1, and a narrow, noise-modulated Gaussian lip. The near and far slopes receive the same northwest lighting as the rest of the island.
- **Scree and sand:** reduce relief toward the coast and lowland fan using smoothstep. Mix mineral and sand palettes by that continuous weight, with seeded grain and sparse position-stable stone chips within the transition.
- **Walkable coastal shelf:** derive distance from the actual walk centreline. Cinnabar's Route 21 corridor uses a flat core with a half-width of 1.25 cells and a feathered transition over 2.5 cells on the uphill side. Extend the low shelf seaward to the west and move the western shoulder east by about 2.5 cells, leaving a sandy connection between the settlement and the north shore. The authored vector volcanic mask also excludes the corridor.

These heights describe the relative artistic relief in local art units. They are useful for checking the gradient from shore to foothill, ridge, crater lip and crater floor.

![Cinnabar volcanic relief and west coastal walk in the atlas](assets/terrain-texture-demo/cinnabar-volcanic-coastal-access.jpg)

The Cinnabar baseline keeps three existing surface nodes on land: the settlement at `[470,431]`, the Route 20 shore at `[500,417]`, and the Route 21 shore at `[478,405]`. The northwest walking approach has a measured centreline maximum height of 1.12 art units, compared with approximately 168 at the crater rim and 82 on the crater floor. The Rust terrain regression checks the surface of all three anchors and both walking approaches.

## Generation and acceptance

1. Update the edition's regional layout and the affected material profile. Run `cargo test --locked -p pokeco-world` and `pnpm run typecheck`.
2. Run `pnpm run build` to generate the updated sheet inputs, then `node scripts/bake-hgss.ts` and `node scripts/bake-hgss-closeup.ts --publish` for HGSS. Rebake when either the material implementation or its source geometry changes.
3. Check the overview, regional view and L1/L2/L4/L8 tiles, plus L16/L32 where a close-up patch exists. Enable the near-view experiment with `?closeup=1`. Inspect the material with place names and routes visible.
4. Verify overlapping WebP gutters using the close-up bake report. The current gates are edge MAE below 6, corner MAE below 7 and pre-encoding cross-origin MAE at most 0.1, on the 0–255 scale. Run the existing browser tests for tile loading, fallback, memory and interaction.
5. Pack the affected packages into a fresh, versioned GitHub Release and verify the restored assets against the updated manifest. Rebuild with `CI=true` to ensure the published assets and source geometry agree. See the [asset workflow](terrain-assets.md).
