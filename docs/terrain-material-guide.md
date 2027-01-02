# Procedural terrain material guide

English | [中文](../zh_CN/docs/terrain-material-guide.md) · [Terrain rollout](terrain-texture-plan.md) · [Terrain asset management](terrain-assets.md)

The atlas uses original, deterministic procedural relief painted into its continuous regional sheets. [`scripts/hgss-art.ts`](../scripts/hgss-art.ts) is the reference implementation for the mountain range, snowline, volcanic terrain, ocean and coast. The original Cinnabar Island prototype and its integration use the same noise, palette and hillshading approach.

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

Supply `volcanicRelief` with a `VolcanicProfile` and a coast-distance sampler. Set bounds and scale in sheet cells, then define the summit, crater radii, cone height, crater depth, shoulders and bay in local art units. The bay controls the southwest lowland independently of route geometry.

The key controls are:

- **Radial drainage:** rotate and warp the direction from the summit and sample noise around a circle. Modulate a few frequencies by normalized radial distance so channels branch and fade before they reach the shore. Cartesian ridges add irregular variation across the shoulders.
- **Shallow crater lip:** use an exponential outer cone, a smooth depression inside normalized crater radius 1, and a narrow, noise-modulated Gaussian lip. The near and far slopes receive the same northwest lighting as the rest of the island.
- **Scree and sand:** reduce relief toward the coast and lowland fan using smoothstep. Mix mineral and sand palettes by that continuous weight, with seeded grain and sparse position-stable stone chips within the transition.
- **Southwest landing.** Use a noise-warped ellipse for the low bay below the Pokémon Center. Route 21 wraps around the west coast and approaches the southwest bay from the south. The original shoulders, crater and broad sandy bay retain the prototype profile.

These heights describe the relative artistic relief in local art units. They are useful for checking the gradient from shore to foothill, ridge, crater lip and crater floor.

![Cinnabar volcanic relief and southwest landing in the atlas](assets/terrain-texture-demo/cinnabar-volcanic-coastal-access.jpg)

Route 21 lands at `[466,436]`. From the Pokémon Center `[470,431]`, the mountain trail climbs north to `[470,423]`, east to `[482,423]`, then enters the crater from the south at `[482,417]`. The atlas-specific western leg of Route 20 connects the crater underground to Seafoam’s southeast cave mouth. The approved volcanic relief and coastline remain unchanged. Rust and API regressions cover the water-to-land transition, the inland path and the tunnel connection.

## Seafoam Islands and shallow-water reefs

Two rocky hills on the northeastern island frame a sandy saddle. Their south-facing cave mouths follow the endpoints of the cave segment and respect the building layer and cave category. Reefs follow the western and southern shallows. The forked southwestern islet is about 32 cells wide and the northeastern main island about 23 cells wide, with a widened channel after shifting the islet one cell west and two south. A separate two-way branch from the southeast cave leads through the south shore, crosses the channel by Surf, and follows a straight beach path across the islet. The main route crosses the cave to the northwest mouth and follows the straight sandy saddle to the east coast.

![Seafoam Islands](assets/terrain-texture-demo/seafoam.jpg)

`reefStamp(variant)` in `scripts/hgss-art.ts` returns a transparent canvas. Choose 0 for a solitary rock, 1 for a cluster or 2 for a long reef. Sloping facets, noise, northwest lighting and foam are computed once per variant during baking. Each sample below occupies 192 × 144 pixels.

![Reef samples](assets/terrain-texture-demo/reef-stamps.png)

For Hoenn or other regional sheets, place reefs as `[x, y, radius, variant]` in sheet cells. Alternate profiles along shallow edges, keeping surf lanes and landfalls clear. Stamp the continuous sheet before slicing. Reefs provide visual guidance while route data defines traversal.

## Reusable cliff-aligned cave entrance

Mt. Moon and Seafoam share the original procedural `paintCaveExterior` in `typescript/town-buildings.ts`. The renderer caches a single transparent 200 × 144 stamp with a low recess, broken rock strata and scattered scree. The exterior fades in from 6 to 10 CSS pixels per cell. Keep it on the building layer so hiding entrances leaves the underlying relief intact.

For the standard 2.5 × 1.8 cell footprint, centre the exterior 0.9 cells above the route node. `caveFace` projects the endpoint onto the rounded rock contour, measures the slope across the opening and turns the threshold toward the approach. The entrance shading extends at most one fifth of the footprint width (normally 0.5 cells), independent of the distance to the route node. If no suitable contour lies within 1.25 footprint widths, no entrance is drawn. Check the slope at 12 and 32 pixels per cell with routes both on and off.

## Mt. Moon summit clearing

Mt. Moon uses the shared ridged material. Distance to the outer mountain and the clearing shapes a raised, irregular platform framed by rock. The western pond uses a blue-green freshwater palette with a gradual shallow edge. The shop stands between the fenced pond and the northeast entrance, 7.5 cells west of its trail node. A staggered grove backs the shop. A second grove frames a narrow clearing east of the cave. Terrain tiles reserve open ground. The shop, its shadow and its short access path are drawn together on the building layer. The northeast and southeast cave mouths face south. The shop and both square entrances belong to the independent exterior catalogue, with category visibility and override support.

![Mt. Moon Square](assets/terrain-texture-demo/mt-moon-square.jpg)

The southeast spur and outer wall share a single height field. Only the edge of the clearing slopes down to the grass. Around the pond, `flowerBed` reuses the terrain flower brush with a local seed. The original `paintFence` brush in `typescript/town-buildings.ts` spaces posts along runs in local cells. Leave gaps toward the shop and the southern path. Hiding buildings removes the fence while the flowers stay on the terrain.

![The summit garden and connected ridge](assets/terrain-texture-demo/mt-moon-garden.jpg)

![Mt. Moon routes](assets/terrain-texture-demo/mt-moon-routes.jpg)

The edition graph retains the underground connection between Routes 3 and 4. Route 3 also connects to the northeast square entrance, while the southeast entrance connects to Route 4. The square trail is two-way and Route 4 descends east toward Cerulean City. [Mt. Moon Square](https://bulbapedia.bulbagarden.net/wiki/Mt._Moon_Square) · [HGSS walkthrough](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_25)

## Generation and acceptance

1. Update the edition's regional layout and the affected material profile. Run `cargo test --locked -p pokeco-world` and `pnpm run typecheck`.
2. Run `pnpm run build` to generate the updated sheet inputs, then `node scripts/bake-hgss.ts` and `node scripts/bake-hgss-closeup.ts --publish` for HGSS. Rebake when either the material implementation or its source geometry changes.
3. Check the overview, regional view and L1/L2/L4/L8 tiles, plus L16/L32 where a close-up patch exists. Enable the near-view experiment with `?closeup=1`. Inspect the material with place names and routes visible.
4. Verify overlapping WebP gutters using the close-up bake report. The current gates are edge MAE below 6, corner MAE below 7 and pre-encoding cross-origin MAE at most 0.1, on the 0–255 scale. Run the existing browser tests for tile loading, fallback, memory and interaction.
5. Pack the affected packages into a fresh, versioned GitHub Release and verify the restored assets against the updated manifest. Rebuild with `CI=true` to ensure the published assets and source geometry agree. See the [asset workflow](terrain-assets.md).

## Hoenn · Emerald

- Paint before slicing. Erode contours by less than one cell outside route and place clearances. Check each walk, trail and bike cell including shore transfers against the rounded raster mask. Correct shores in the layout and preserve the route anchors.
- Mt. Chimney shares an elliptical rim between height and shading. Use eroded radial gullies, basalt and static lava. Blend ash across Route 113 and wind-shaped dunes on Route 111. Reuse the canopy brush with humid greens around Fortree.
- Count deep sea and the lagoon as water for coast distance. Preserve depth in a separate mask so Dive patches never acquire beaches. Use pale rock and short ridges around Sootopolis. The existing graph controls Dive entry and the separate underwater scenes.
- After a local build run `node scripts/bake-hgss.ts --sheet emerald`, then use `--package hoenn-base` with the [asset workflow](terrain-assets.md).

### Small islands, waterfalls and coral shoals

Use shorter ridge scales and compact relief fields on small islands. Sample the waterfall curtain inside its authored water channel, align shading to the southern cliff, and retain the dry landing at the upper edge. Tint submerged coral shelves with continuous spatial falloff, then scatter seeded coral clusters around the clear Surf corridor. Wooden rafts and houses belong to the building layer. The global ocean background no longer paints a fixed decorative grid.

### Shallow-water route guidance

Reuse the three original fractured-reef stamps in small groups. Author shelves, sandy islets and rock margins against the regional layout. Choose the closest safe position to each authored reef guide within its bounded search area. Validate its entire footprint in eroded shallow water, separation from other reefs and both authored and rounded routes. Render from the same sheet coordinates before slicing and retain the minimum accepted cluster count. The painter keeps the deep Dive patches free of surface reef stamps. The summit terrace uses a plateau height constraint, small-scale ridges and a softly worn trail, with the interactive trail rendered separately.

## Waterfalls · [#141](https://github.com/GarfieldZHU/Pokeco/issues/141)

Use surface 17 (`waterfall`) above connected water and between rock faces. Author the four corners clockwise from the upper left, with horizontal lip and foot. The current brush supports south-facing drops only. Keep the upper pool, plunge pool and banks as separate polygons. The default building allowlist excludes the curtain. Use the existing travel requirements for climbing. A waterfall alone never creates a route.

- HGSS [Tohjo Falls](https://bulbapedia.bulbagarden.net/wiki/Tohjo_Falls) uses a schematic cutaway. Ascend the west fall, cross the shared upper pool, descend the east fall. [Route 47](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_47) has two independent coastal drops.
- ORAS [Meteor Falls](https://bulbapedia.bulbagarden.net/wiki/Meteor_Falls) shows the main chamber in cutaway, with the through path below the plunge pool. Keep the outdoor [Route 114](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_114) lake separate. [Route 119](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_119) has two drops around the Weather Institute bridge. Approach [Ever Grande](https://bulbapedia.bulbagarden.net/wiki/Ever_Grande_City) from Route 128 to the south.

The baker merges the curtain into the wet mask before computing shore distance. In sheet coordinates, `paintFalls` shades fractured banks, refracted streaks, crest, mist and an elliptical foam ring after wave decoration and before slicing. Bump the waterfall recipe in `scripts/sheet-input.ts` when changing its output. Check both approaches, route visibility, vector fallback and tile gutters. Cave entrances stay on the switchable building layer.

## Connected rivers and bridges · [#142](https://github.com/GarfieldZHU/Pokeco/issues/142)

The regional sheets combine game landmarks with schematic drainage. The mouths requested in #142 and the Route 15 crossing over the new bay are atlas interpretations. They do not add travel links or change encounter tables. For example, [Route 42](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_42) has two separate Surf crossings in the game. Their confluence is downstream of the road. The [Route 104 pond](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_104) drains west in this atlas.

- Johto connects the Violet moat and Route 32 boardwalk to the south coast, joins the Mt. Mortar channels south of Route 42, and feeds both Tohjo curtains from Mt. Silver.
- Kanto opens the north Cerulean river and east power canal, extends the ferry channel to Vermilion Port and takes [Silence Bridge](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_12) over the eastern bay.
- Hoenn links the Meteor plunge pool to the Route 114 lake and north outlet, keeps the two drops on the 119–118 river, preserves the shallow ring around Mt. Pyre and opens the Route 104 creek.

Overlay the channels after land and extend each outlet through the coastline. Keep the water mask continuous under decks. Define only the actual deck spans in `riverBridges` in `typescript/map-lines.ts`. The route layer draws the planks. The baker checks dry landings, checks wet crossings on those roads, and flood-fills ten local systems at cell centres after contour rounding and erosion. Check raw and rounded Surf/ferry approaches separately. Never infer navigability from the flood fill.

Waterfall v2 carries upstream streaks over an irregular lip and fans them out into broken spray. Shelf heights on both banks use the regional northwest light. Keep foam and rocks off the opposite surface. Render the water treatment after ordinary wave decoration so horizontal ripples cannot cut across the drop.

## Ground contact and shore materials (#221)

The elevation cache fits contact shade to facade width and offsets it southeast. A one-percent alpha difference lights the northwest silhouette inside the stamp. The bottom 16% is excluded from the rim so door steps stay clear. Both passes run before downsampling. Building hit boxes and the 6–10 CSS px/cell fade stay unchanged. The [water field](gpu-terrain.md) supplies depth, bank wetness, foam and sky response without changing the tile pyramid. Keep the highest terrain level until the independent compact-field quality check passes.
