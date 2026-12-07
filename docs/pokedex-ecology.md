# Pokédex and encounter atlas

English | [中文](../zh_CN/docs/pokedex-ecology.md) · [Roadmap](issue-roadmap.md) · [Encounter issue #6](https://github.com/GarfieldZHU/Pokeco/issues/6)

The public release includes the distribution focus update and the map's Simplified Chinese, English and Japanese selector. The Pokédex profile and moves stay in Chinese. Some encounter method, condition and area names fall back to English. [Published coverage](https://github.com/GarfieldZHU/Pokeco/wiki/Atlas-Coverage) · [Translation follow-up #50](https://github.com/GarfieldZHU/Pokeco/issues/50)

The [field Pokédex experience design](atlas-dex-experience.md#pokédex-direction) explains the device view, mobile reading order and edition-aware improvements.

## Rollout plan

Dates are development checkpoints. Publication depends on reviewed data, passing CI, and the default-branch deployment.

| Target | Deliverable | Acceptance |
| --- | --- | --- |
| Dec 5–7, 2026 | Refresh the Pokédex, deliver the shared encounter explorer and expose the headless route planner. | Profile, distribution and moves tabs. Reach a location from a species and return to that species from its map records. Match all snapshot encounter rows to both indices. Verify desktop, 360 px, keyboard and touch. Check verified routes, unmet conditions and coverage gaps. [#6](https://github.com/GarfieldZHU/Pokeco/issues/6) · [#35](https://github.com/GarfieldZHU/Pokeco/issues/35) |
| Dec 8–11 | Investigate source coverage, map unplaced encounter locations and extend routing coverage where edition evidence supports it. | Report version and region gaps with sources. Validate each new map anchor and route segment. [#46](https://github.com/GarfieldZHU/Pokeco/issues/46) |
| Dec 12–18 | Finish the next underground, underwater and otherworld maps. | Verify each floor, entry, return and edition against sources. Check surface alignment and portal transitions. [#7](https://github.com/GarfieldZHU/Pokeco/issues/7) · [#39](https://github.com/GarfieldZHU/Pokeco/issues/39) · [#43](https://github.com/GarfieldZHU/Pokeco/issues/43) · [#44](https://github.com/GarfieldZHU/Pokeco/issues/44) |
| From Dec 19 | Extend DLC, historical and standalone work coverage, then reconcile the regional roadmap. | Count published maps by edition, verify discoverable transitions, and close each issue after its release and acceptance checks. [#4](https://github.com/GarfieldZHU/Pokeco/issues/4) · [#5](https://github.com/GarfieldZHU/Pokeco/issues/5) · [#15](https://github.com/GarfieldZHU/Pokeco/issues/15) |

## Data and navigation

The pinned PokéAPI snapshot has **117,585 encounter rows, 847 species and 627 recorded locations**. Of those locations, 439 have authored atlas placements. Every row retains its game version, Pokémon variety, method, levels, area and condition IDs. The two indices share stable location and species identities. Map pins use existing reviewed IDs or exact same-region identifiers. See the [pinned source and license](../data/pokeapi/manifest.json).

A location without a registered atlas anchor appears in the list with a coordinate gap. A species, version or region with no snapshot records is shown as uncovered. For example, the snapshot has no Scarlet / Violet encounters for Paldea. The atlas reports observed encounter records and counts, including method and conditions where sourced.

Condition labels reuse item names from the pinned PokéAPI item tables. Reviewed labels cover weekdays and berry-tree and shaking-bin interactions. Switch languages to see these labels in Chinese, English and Japanese. The locale-coverage report records the remaining fallbacks.

The world map's **生态分布** toggle loads the encounter index. Dense results are grouped by region at world scale. Choose a numbered cluster to zoom in, or choose a pin or a list entry to frame a location. The Pokédex's **分布** tab uses the same pins and camera behavior for the selected species. Pins stay visible at rest, with a short staggered ripple on visible results and a static view when reduced motion is enabled. Links carry the location, mapped subarea, species, version, method and condition between views. The map and all data stay on the same release under a subpath.

The guide distinguishes location pins, mapped subareas and highlighted atlas routes. Route selection frames the authored line and its surroundings. Encounter records identify the game version and named area, and only registered subareas receive their own map coordinates. The two published subarea pins for Hoenn Routes 124 and 126 open the registered seabed scenes. This follows the separation of encounter tables by [surface and underwater area](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_124) and by [named habitat area and version](https://bulbapedia.bulbagarden.net/wiki/Safari_Zone_(Johto)).

The asset build also emits `encounters/coverage.json`. It counts rows, species, locations, mapped locations and method rows per version, and lists the 178 species without snapshot records. Of the 53 version IDs, 41 have records and 12 use `no_source_data`, including Scarlet, Violet and both editions of both expansions. Of the 627 recorded locations, 188 still need a map placement. The 16 new placements match published sea routes, mines, trial sites and the Colosseum opening locations.

Initial atlas and profile loads defer encounter and move data until their controls are used. A species or location reads one data shard. The browser shares recent shards and keeps the published placement coordinates in sync with the map controller.

In the local release build the gzip-compressed encounter index was 124.9 KiB and Pikachu's shard was 1.7 KiB. In Node.js 24, 1,000 in-memory queries per standard route fixture measured 0.03–0.07 ms at the 95th percentile, after warm-up and excluding fetch and JSON parsing. The planner ships as a lazy ES module. These figures cover the current regional graphs and leave batch Wasm for a later workload that needs it.
