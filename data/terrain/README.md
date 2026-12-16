**English** | [中文](../../zh_CN/data/terrain/README.md)

# Scene texture pilot

Original procedural artwork for [#96](https://github.com/GarfieldZHU/Pokeco/issues/96), under the [project MIT license](../../LICENSE). The pilot uses the Pokéco terrain demo baked from the ordered polygons and contour profiles at d893831. No game screenshots are embedded. Routes and place labels remain interactive. The Route 29 roofs belong to the source scene terrain.

Run `pnpm run build` and `pnpm run preview`. Open `/?lang=zh&terrain=johto-kanto-border#map`, substituting any ID in manifest.json. Normal world navigation stays unchanged. Run `node scripts/check-terrain-pilot.ts [output-directory]` with Playwright Chromium for desktop and mobile comparisons.

The build checks the edition, dimensions, layers and contour radii against the manifest before publishing a versioned descriptor on each scene. Remove a stale entry until replacement imagery is available. These are precomputed assets. The static build does not regenerate artwork. Each cell spans 16 pixels. preview.webp is quarter scale. The x-y.webp names are full-resolution pixel origins with 512-pixel cores and 16 pixels of padding per side. Missing detail leaves the preview visible. Missing previews use the vector painter.

## Stage 2 · Continuous HGSS and world water

Use `/?lang=zh&terrain=hgss#map` to focus the real world map. The world, regional view and five registered surface crops share the HGSS projection and the same texture pyramid. The three explicit stage 1 links still show independent illustrations. Other regions keep their existing land. World water uses a blue offshore gradient, turquoise shallows, a darker dive layer and separate lake and lagoon colours. Depth and lighting are illustrative.

The original [art generator](../../scripts/hgss-art.ts) builds a common mask from 768 × 512 cells at 8 pixels per cell. It computes distances, relief, seeded vegetation and shore colours across the whole plane before downsampling. Walking routes exclude tree centres within three cells. Registered roofs have a three-cell margin plus one extra cell on the door side. [Town exteriors](../../typescript/town-buildings.ts) own the palette, contact shadow and paths. Routes, labels and buildings stay interactive. Open sea fades to transparency over the shared world ocean.

Run `pnpm run build`, then `node scripts/bake-hgss.ts` with Playwright Chromium and rebuild to publish. The source hash covers shapes, profile, edition, routes, place cells and town clearances. Stale imagery falls back to vectors. Regenerate after changes to the generator too. The release contains a 240 × 160 preview, a 768 × 512 base and 126 tiles at 2, 4 and 8 pixels per cell. Cores span 512 pixels with a 16-pixel gutter. Four concurrent requests and a 40 MiB decoded sheet cache bound loading. Missing tiles use a resident parent or the base.

Run `node scripts/check-terrain-seams.ts` and `node scripts/check-hgss.ts [output-directory] [previous-dist]`. The latter compares browser-emulated viewports, optional previous-build captures, per-response gzip estimates, 120 frame intervals and the resident sheet bitmap cache. It excludes transient decode buffers, canvas backing stores and GPU allocations. Recheck on a phone and deployed Pages before claiming production performance.
