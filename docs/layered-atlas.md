# Atlas layers and entrances

English | [中文](../zh_CN/docs/layered-atlas.md) · [Coverage matrix](region-coverage.md) · [Atlas API](api.md)

The nine core regions have representative extra maps. Each is an original schematic of documented entrances and travel relationships. Coverage is tracked by game edition, floor and story segment.

- Linked water, caves and crater depths use world coordinates. A scene's footprint is placed with its edition sheet's surface projection. A matched entrance stays at the same world position when layers switch. At overview scale the camera zooms in enough to show the footprint. At sufficient zoom the current camera stays in place when its center lies inside the scene.
- An otherworld uses an independent inset and its own camera. The Platinum postgame Distortion World is reached through Turnback Cave. The Sun and Moon story passages lead from their respective altars to Ultra Space.
- Open a layer from the world directory, a region's index, or an entrance marker. Markers support double-click, double-tap and Enter. A named exit returns to its own entrance. **Back to previous view** or Escape restores the preceding map and camera. The scene legend identifies the coordinates. Aligned views retain a darkened surface outside the scene footprint.

[Scene geometry](../data/world/scenes.json) · [Layer links](../data/world/layer-transfers.json) · [Emerald Dive graph links](../data/world/view-transfers.json)

## Continuous surface detail

The world camera reveals all 16 published surface details at closer zoom. A detail button in the region index fits the corresponding footprint while the world view stays active. Panning across a footprint keeps the adjacent regional terrain and main route network visible. The same camera can move from a close-up back to the overview.

| World placement | Surface details |
| --- | --- |
| HeartGold / SoulSilver | Johto–Kanto border, Route 29 towns, Cycling Road, Cinnabar–Seafoam crossing, Safari coast |
| Platinum, Black / White, X / Y | Lake Verity and Route 201, Pinwheel–Skyarrow, Coumarine–Azure Bay |
| Sun / Moon, Sword / Shield, Scarlet / Violet | Hauʻoli–Iki, South Wild Area, Poco Path–Mesagoza |
| Independent insets | Orre, Terarium, Hisui, Kitakami and Legends: Z-A Lumiose |

`data/world/surface-details.json` assigns each regional patch to the corresponding edition sheet and lists the town, route or landmark guides used on each axis. The renderer aligns those guides and feathers the patch into the surrounding map. The five independent maps occupy explicitly labelled inset slots and preserve their own geography. Underwater, underground, crater and otherworld scenes remain selectable from their own entrances and legends.

## Regional audit

| Region and edition | Navigable extra maps | Further coverage |
| --- | --- | --- |
| Kanto · HeartGold / SoulSilver | Cerulean Cave 1F, the northwest 2F passage and B1F, registered to the mouth near Route 24. | Remaining chambers, optional ladders and ledges. [Cerulean Cave](https://bulbapedia.bulbagarden.net/wiki/Cerulean_Cave) |
| Johto · HeartGold / SoulSilver | Slowpoke Well B1F and B2F, aligned to the well east of Azalea Town. The descent from B1F records Surf and Strength. | Other caves and floor links. [Slowpoke Well](https://bulbapedia.bulbagarden.net/wiki/Slowpoke_Well) |
| Hoenn · Emerald | Routes 124, 126–Sootopolis, 127, 128 and 134 have registered seabeds. Route 108 connects the Abandoned Ship's B1F, flooded passage and hidden cabins. Route 128 extends through the current chamber to the depths, and Route 134 reaches both rooms of the Sealed Chamber. Emerald's Wailord-first and Relicanth-last inscription is recorded. | Individual dive patches, full Shoal Cave room detail, the full layout of every ship cabin, and puzzle-by-puzzle coverage of Seafloor Cavern. [Underwater](https://bulbapedia.bulbagarden.net/wiki/Underwater#Locations) · [Abandoned Ship](https://bulbapedia.bulbagarden.net/wiki/Abandoned_Ship) · [Seafloor Cavern](https://bulbapedia.bulbagarden.net/wiki/Seafloor_Cavern) · [Emerald Sealed Chamber](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Emerald/Part_17) |
| Sinnoh · Platinum | Six independent Explorer Kit entry sectors. Spear Pillar leads to the story Distortion World. Turnback Cave leads to the separate postgame inset. | Full routes in the six Underground sectors, randomized cave rooms and the BDSP Grand Underground. [Explorer Kit](https://bulbapedia.bulbagarden.net/wiki/Explorer_Kit) · [Underground](https://bulbapedia.bulbagarden.net/wiki/Underground) · [Turnback Cave](https://bulbapedia.bulbagarden.net/wiki/Turnback_Cave) |
| Unova · Black / White | A representative Undella Bay descent to the first floor of the Abyssal Ruins. | Other Dive entrances, upper floors, step limits and ejection rules. [Abyssal Ruins](https://bulbapedia.bulbagarden.net/wiki/Abyssal_Ruins) |
| Kalos · X / Y | Terminus Cave B1F, B2F and Zygarde’s chamber from Route 18. | Detached small chambers, additional entrances and the Legends: Z-A hyperspace. [Terminus Cave](https://bulbapedia.bulbagarden.net/wiki/Terminus_Cave) |
| Alola · Sun / Moon | The Ultra Space story and two version-specific Reverse Alola insets. | Ultra edition warp destinations and event variants. [Ultra Space](https://bulbapedia.bulbagarden.net/wiki/Ultra_Space) |
| Galar · Sword / Shield | Galar Mine joins Routes 3 and 4. Galar Mine No. 2 joins Hulbury and Motostoke Outskirts. | Minor branches and building interiors. [Galar Mine](https://bulbapedia.bulbagarden.net/wiki/Galar_Mine) |
| Paldea · Scarlet / Violet | The open crater and lower cavern join at Research Station No. 3. Registered paths reach Zero Lab and the Indigo Disk elevator to the Underdepths. Station warp examples require a previously visited destination, and Station No. 1 retains the return to Zero Gate. | The exact laboratory room layout, remaining in-view warp combinations and the Underdepths side branches and crystal puzzles. [Area Zero](https://bulbapedia.bulbagarden.net/wiki/Area_Zero) · [Zero Lab](https://bulbapedia.bulbagarden.net/wiki/Zero_Lab) · [Underdepths](https://bulbapedia.bulbagarden.net/wiki/Area_Zero_Underdepths) |

The rest of the atlas includes seven insets, one era, two portal entries, sixteen standalone settings and one announced setting. The Ultra Space directory entry now links to the new scene. Other entries continue to follow the title-specific [coverage matrix](region-coverage.md). They use independent coordinates wherever the source supplies no shared geography.

Mega Dimension missions 01, 03, 06, 08 and 09 use surveyed approaches at Rouge 1, the Bleu 6 rooftop, Rouge 6, Hotel Richissime and Wild Zone 9. Missions 13 and 14 use Jaune 11 and Wild Zone 5. Each opens a separate schematic arena and returns to the named approach. Roof heights and exact post-battle spawn cells are unknown. See the [survey sequence](https://www.dexerto.com/wikis/pokemon-legends-z-a/hyperspace-lumiose-survey-no-2-mega-dimension-dlc/) and [legendary encounters](https://www.serebii.net/legendsz-a/legendary.shtml). The versioned evidence table links each mission to its own source.

## Edition-specific additions

| Edition | New coverage | Remaining detail |
| --- | --- | --- |
| HeartGold / SoulSilver | Cerulean Cave 2F northwest passage and B1F. Shared ladder anchors represent the route through 2F and back to northwest 1F before descending. | Other 2F branches and drop ledges. [Edition walkthrough](https://bulbapedia.bulbagarden.net/wiki/Appendix:HeartGold_and_SoulSilver_walkthrough/Section_30) |
| Emerald | Shoal Cave high tide, low tide and Ice Room. The high-tide channel uses Surf. Ice Room records low tide and Strength. | Individual Dive patches and room-by-room detail. [Shoal Cave](https://bulbapedia.bulbagarden.net/wiki/Shoal_Cave) |
| Platinum | Spear Pillar story entry, independent Distortion World inset and story exit at Sendoff Spring. The postgame Turnback route remains available on its own branch. | Detailed floating platforms and story puzzles. [Distortion World](https://bulbapedia.bulbagarden.net/wiki/Distortion_World) · [Spring Path](https://bulbapedia.bulbagarden.net/wiki/Spring_Path) |
| Platinum Underground | Eterna reaches the large central sector. Snowpoint, the Fight Area, Twinleaf, southern Sunyshore and Celestic reach the other five with the Explorer Kit. Each returns to its own surface entry. | Full corridors and variable secret-base and multiplayer spaces. [Underground](https://bulbapedia.bulbagarden.net/wiki/Underground) |
| Sun / Moon | Separate Reverse Alola maps show the counterpart altar and lake. Entry records the required champion status, party legendary and time of day by version. The return portal stays available. | The Ultra editions have their own entrance requirements below. [Reverse world](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Sun_and_Moon/Part_31) |
| X / Y | Terminus Cave B2F and the Hall of Fame-gated Zygarde chamber. | Detached Route 18 chambers. [Terminus Cave](https://bulbapedia.bulbagarden.net/wiki/Terminus_Cave) |
| Sword / Shield | Galar Mine No. 2 joins the two registered entrances at Hulbury and Motostoke Outskirts. | Minor branches and item locations. [Galar Mine No. 2](https://bulbapedia.bulbagarden.net/wiki/Galar_Mine_2) |
| Scarlet / Violet: The Indigo Disk | The academy entrance and the Terarium are separate insets linked by the academy elevator. | Academy rooms, individual trails and encounter data. [Official DLC release](https://press.pokemon.com/en/The-Hidden-Treasure-of-Area-Zero-Part-2-The-Indigo-Disk-DLC-for-Pokemo) |
| Pokémon Colosseum | Detached Orre opening map with Outskirt Stand, Phenac City and Pyrite Town. | Other locations and edition-specific differences in Pokémon XD. [Orre geography](https://bulbapedia.bulbagarden.net/wiki/Orre) |

The Prism Tower distortion opens Newmoon Nightmare during Hyperspace Mission 11. The Station Front distortion opens the Raging Lightning arena during EX3, after the required missions and donut. Each scene returns to its named exterior and has an independent schematic plane. Special scans and the four coloured Ultra Space Wilds groups are catalogued as dynamic. The encounter guidance distinguishes Ultra Sun and Ultra Moon, distance and ring effects, previous captures, and party conditions. [Hyperspace Lumiose](https://bulbapedia.bulbagarden.net/wiki/Hyperspace_Lumiose) · [Raging Lightning](https://www.serebii.net/legendsz-a/sidemissions/raginglightning.shtml) · [Ultra Warp Ride](https://www.serebii.net/ultrasunultramoon/ultrawormholes.shtml)

## Coverage audit

- In Emerald, the five ordinary Dive routes are 124, 126, 127, 128 and 134. Marine Cave can instead appear after the Hall of Fame at Routes 105, 125, 127 and 129. Its active entrance depends on the Weather Institute report. The last four routes are audited as candidates with no permanent markers. Route 107, Route 130 and Sea Mauville belong to remake coverage. [Underwater editions](https://bulbapedia.bulbagarden.net/wiki/Underwater) · [Marine Cave](https://bulbapedia.bulbagarden.net/wiki/Marine_Cave)
- Zero Lab now includes the base-game Time Machine Room. The Indigo Disk redirects the elevator to the Underdepths where the optional Stellar Garchomp barrier opens the Secret Cavern. Both new scenes align to the existing world grid, with the exit independently defined. [Zero Lab](https://bulbapedia.bulbagarden.net/wiki/Zero_Lab) · [Area Zero Underdepths](https://bulbapedia.bulbagarden.net/wiki/Area_Zero_Underdepths)
- Ultra Sun and Ultra Moon each have their own Megalopolis story entrance and versioned returns. Jungle and Forest are exclusive to Ultra Sun, Desert and Crater to Ultra Moon. Deep Sea, Plant and Ruin are shared with a return to the version’s Poni altar. The map draws original independent schematics and uses the existing Alola sheet solely as the Poni altar reference. [Ultra Warp Ride](https://bulbapedia.bulbagarden.net/wiki/Ultra_Warp_Ride)
- In Mega Dimension, Hoopa opens the first distortion at Coulant Waterway. The DLC view and named return link to the Legends: Z-A city inset. Later rotating distortions still need separate evidence for each fixed quest location. [Official DLC introduction](https://legends.pokemon.com/en-us/news/december-09-mega-dimension-trailer) · [First mission account](https://bulbapedia.bulbagarden.net/wiki/Mega_Dimension)

The [Underdepths](https://www.serebii.net/scarletviolet/areazerounderdepths.shtml) include Glimmora, Noivern and the version-specific Paradox branch. Ride across the water to the crystal tree. Garganacl gates descent and Garchomp gates the optional cavern. [Zero Lab](https://bulbapedia.bulbagarden.net/wiki/Zero_Lab) separates living and research rooms from the two elevator states. In [Emerald](https://bulbapedia.bulbagarden.net/wiki/Walkthrough%3APok%C3%A9mon_Emerald/Part_15), search cabins 3 → 1 → 4 → 6 → 5 → 2. At Seafloor Cavern, choose the direct or 2–3 route to room 4, then either current channel to 7 and the Strength puzzle. Eight Marine Cave candidates remain temporary. The eight remake Dive routes and Sea Mauville stay indexed on their own edition.

## Integration

With the `registered-layers.v1` capability, read `client.getView({ kind: 'world' }).transfers` and call `map.followTransfer(id)`. A registered scene has `coordinates.kind === 'world'`. Its camera, placements, bounds, spatial queries and overlays use atlas world coordinates. The existing `hoenn-route-126-seabed` local view and transfer IDs retain their cell coordinates.
