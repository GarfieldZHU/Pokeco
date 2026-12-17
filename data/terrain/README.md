**English** | [中文](../../zh_CN/data/terrain/README.md)

# Scene texture pilot

Original procedural artwork for [#96](https://github.com/GarfieldZHU/Pokeco/issues/96), under the [project MIT license](../../LICENSE). The pilot uses the Pokéco terrain demo baked from the ordered polygons and contour profiles at d893831. No game screenshots are embedded. Routes and place labels remain interactive. The historical Route 29 demo baked six schematic houses into the imagery. The replacement tiles use the original ground polygons. Earlier comparison images document the prototype.

## Building layer contract

- `-towns` identifies the scene extent. Exclude every `roof` polygon before generating previews, tiles and gutters. Paint continuous ground under each footprint. Keep roofs, walls, doors, windows, contact shadows and selection effects out of the terrain. Hash only ground inputs for scene textures. The continuous sheet also tracks vegetation clearances.
- Legacy scene footprints render as schematic exteriors under `buildings`. Call `map.setLayerVisibility('buildings', false)` for the current view. Texture, route and place visibility remain independent. Registered buildings use the town inventory. Schematic footprints create no additional places.
- **Planned customization** will key appearance, visibility and position overrides by edition and stable building ID. New buildings need distinct IDs. Move entrances, shadows, labels and hit bounds together. Disable building hits when hidden. Removing overrides restores the authored records. Draw each registered footprint once. Reuse terrain for appearance changes and review vegetation when moving beyond a clearance. There is no per-building editor API yet.
- Review previews, detail, fallback and textures-off views for residual roofs and shadows. Showing buildings again must restore identical pixels. Toggling buildings must not refetch terrain.

Run `pnpm run build` and `pnpm run preview`. Open `/?lang=zh&terrain=johto-kanto-border#map`, substituting any ID in manifest.json. Normal world navigation stays unchanged. Run `node scripts/check-terrain-pilot.ts [output-directory]` with Playwright Chromium for desktop and mobile comparisons.

The build checks the edition, dimensions, layers and contour radii against the manifest before publishing a versioned descriptor on each scene. Remove a stale entry until replacement imagery is available. These are precomputed assets. The static build does not regenerate artwork. Each cell spans 16 pixels. preview.webp is quarter scale. The x-y.webp names are full-resolution pixel origins with 512-pixel cores and 16 pixels of padding per side. Missing detail leaves the preview visible. Missing previews use the vector painter.

## Stage 2 · Continuous HGSS and world water

Use `/?lang=zh&terrain=hgss#map` to focus the real world map. The world, regional view and five registered surface crops share the HGSS projection and the same texture pyramid. The three explicit stage 1 links still show independent illustrations. Other regions keep their existing land. World water uses a blue offshore gradient, turquoise shallows, a darker dive layer and separate lake and lagoon colours. Depth and lighting are illustrative.

The original [art generator](../../scripts/hgss-art.ts) builds a common mask from 768 × 512 cells at 8 pixels per cell. It computes distances, relief, seeded vegetation and shore colours across the whole plane before downsampling. Walking routes exclude tree centres within three cells. Registered roofs have a three-cell margin plus one extra cell on the door side. [Town exteriors](../../typescript/town-buildings.ts) own the palette, contact shadow and paths. Routes, labels and buildings stay interactive. Open sea fades to transparency over the shared world ocean.

Run `pnpm run build`, then `node scripts/bake-hgss.ts` with Playwright Chromium and rebuild to publish. The source hash covers shapes, profile, edition, routes, place cells and town clearances. Stale imagery falls back to vectors. Regenerate after changes to the generator too. The release contains a 240 × 160 preview, a 768 × 512 base and 126 tiles at 2, 4 and 8 pixels per cell. Cores span 512 pixels with a 16-pixel gutter. Four concurrent requests and a 40 MiB decoded sheet cache bound loading. Missing tiles use a resident parent or the base.

Run `node scripts/check-terrain-seams.ts` and `node scripts/check-hgss.ts [output-directory] [previous-dist]`. The latter compares browser-emulated viewports, optional previous-build captures, per-response gzip estimates, 120 frame intervals and the resident sheet bitmap cache. It excludes transient decode buffers, canvas backing stores and GPU allocations. Recheck on a phone and deployed Pages before claiming production performance.

## Optional close-up pilot

After building, run `node scripts/bake-hgss-closeup.ts --publish` to produce the two sparse patches in `hgss/closeup/`, then rebuild. The manifest records the same source hash, 32-cell-aligned patch bounds, 512-pixel cores and 16-pixel gutters at levels 16 and 32. The release builder copies only declared tiles with a matching source hash. The demo option `?terrain=hgss&closeup=1#map` enables the pilot at close zoom. Outside coverage the v1 pyramid is used. Verify the shared edges and runtime fallback with `node scripts/check-terrain-seams.ts` and `node scripts/check-hgss-closeup.ts`. See the [terrain plan](../../docs/terrain-texture-plan.md) for measured limits.

## Asset sync and immutable release workflow

Baked WebP tiles are **not** committed to Git. Only `data/terrain/assets-manifest.json`, `data/terrain/manifest.json`, and this README stay tracked.

- **Restore locally or in CI**: `node scripts/sync-terrain.ts --restore` downloads the verified `.tar.gz` archives from GitHub Releases and installs them atomically; `node scripts/sync-terrain.ts --check` verifies all three layers (input hash, archive SHA-256, and every extracted file's byte count & SHA-256 with no stray files).
- **Publish rebaked assets**: After running a bake script (`bake-hgss.ts`, `bake-hgss-closeup.ts --publish`, or a future regional baker), run `node scripts/sync-terrain.ts --pack target/terrain-release --tag <release-tag>` to package archives and update `data/terrain/assets-manifest.json`, then publish via **draft GitHub Release → upload archives → verify SHA-256 → publish (`--draft=false`) → commit updated `assets-manifest.json`**. See [terrain asset management](../../docs/terrain-assets.md) for full details and future PMTiles criteria.
