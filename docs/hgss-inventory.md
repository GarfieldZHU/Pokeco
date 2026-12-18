# HeartGold / SoulSilver regional inventory

English | [中文](../zh_CN/docs/hgss-inventory.md) · [Expansion plan](atlas-expansion-plan.md) · [Map register](hgss-register.md) · [#39](https://github.com/GarfieldZHU/Pokeco/issues/39)

The first regional map covers the shared geography of HeartGold and SoulSilver, PokéAPI version group 10 and versions 15 and 16. The [edition inventory](../data/world/editions/hgss.json) records places, topological access, and sources. The [border scene](../data/world/scenes.json) already maps a subset on a separate 160 × 96 grid.

| Reviewed scope | Johto | Kanto |
| --- | --- | --- |
| Settlements | 10 of 10 indexed | 10 of 10 indexed |
| Numbered roads and water routes | 20 of 20 indexed, Routes 29–48 | 27 of 27 indexed, Routes 1–28 with 23 excluded |
| Other features | Selected landmarks, terrain passages, and transfer facilities | Selected landmarks, terrain passages, and transfer facilities |
| Terrain and fine access | Coastline, elevation, local streets, minor branches, and facility entrances await geometry and inventory review | Same scope as Johto |

The regional map has 161 named features, including all 20 settlements and 47 standalone numbered routes. Its 166 nodes and 183 segments form a connected graph when checked without direction and prerequisites. The [map register](hgss-register.md) lists the evidence, ways, and exclusions for every feature. Another 17 cave interiors, facility subdivisions, and event areas are indexed. Minor entrances, local streets, building interiors, and floor-by-floor ways still need review and drawing.

## Edition decisions

| Feature | Decision and evidence |
| --- | --- |
| Route 27 and Tohjo Falls | A Surf segment runs from New Bark Town to the west entrance. A cave crossing connects the two entrances and records Surf and Waterfall. Route 27 continues to Route 26 and the Pokémon League Reception Gate. The two existing overview markers resolve to one edition route. [Official Johto guide](https://www.pokemon.jp/special/moyadoga/guide/world2.html) · [Tohjo Falls](https://bulbapedia.bulbagarden.net/wiki/Tohjo_Falls) · [Route 27](https://www.serebii.net/pokearth/kanto/route27.shtml) |
| Route 23 and the Plateau | The remakes include the short approach in Indigo Plateau. The Reception Gate and Victory Road lead to Indigo Plateau, with a separate Route 28 edge toward Mt. Silver. [Route 23](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_23) · [Reception Gate](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9mon_League_Reception_Gate) |
| Kanto underground and sea | Routes 5 and 6 share an underground path. The Routes 7 and 8 path is closed. Seafoam Islands split the Route 20 water crossing, so each coast has its own entrance and a cave segment connects them. [Named route index](https://bulbapedia.bulbagarden.net/wiki/List_of_routes#Named_routes) · [Route 20, Generation IV](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_20#Generation_IV) |
| Route 47 and the Safari Zone | Cliff Cave joins the three levels of Route 47. Its upper approach continues to Route 48 and the Safari Zone Gate. The lower approach leads toward the Embedded Tower. [Route 47](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_47) · [Safari Zone Gate](https://bulbapedia.bulbagarden.net/wiki/Safari_Zone_Gate) |
| Rail and ferry | The Magnet Train connects the Goldenrod and Saffron stations after restoration of the Power Plant and acquisition of the Pass. S.S. Aqua connects Olivine and Vermilion ports after the Johto League and S.S. Ticket, with sailing schedules after the first crossing. The track passing above Route 32 has no road-to-rail junction. [Magnet Train](https://bulbapedia.bulbagarden.net/wiki/Magnet_Train) · [S.S. Aqua](https://bulbapedia.bulbagarden.net/wiki/S.S._Aqua) |

Gold, Silver, and Crystal share much of the layout and require their own review of the revised passages and facilities. The Generation I games, FireRed / LeafGreen, and Let's Go have different accessible versions of Kanto. Pokéwalker courses and event-only insets such as Sinjoh Ruins are tracked separately from the regional road sheet. [Remake differences](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9mon_HeartGold_and_SoulSilver_Versions) · [Edition and inset references](region-coverage.md)

The southern shore uses one edition grid. Route 21 runs from the Pallet Town shore south to Cinnabar. Route 20 uses the atlas-specific underground connection from Cinnabar’s crater to the southeast cave, the northwest exit and straight eastbound saddle path, and the eastern Surf segment. A two-way branch from the southeast mouth crosses to the forked islet and continues on foot. Route 19 reaches the coast south of Fuchsia. Walking approaches meet those water routes at authored shoreline cells. Cinnabar's volcanic ground, the coastal shelf and the S.S. Aqua's offshore bends are schematic. Its two port nodes and ticket requirement remain in the edition graph. [HGSS southern Kanto walkthrough](https://bulbapedia.bulbagarden.net/wiki/Appendix%3AHeartGold_and_SoulSilver_walkthrough/Section_27) · [S.S. Aqua](https://bulbapedia.bulbagarden.net/wiki/S.S._Aqua)

## Data contract

| Record | Fields and checks |
| --- | --- |
| Edition | Stable ID, participating regions, one upstream version group, and its individual release IDs. |
| Place | A stable `region/id`, English and Chinese names, feature kind, and a source key. Existing overview IDs link explicitly via `overview` and `overview_aliases`. |
| Graph node | A stable ID for an entry, station, port, or junction. Separate entrances can point to the same place. Shared node IDs define connections. |
| Way and path | A way belongs to a named route, connector, or transport. Each ordered path declares a mode, direction status, and any reviewed prerequisites. Adjacent nodes form a segment. `unreviewed` means direction remains to be checked. Geometry will assign cell positions to nodes and waypoints independently. |
| Exclusion | An edition-specific feature with a bilingual reason and evidence. Excluded IDs cannot also be in the inventory. |

Rust validates inventory identity, citations, segment endpoints, transfer modes, and existing overview references before the static build. Tests verify the HGSS settlement and route counts, the Tohjo crossing, and separation of the rail and road at an overpass.

## Regional and local maps

The 768 × 512 [regional layout](../data/world/regional-layouts/hgss.json) assigns original terrain contours, node positions, and segment overrides. The compiler joins the layout to the verified topology and emits `dist/regions/hgss.json`. Roads stay joined at shared nodes, and bends only control the drawing. The sheet shows the full numbered-route inventory and selected connectors. The coastline, relief, and road geometry are schematic.

Double-click Johto or Kanto on the world overview to open the regional sheet. The sidebar offers local search and sources. Double-click a feature in the border scene inventory such as Tohjo Falls to open its local grid. Zoom out past the minimum or press Escape to return to the world. The regional sheet loads on demand and uses a viewport-sized canvas.

## Additional edition checks

| Feature | Implementation and evidence |
| --- | --- |
| Violet City, Routes 31 and 32 | Route 31 approaches Violet from the east via the Dark Cave junction. Route 32 leaves to the south and branches west to the Ruins of Alph before the story gate. Continuing toward Union Cave requires the Zephyr Badge and the Egg. The close view uses the edition terrain and the existing northern tower and gym anchors, with original roof footprints for four documented buildings. [HGSS Part 3](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_3) · [Route 32 story gate](https://mobile.psypokes.com/hgss/walkthrough.php?part=1) |
| Azalea Town, Route 33 and Ilex Forest | Route 33 is verified between Union Cave and Azalea. The outbound forest crossing needs the Hive Badge and Cut after recovering the Farfetch’d. The close view adds original roofs at the existing anchors for Kurt’s house and Azalea Gym. It uses the existing town approaches, terrain boundaries and Slowpoke Well entrance. Street-level and building-interior coverage remains open. [HGSS Part 4](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_4) · [HGSS Part 5](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_5) |
| Routes 35–36, National Park, and the Pokéathlon Dome | The park and dome use the shared gate from Route 35. A separate Cut shortcut leads to Route 36. The Sudowoodo junction and ruins approach have distinct nodes. [Route 35](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_35) · [Walkthrough part 7](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_7) |
| Routes 45–46 | The main Route 45 descent goes south. Route 46 records the lower ledge direction and separate Dark Cave entry. [Route 45](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_45) · [Route 46](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_46) |
| Routes 16–18 | The bicycle gates separate the cycling section from the walkable approaches. Route 17 crosses the sea. [Walkthrough part 22](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_22) |
| Routes 41 and 47–48 | Four Whirl Islands approaches carry Surf and Whirlpool requirements. Route 47 plots the cliff approaches and the Surf and Rock Climb legs towards Embedded Tower. [Route 41](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_41) · [Walkthrough part 31](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_31) |
| Kanto facilities | Map the short Indigo Plateau foot approach, Pal Park in Fuchsia, and the active Cinnabar Gym on Seafoam Islands. [Route 23](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_23) · [Pal Park](https://bulbapedia.bulbagarden.net/wiki/Pal_Park) · [Walkthrough part 27](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_27) |

## Field-of-view scale

Local maps use 16 logical pixels per cell. The zoom limit frames approximately 16 × 12 cells, with extra cells visible on the longer axis when the canvas differs in aspect ratio. The atlas uses the Nintendo DS top screen as a sizing reference and draws the terrain in its own projection. [Nintendo DS hardware documentation](https://www.sec.gov/Archives/edgar/vprr/0404/04045161.pdf#page=3)

Double-click Route 29, Route 17, Seafoam Islands, or Route 47 from the regional sheet to see an original local grid. The existing border scene also opens at Tohjo Falls. The regional sheet shows an unfinished-detail message at close zoom. The world map shows the same message when an unsupported core region is selected and zoomed in.

The first local scenes cover New Bark to Cherrygrove, Cycling Road, the Cinnabar–Seafoam waterways, and the Cianwood–Safari coast, alongside the existing border scene. Complete town streets, building interiors, cave floors, waterfalls, and minor branches remain open under [#39](https://github.com/GarfieldZHU/Pokeco/issues/39). [#15](https://github.com/GarfieldZHU/Pokeco/issues/15) tracks expansion to later regions.

## Viewport terrain

The build paints the same ordered terrain polygons onto a global cell grid, then writes 96 chunks of 64 × 64 cells. Every chunk stores row-major runs of terrain values. At four CSS pixels per cell, the browser fetches visible chunks with at most four requests in flight and aborts pending chunks that leave the viewport. The cache keeps up to 36 small raster surfaces. Roads paint in one pass over the terrain, so their topology and ends remain visible while tiles load. The regional outline fills the view during a load or error.

The app, world map, and Wasm total about 37 KiB when compressed with gzip. The optional regional manifest is about 9.3 KiB and all 96 compressed terrain chunks total about 11.9 KiB. The decoded RGBA pixels of 36 cached 64 × 64 chunks total 576 KiB before browser-specific overhead. Coverage tests exercise tone continuity at tile boundaries and obsolete request cancellation. Frame timing on real desktop and phone hardware and detailed cartography review still need verification.
