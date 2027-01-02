# Town exteriors and vector terrain

English | [中文](../zh_CN/docs/town-buildings.md) · [Map design](map-design.md) · [Regional coverage](region-coverage.md)

## Edition silhouettes · #208

Use the town maps for [Violet](https://bulbapedia.bulbagarden.net/wiki/Violet_City) (HGSS), [Oldale](https://bulbapedia.bulbagarden.net/wiki/Oldale_Town) (Emerald), [Sandgem](https://bulbapedia.bulbagarden.net/wiki/Sandgem_Town) (Platinum) and [Accumula](https://bulbapedia.bulbagarden.net/wiki/Accumula_Town) (Black/White) to identify facilities. Cross-check the [Center](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9mon_Center) and [Mart](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9_Mart) histories. Use the editions' exterior views as references only. Keep artwork original and under this project's MIT license.

| Edition | Center | Shops |
| --- | --- | --- |
| HGSS | Warm curved red roof, round emblem, pale walls | Blue pitched roof and glazed counter |
| Emerald | Low vermilion cap and broad pale fascia | Blue awning and compact display windows |
| Platinum | Cool red stepped roof and broad glass entrance | Squared blue roof and light trim |
| Black/White | Tall glazed service hall with a red roof | Mart inside. Retain the separate café and market |

These silhouettes, colors and dimensions are atlas interpretations. A named landmark keeps its identifying structure. Simplify shared homes and labs, preserve individual roof colors, keep the roof plane visible and shade the right return. Use a single contact shadow, quiet windows and no tiny text. At small sizes prioritize color, outline and the service symbol. At close range add eaves, glass highlights and a threshold. Use the same art for night, review, Canvas and GPU stamps.

Fit the elevation inside the registered plot, seat its door on the bottom midpoint and match the public entrance to the 0.82-cell lane including shoulders. The Mart should read smaller than a Center on the same plot. Keep existing paths, bridge and cave endpoints, selectable bounds and collision masks. Only change physical plots with surveyed evidence and a terrain rebake. Check small and large zooms, recoloring, night lights, roof toggles, all four browser sizes and the six road benchmark cases before release.

The current eight surface edition sheets contain 116 settlement entries. Showing each game's known facilities is feasible with a reviewed exterior inventory for each edition. The pinned PokéAPI data helps match and localize places. Its location and area endpoints describe geography and encounters at the named-place level. Building footprints and town streets need edition-specific references and authored map positions. [PokéAPI location schema](https://pokeapi.co/v2#locations-group)

The v19 baseline has 355 buildings at 93 sites. The [Unova and Kalos survey](kalos-unova-survey.md) uses local staging. Black City and White Forest share a location and remain edition-specific.

![Edition elevations](assets/buildings/edition-elevations.png)

Rows follow the table. Columns show Center, Mart, home, lab and Gym. The empty Black/White slot is intentional. Of 355 exteriors, 198 use the new vector family, including all 57 Centers and 37 ordinary Marts. Named exceptions keep their own silhouettes. Illustrated landmarks use quieter highlights at small sizes. The vector code and per-site accents live in [town-elevations.ts](../typescript/town-elevations.ts). Door width follows the local street, while the color and material follow the road style. The default shared approach uses stone in cities, wood at Pacifidlog, snow in Snowpoint and earth elsewhere. These materials are cartographic choices.

Run `node scripts/check-town-elevations.ts` after building or pass a deployed base URL and commit. It checks the bottom edge of every vector door at 8, 20, 64 and 128 pixels per cell, restoration after tint changes and distinct edition renders. The reference sheet in `target/208/` uses the same renderer as the atlas.

## Audit data

Read `exterior-audit.json` relative to the release assets directory. Each site records settlement or field scope, source links, footprints, centers and south-edge thresholds in sheet coordinates. Thresholds are schematic. A null game total means no complete census. The browser audit isolates roofs from road and place hits, checks every footprint and restores it pixel for pixel. Physical-device and game layout checks remain separate.

## Exterior lights

The map loads `typescript/town-art.ts` on demand. Its lighting pass fits each illustration into the same bottom-aligned box used to draw the building. For asymmetric artwork, add anchors to `illustrationLights` under the illustration key, as for Sunyshore Lighthouse. The vector fallback uses the shape profile. Wells and ruins default to darkness. These are artistic placements and convey no opening hours.

Use [building overrides](day-night-lighting.md) to set `style.lights` per building. Measure coordinates from the fitted image’s top left, with the bottom right at `[1,1]`. Use `[]` to extinguish the lights and `null` to restore the defaults.

## Platinum exteriors · #157

The v17 atlas promotes 76 lots and adds 10 selectable buildings across [17 settlements](sinnoh-survey.md). Nine original AI-assisted illustrations in `data/buildings/platinum/` use the project MIT license. Other buildings reuse existing façades. Streets stay visible with buildings off. The review overlay reads the same inventory. Each ID carries three localized names. Selection uses the center, access checks use the doorstep. Door orientation and dimensions are schematic. No new interior scenes are implied.

Three original OpenAI-assisted illustrations under MIT distinguish the [Global Terminal](https://bulbapedia.bulbagarden.net/wiki/Global_Terminal), [Oreburgh Mining Museum](https://bulbapedia.bulbagarden.net/wiki/Oreburgh_Mining_Museum) and [Veilstone Department Store](https://bulbapedia.bulbagarden.net/wiki/Veilstone_Department_Store). The globe, fossil relief, terrace and window lights are illustrative. They preserve the existing footprint, door and selection ID. Do not infer additional accessible rooms from the artwork.

## HeartGold / SoulSilver exteriors · #39

The v17 atlas maps 124 buildings across all 20 Johto and Kanto settlements and 20 exteriors at 18 independent sites, including a shop and two mouths at Mt. Moon Square. Of 144 exteriors, 79 have individual designs including all 16 Gyms. Others share residential, service or cave artwork. Counts describe the atlas. The total number of game residences and exact door tiles still need an edition survey.

Use **Town buildings** in the region index, open a settlement with Enter or double click, or zoom in normally. Buildings normally fade in at 6–10 CSS pixels per cell. Below a 390 px canvas short side, all towns share a scale factor of min(1.5, 390 / short side) so distant landmarks still fit. Select a roof to pick the feature. The layer has its own toggle. The world map and edition views share the same authored footprints. A data build emits `town-building-coverage.json` with the number of mapped exteriors for every settlement.

The edition sheet provides all terrain and through-routes. Author roof footprints and local street branches with verified edition anchors. The build checks the full roof and street envelopes against dry land and requires local branches to connect to the edition routes. [Registration and release checks](map-fusion-review.md)

The terrain palette uses eleven original vector motifs for grass, trees, relief, water, gravel, paving, snow, sand, reeds, crystals and deep water. The terrain renderer caches three pixel densities while keeping the texture aligned to atlas coordinates. When a surface inset exceeds the normal texture-cache resolution, the painter redraws only the visible crop at the screen's pixel density. [Motif source](../typescript/terrain-motifs.ts)

### Drawing and registration

Fallback vector elevations use a shallow overhead projection, right return walls, shaded eaves, tile ribs and contact shadows. Doorsteps meet the lower midpoint of the footprint. Bell Tower narrows by tier, Burned Tower has broken beams and Slowpoke Well has a stone rim, water and bucket. Goldenrod uses a round rooftop sign and Celadon a striped green canopy. HGSS Lavender keeps its radio tower and Soul House. The earlier [Pokémon Tower](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9mon_Tower) is an opt-in design for other editions.

The longest projected device edge selects 32, 64, 128, 256, 512 or 1024 px. Small stamps are prefiltered. LRU limits are 256 images and 24 MiB of RGBA pixels. Trees avoid the registered footprint and street mask at bake time. The layer overlays only local streets and exteriors in the same coordinates. Rebake both terrain tiers after moving streets or footprints. Color edits need no rebake.

The [inventory and per-entry sources](../data/world/town-buildings.json) identify sites and functions. Existing places retain edition anchors. Additional residences, footprints, lanes and decoration are schematic. Independent sites are excluded below. The atlas denominator remains 116 settlements.

| Johto | Drawn | Kanto | Drawn |
| --- | ---: | --- | ---: |
| new-bark-town | 4 | pallet-town | 3 |
| cherrygrove-city | 5 | viridian-city | 5 |
| violet-city | 7 | pewter-city | 6 |
| azalea-town | 5 | cerulean-city | 6 |
| goldenrod-city | 14 | vermilion-city | 6 |
| ecruteak-city | 9 | lavender-town | 6 |
| olivine-city | 7 | celadon-city | 8 |
| cianwood-city | 6 | saffron-city | 10 |
| mahogany-town | 4 | fuchsia-city | 6 |
| blackthorn-city | 6 | cinnabar-island | 1 |

## Rollout plan

| Batch | Edition sheets | Settlements | Acceptance |
| --- | --- | ---: | --- |
| 1 | HeartGold / SoulSilver | 20 | All settlements represented. Reconcile individual door tiles, field mouths, water approaches and physical device results. |
| 2 | Emerald and Platinum | 33 | Emerald covers 16 settlements. Verify facilities in the selected editions, including coastal settlements, caves and unique institutions. Check intersections with terrain and approaches. |
| 3 | Black / White and X / Y | 31 | Record multi-block cities and their neighbourhoods, and prioritize verifiable service buildings, gyms, stations and landmarks. |
| 4 | Sun / Moon, Sword / Shield and Scarlet / Violet | 32 | Verify open-area elevations and edge cases in combined facilities. Keep distinct game layouts and surveyed subareas under stable IDs. |

Each batch should publish its per-edition inventory with source URLs, buildings mapped and exterior coverage gaps. Require footprint validation, terrain and entrance checks, a narrow-screen walkthrough and cache measurements before promotion. Exact positions need their own control points and review. Interior levels can use the existing layer transfers after entrances are surveyed.

## Building visibility audit · 2026-12-27 · #39

Matched views at 1366, 360 and 320 CSS px. P1 affects navigation or recognition. P2 affects local appearance.

| Priority | Type | Reproduction | Treatment |
| --- | --- | --- | --- |
| P1 | Rendering | Celadon and Goldenrod labels cover adjacent roofs with buildings enabled | Reserve visible footprints during world and regional label placement |
| P1 | Interaction | Turn off buildings and choose a town exterior in the index. Camera moves to empty land | Enable the layer at index entry and check the control and roofs |
| P2 | Rendering | Hide every category and local streets persist | Skip empty exterior groups, retaining regional routes |
| P2 | Rendering | With buildings off, facility markers remain on grass at street ends in Goldenrod and Ecruteak | Keep place navigation. Draw ten approach pads within registered footprints when buildings are hidden and walking routes are enabled |

## Illustration release

Three original transparent sheets generated for this project with OpenAI image generation were separated by connected silhouette into 27 WebP files in `data/buildings/`. These are artistic interpretations. See the inventory for geographic evidence. Project-owned contributions follow the repository license. Third-party rights remain with their owners. Gyms share artwork by building type and retain individual IDs and categories.

The build copies them to the versioned `buildings/` directory. Close views decode on demand, preserve aspect ratio and align the lower center with the entrance. Custom tints, missing designs and unavailable offline images use the vector fallback. Check dark and light backgrounds, eaves, door alignment and alpha edges before running `node scripts/check-atlas-view-coverage.ts` for image responses and layer restoration.

## Hoenn · Emerald

The v17 atlas registers 81 exteriors across 16 settlements plus nine independent sites. All eight Gyms have separate IDs. The 25 original transparent WebP illustrations under `data/buildings/emerald/` were generated with OpenAI image generation and reviewed against dark and light backgrounds. Common services and selected Gyms reuse the shared palette. Project licensing and third-party rights follow the illustration policy above.

Use [the building inventory](../data/world/town-buildings.json) for the three-language labels and sources, [the surface layout](../data/world/regional-layouts/emerald.json) for fixed anchors and [the Hoenn plan](hoenn-surface-plan.md) for geographic calibration. Street offsets, individual house counts, landing steps and silhouettes are schematic. Facilities follow Emerald, including [three Battle Tents](https://bulbapedia.bulbagarden.net/wiki/Battle_Tent), the Lilycove Contest Hall and [version-specific shop positions](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9_Marts).

- [Fortree](https://bulbapedia.bulbagarden.net/wiki/Fortree_City) connects the northern tree houses with suspended bridges. [Lavaridge](https://bulbapedia.bulbagarden.net/wiki/Lavaridge_Town) links the hot spring to the rear of the Center.
- [Pacifidlog](https://bulbapedia.bulbagarden.net/wiki/Pacifidlog_Town) permits floating decks in a bounded offshore envelope with a central Surf lane. [Sootopolis](https://bulbapedia.bulbagarden.net/wiki/Sootopolis_City) uses the crater rim and a Gym islet. Landing steps are visual details. The dive anchor stays in the lagoon.
- Independent review found P1 approach crossings in Dewford, Mossdeep and Rustboro, duplicate lanes, and decks covering sails. The revised layout shares access lanes, ends at doors and sizes decks from effective footprints. Build validation rejects Emerald streets and walking routes crossing roof interiors. P2 corrections cover keyboard filtering, tower and department store categories, cable car scenery and specialized shops.

Run the staged terrain bake for Emerald after geometry edits. Verify the new package with the three-width view audit, API checks, terrain seams and the Route 126 round trip.

### Town focus and overlays

On explicit focus, the camera first tries a small translation at the original scale. It tests both upper corners (caption and minimap), the scale strip, zoom controls and viewport edges against every building footprint. It can back off in 2.5% steps, keeping roofs visible. If no solution fits, lower controls take priority. The mobile caption in its own row and a bare SDK canvas reserve no overlay space. The four browser audit sizes are 1366×900, 1080×710, 360×800 and 320×800.

### Sinnoh and Unova local survey (#210, #211)

The staged inventory compares all 17 Platinum and 13 mapped Black/White settlement groups with their linked city records. Changes below encode relative positions. Grid distances, exact turns and doorway cells are schematic. These masks require new base tiles and matching Platinum close-ups before deployment.

- [Sandgem](https://bulbapedia.bulbagarden.net/wiki/Sandgem_Town) puts the Mart northeast, the Center beside the lab and the assistant south. [Hearthome](https://bulbapedia.bulbagarden.net/wiki/Hearthome_City) places Bebe beside the Center. [Solaceon](https://bulbapedia.bulbagarden.net/wiki/Solaceon_Town) places the seal house at the east end.
- [Nimbasa](https://bulbapedia.bulbagarden.net/wiki/Nimbasa_City), [Icirrus](https://bulbapedia.bulbagarden.net/wiki/Icirrus_City) and [Opelucid](https://bulbapedia.bulbagarden.net/wiki/Opelucid_City) gain their missing Centers. Drayden lives northwest of the last one. [Mistralton](https://bulbapedia.bulbagarden.net/wiki/Mistralton_City) separates the northern hangar Gym from the Move Family east of the Center. These four additions bring the local Black/White inventory to 39. No separate Mart or sequel-only facility is implied.

The [Solaceon Seal Case house](https://bulbapedia.bulbagarden.net/wiki/Walkthrough%3APok%C3%A9mon_Platinum/Part_7) uses a residential facade. [Mistralton Gym](https://bulbapedia.bulbagarden.net/wiki/Mistralton_Gym) has a barrel-roof hangar. The mountain toes retreat north of Mistralton and Opelucid without moving doors or streets. The builder rejects BW footprints and street approaches on mountains, cliffs and volcanic terrain. Before hit testing, compare deployed IDs, positions, dimensions and paths with the source inventory so an omitted building fails the audit.

Run `node scripts/check-town-approaches.ts` after the staged build, or pass the public Demo URL after publishing. The 13-town audit covers Platinum, X/Y and both Black and White, including daylight, night, hidden roofs and restored roofs. It checks the same projected centers after each toggle. Labels stay hidden and the last two passes hide routes to prevent a shared landmark from being mistaken for a roof. The test runs at 1366, 360 and 320 CSS pixels.

The local candidate covers 416 buildings at 109 sites, including 89 in Sinnoh, 39 in Unova and 54 in Kalos. The [Sinnoh survey](sinnoh-survey.md) records the three additional houses. Check the live manifest for published coverage.
