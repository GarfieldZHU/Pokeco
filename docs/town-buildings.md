# Town exteriors and vector terrain

English | [中文](../zh_CN/docs/town-buildings.md) · [Map design](map-design.md) · [Regional coverage](region-coverage.md)

The current eight surface edition sheets contain 116 settlement entries. Showing each game's known facilities is feasible with a reviewed exterior inventory for each edition. The pinned PokéAPI data helps match and localize places. Its location and area endpoints describe geography and encounters at the named-place level. Building footprints and town streets need edition-specific references and authored map positions. [PokéAPI location schema](https://pokeapi.co/v2#locations-group)

## Pilot

The HeartGold / SoulSilver sheet includes seven exteriors in two towns. New Bark Town has Elm's lab, the player's house, Lyra or Ethan's house and a residence. Cherrygrove has the Pokémon Center, Poké Mart and the guide's house. The lab keeps the existing atlas anchor. The exterior footprints, streets and vector roof artwork are original schematic cartography. Positions describe this atlas's layout. [Nintendo edition guide](https://www.nintendo.com/eu/media/downloads/migration_1/BROCHURE_POK_GOLD_SILVER_EN.pdf#page=7) · [New Bark walkthrough](https://bulbapedia.bulbagarden.net/wiki/Appendix:HeartGold_and_SoulSilver_walkthrough/Section_1) · [Cherrygrove walkthrough](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_2)

Use **Town buildings** in the region index, open a pilot settlement with Enter or double click, or zoom in normally. Buildings fade in when a sheet cell occupies 6–10 CSS pixels. Select a roof to pick the feature. The layer has its own toggle. The world map and edition views share the same authored footprints. A data build emits `town-building-coverage.json` with the number of mapped exteriors for every settlement.

The edition sheet provides all terrain and through-routes. Author roof footprints and local street branches with verified edition anchors. The build checks the full roof and street envelopes against dry land and requires local branches to connect to the edition routes. [Registration and release checks](map-fusion-review.md)

The terrain palette uses eleven original vector motifs for grass, trees, relief, water, gravel, paving, snow, sand, reeds, crystals and deep water. The terrain renderer caches three pixel densities while keeping the texture aligned to atlas coordinates. When a surface inset exceeds the normal texture-cache resolution, the painter redraws only the visible crop at the screen's pixel density. [Motif source](../typescript/terrain-motifs.ts)

At the pilot zoom, a 70-frame local Chrome sample after warmup measured 1.4 ms P95 Canvas submission at 1366 px and 1.9 ms at 360 px with DPR 2. P95 frame intervals were 16.7 and 16.8 ms. The latter uses a desktop mobile viewport.

The current inventory includes 13 exteriors in New Bark, Cherrygrove, Violet and Azalea. Mt. Moon Square adds three independent landmark exteriors, including its shop and two cave mouths. The settlement coverage denominator remains 116.

## Rollout plan

| Batch | Edition sheets | Settlements | Acceptance |
| --- | --- | ---: | --- |
| 1 | HeartGold / SoulSilver | 20 | Four towns and the Mt. Moon Square landmark are mapped. Survey the remaining 16 towns and all wild exteriors. Confirm edition, verified facilities, footprints and regional entry alignment. |
| 2 | Emerald and Platinum | 33 | Verify facilities in the selected editions, including coastal settlements, caves and unique institutions. Check intersections with terrain and approaches. |
| 3 | Black / White and X / Y | 31 | Record multi-block cities and their neighbourhoods, and prioritize verifiable service buildings, gyms, stations and landmarks. |
| 4 | Sun / Moon, Sword / Shield and Scarlet / Violet | 32 | Verify open-area elevations and edge cases in combined facilities. Keep distinct game layouts and surveyed subareas under stable IDs. |

Each batch should publish its per-edition inventory with source URLs, buildings mapped and exterior coverage gaps. Require footprint validation, terrain and entrance checks, a narrow-screen walkthrough and cache measurements before promotion. Exact positions need their own control points and review. Interior levels can use the existing layer transfers after entrances are surveyed.
