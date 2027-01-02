# Grass and flower habitats

English | [中文](../zh_CN/docs/vegetation.md)

[Tracking #227](https://github.com/GarfieldZHU/Pokeco/issues/227) · [Map API](api.md)

Enable **Grass & flowers** in the map layers or call `map.setLayerVisibility('terrain:vegetation', true)` on a supported view. Pass `false` to restore the base map. Check `map.listLayers()` before enabling. Each view starts off. The terrain switch masks the layer. Turning textures off retains simple colored footprints. An overview omits individual patches.

## Evidence and precision

[Grass mechanics](https://bulbapedia.bulbagarden.net/wiki/Tall_grass) vary by game. The pinned PokéAPI tables link location areas to encounters, versions and slots. Match the slot's method for each version before drawing a patch. Walk (1) also applies to caves and needs an independent route reference. Dark grass (8) and regular grass have separate footprints. Rustling (9) is a transient event in normal grass. Yellow (14), purple (15) and red (16) denote flowers. A clipped hedge is decorative and must never create an encounter.

The source of truth is [vegetation.json](../data/world/vegetation.json). Each row records a route, edition sheet, area, versions, reference and patches. Each patch gives a motif, method (null for decoration), center and two radii in sheet cells. The road and habitat use the same projection. Original vector tufts follow an irregular perimeter. All outlines, sizes and densities are schematic. They cannot locate a species more precisely than the encounter record. No game images or extra terrain release are required.

## Review

Check both sides of the road, water edges and towns at multiple scales. The first survey covers Kanto 1, Johto 29, Hoenn 119, Sinnoh 201 and southern 210, Unova 3, Kalos 4 and 7. To extend it, verify a game-specific reference and the snapshot, then add a row and run the map tests. Leave unsupported routes blank. Future surveys should distinguish seasonal foliage, phenomena and version-specific alternative layouts.

## Adding a patch

Use `[motif, method, x, y, radiusX, radiusY]`. The renderer centers cell (x, y) at (x + 0.5, y + 0.5). For example, `["dark", 8, 643, 343, 5, 4]` marks a schematic patch on [Unova Route 3](https://bulbapedia.bulbagarden.net/wiki/Unova_Route_3). Use the following combinations.

| Motif | Method | Example reference |
| --- | --- | --- |
| grass | 1 | [Route 201](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_201) |
| long | 1 | [Route 119](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_119) |
| dark | 8 | [Route 3](https://bulbapedia.bulbagarden.net/wiki/Unova_Route_3) |
| yellow, red | 14, 16 | [Parterre Way](https://bulbapedia.bulbagarden.net/wiki/Kalos_Route_4) |
| purple | 15 | [Rivière Walk](https://bulbapedia.bulbagarden.net/wiki/Kalos_Route_7) |
| shrub | null | Parterre Way hedge mazes |

After building, run `node scripts/check-encounters.ts` for edition, method and route clearance, `node scripts/check-atlas-api.ts` for dry ground and view availability, and `node scripts/check-vegetation.ts` for browser rendering. Inspect the baked imagery too. A vector land cell can still contain painted tree canopies.

The optional module loads on first enable. Each sheet caches deterministic vector paths. The renderer skips offscreen patches and paints the visible ones below roads and buildings. Footprints fade in from 2 to 5 CSS pixels per cell. Leaf detail fades in from 4 to 9. Disabling the layer retains the cache and stops drawing.
