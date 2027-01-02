# Pokédex and encounter atlas

English | [中文](../zh_CN/docs/pokedex-ecology.md) · [Roadmap](issue-roadmap.md) · [Encounter issue #6](https://github.com/GarfieldZHU/Pokeco/issues/6)

## Encounter terms and provenance

For the pinned snapshot, all 66 methods, 363 conditions and 53 versions have Chinese and Japanese labels. The build prefers each upstream language independently. Project translations in `data/world/encounter-terminology.json` use the condition identifier and the pinned English description. For the three bird captures without English text, the identifier supplies the meaning. Preserve alternatives, joint party requirements and event order.

Of 1,541 area records, 2 have upstream or mapped Chinese and Japanese names, 1,040 use reviewed rules, and 499 still fall back. A numbered Road label must match its parent Route number. Directional segments use same-region atlas names, while Friend Safari types use the pinned type table. Floors, tide stages and cave pillars retain distinct labels. Unknown areas keep their fallback. Den letters and floor numbers stay distinct. These are labels, not new placements. Inspect `encounters/locale-coverage.json` after building and run `node scripts/check-encounters.ts` for both indexes. [Remaining area work](https://github.com/GarfieldZHU/Pokeco/issues/50).

The [Great Crater of Paldea](https://bulbapedia.bulbagarden.net/wiki/Great_Crater_of_Paldea) records for Rayquaza use the existing surface landmark for both DLC editions. The marker denotes the named location. The exact cliff position is unknown in atlas coordinates. The separate Area Zero and Underdepths scenes retain their own entrances.

API 1.14 adds [time filtering](day-night-lighting.md). Map and distribution links share the period, visual switch and filter through `time`, `lighting` and `matchTime`.

The public release includes the distribution focus update and the map's Simplified Chinese, English and Japanese selector. The Pokédex profile and moves stay in Chinese. Untranslated area names may appear in English. [Published coverage](https://github.com/GarfieldZHU/Pokeco/wiki/Atlas-Coverage) · [Translation follow-up #50](https://github.com/GarfieldZHU/Pokeco/issues/50)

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

The pinned PokéAPI snapshot retains all **117,585 encounter rows, 847 species and 627 recorded locations**. An additional 11,393 source-derived records from the independently licensed [PKHeX 26.12.02 snapshot](../data/encounter-sources/pkhex-sv/README.md) and two [reviewed event-host records](../data/encounter-sources/reviewed-events/manifest.json) extend the combined index to **128,980 rows, 955 species and 693 recorded locations**. The original rows and IDs are unchanged. Each record retains its source, game or game-family scope, variety, level, method, area and conditions.

PKHeX's wild slots cover Paldea, Kitakami and the Terarium. The source uses a Scarlet/Violet game-family scope for wild legality, so the three supplemental options in the version selector explicitly identify this scope. Their IDs (`90001`, `90002`, `90003`) are atlas evidence options, separate from the PokéAPI game-version IDs. Wild records show the named met-location evidence, allowed time and weather masks, and form/gender restrictions where available. They do not establish exact spawn positions, probabilities, or individual version availability.

Reviewed static records identify exact editions where supported, including the initial partners, Koraidon/Miraidon, DLC story encounters, gift Eggs and the Snacksworth quest-dependent legendaries. The reviewed crosswalk maps only existing features. For example, Kitakami locations use their own atlas region, Terarium biomes use the continuous inset, and Terapagos opens the distinct Area Zero Underdepths scene. Kanto Victory Road generations I/III use the general world location, and the incorrectly regionalized Ultra Sun/Moon Trainers' School records resolve to Alola. Other locations remain visible in the list with a coordinate gap.

Condition labels reuse item names from the pinned PokéAPI item tables. Reviewed labels cover weekdays and berry-tree and shaking-bin interactions. Switch languages to see these labels in Chinese, English and Japanese. The locale-coverage report records the remaining fallbacks.

The world map's **生态分布** toggle loads the encounter index. Dense results are grouped by region at world scale. Choose a numbered cluster to zoom in, or choose a pin or a list entry to frame a location. The Pokédex's **分布** tab uses the same pins and camera behavior for the selected species. Pins stay visible at rest, with a short staggered ripple on visible results and a static view when reduced motion is enabled. Links carry the location, mapped subarea, species, version, method and condition between views. The map and all data stay on the same release under a subpath.

The guide distinguishes location pins, mapped subareas and highlighted atlas routes. Route selection frames the authored line and its surroundings. Encounter records identify the game version and named area, and only registered subareas receive their own map coordinates. The two published subarea pins for Hoenn Routes 124 and 126 open the registered seabed scenes. This follows the separation of encounter tables by [surface and underwater area](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_124) and by [named habitat area and version](https://bulbapedia.bulbagarden.net/wiki/Safari_Zone_(Johto)).

The build emits `encounters/coverage.json` with counts by source and edition. Of the 53 real version IDs, 47 now contain at least one source record, while six remain `no_source_data` (Brilliant Diamond, Shining Pearl, Legends: Arceus, Legends: Z-A, Mega Dimension and Champions). The three edition-family options have separate `scope` and `versionIds` fields. The report lists 70 species without indexed encounter rows, 60 with a documented evolution predecessor. Walking Wake and Iron Leaves have separate source-reviewed 5-star event-host records and no fixed map point. Evolution links and mythical/legendary flags describe source metadata, leaving availability unresolved until encounter evidence exists. The missing-placement inventory reports location and incompatible version IDs. The edition check also counts partially mapped locations where some versions lack a placement. Remaining source and map gaps are tracked in [#145](https://github.com/GarfieldZHU/Pokeco/issues/145) and [#146](https://github.com/GarfieldZHU/Pokeco/issues/146).

| Recorded locations | Mapped in at least one edition | Unmapped | Locations missing any edition | Missing location and edition pairs |
| --- | --- | --- | --- | --- |
| 693 | 510 | 183 | 184 | 391 |

[Kanto Victory Road](https://bulbapedia.bulbagarden.net/wiki/Victory_Road_(Kanto)) uses only the world anchor for Gold, Silver, Crystal and both Let’s Go editions. The HGSS sheet remains exclusive to its two editions. [Maniac Tunnel](https://bulbapedia.bulbagarden.net/wiki/Maniac_Tunnel) shares an entrance with the earlier cave. Diamond and Pearl use only the world entrance. Platinum also has a regional entrance. Areas 115–117 preserve the three Unown collection stages.

All 51 Unova locations with Black/White encounters have a map reference. [N’s Castle](https://bulbapedia.bulbagarden.net/wiki/N%27s_Castle), the [Trial Chamber](https://bulbapedia.bulbagarden.net/wiki/Trial_Chamber) and the [Guidance Chamber](https://bulbapedia.bulbagarden.net/wiki/Guidance_Chamber) use the League, Victory Road and Mistralton Cave as surface access points. Names and encounter records identify the interiors. A marker indicates access only, with no claim of encounters along the entire road. The sequels use world-only access points for the [Guidance Chamber](https://bulbapedia.bulbagarden.net/wiki/Mistralton_Cave) and [Castelia Sewers](https://bulbapedia.bulbagarden.net/wiki/Castelia_Sewers). In X/Y, [Team Flare Secret HQ](https://bulbapedia.bulbagarden.net/wiki/Team_Flare_Secret_HQ) and [Unknown Dungeon](https://bulbapedia.bulbagarden.net/wiki/Unknown_Dungeon_(Kalos)) use Geosenge Town and Pokémon Village. The two Unova roaming records under location 675 retain their versions and cannot borrow a Kalos marker in species searches.


For analysis, `encounters/index.json` advertises each supplemental source with its record ID range, revision, license and license/manifest relative paths. Original PokéAPI rows retain their BSD license. The supplemental PKHeX-derived rows retain GNU GPL v3. Source manifests, license copies, crosswalk and audit files are part of the versioned release. The original factual event annotations use MIT. The Pokédex and map show source-specific links alongside the records. The [source package](../data/encounter-sources/pkhex-sv/README.md) describes reproducible import, validation and remaining precision limits.

Initial atlas and profile loads defer encounter and move data until their controls are used. A species or location reads one data shard. The browser shares recent shards and keeps the published placement coordinates in sync with the map controller.

In the local release build the gzip-compressed encounter index was 139.9 KiB and Pikachu's shard was 2.1 KiB. In Node.js 24, 1,000 in-memory queries per standard route fixture measured 0.03–0.07 ms at the 95th percentile, after warm-up and excluding fetch and JSON parsing. The planner ships as a lazy ES module. These figures cover the current regional graphs and leave batch Wasm for a later workload that needs it.
