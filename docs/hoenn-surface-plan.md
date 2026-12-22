# Hoenn surface atlas and regional expansion

English | [中文](../zh_CN/docs/hoenn-surface-plan.md) · [Atlas expansion](atlas-expansion-plan.md) · [Tracking issue #28](https://github.com/GarfieldZHU/Pokeco/issues/28)

The world map previously exposed three Hoenn markers. The Emerald inventory already covered 16 settlements and Routes 101–134. The first surface sheet makes that inventory browsable while keeping the world map legible. It uses original north-up schematic terrain on an 896 × 576 cell grid. Coastline detail, water depth boundaries, distances, and road mileage are cartographic approximations.

| Stage | Deliverable | Acceptance | Tracking |
| --- | --- | --- | --- |
| 1. Emerald surface | Add the regional sheet, its place search, distinct travel modes, and surface water classes. | Show 16 of 16 settlements and 34 of 34 numbered routes. Verify the two levels at Route 110, Mt. Chimney's directional paths, and the five sea-route Dive anchors. Verify labels and navigation at regional zoom and terrain at tile zoom. | [#28](https://github.com/GarfieldZHU/Pokeco/issues/28) |
| 2. Hoenn detail | Author the five reviewed sea-route seabeds, Sootopolis approach, Abandoned Ship, Seafloor Cavern, Sealed Chamber, and researched secondary surface features. | Validate explicit descent and return links and separate interior coordinates. Audit the Bike gates, bridge junctions, optional route branches, tides, currents, and prerequisites before marking their geometry reviewed. | [#7](https://github.com/GarfieldZHU/Pokeco/issues/7) · [#15](https://github.com/GarfieldZHU/Pokeco/issues/15) |
| 3. Other core editions | Apply the same settlement and route audits to the remaining core regions. Revisit Johto–Kanto's route branches and local entrances under the existing pilot. | Record complete, mapped, and unresolved counts for each edition and feature class. Add one edition per delivery and verify terrain, route continuity, and desktop and mobile navigation. | [#15](https://github.com/GarfieldZHU/Pokeco/issues/15) · [#5](https://github.com/GarfieldZHU/Pokeco/issues/5) |

## Terrain and traversal in stage 1

| Feature | Data and representation | Evidence |
| --- | --- | --- |
| Route 110 | The walk route branches toward Route 103. The elevated Seaside Cycling Road runs between its own gates and requires a bicycle. Only the gate access links join the walking graph. | [Route 110](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_110) · [Emerald walkthrough](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Emerald/Part_4#Route_110) |
| Mt. Chimney and Route 112 | The cable car connects the south station and summit. Jagged Pass is a downhill trail with a separate Acro Bike ascent. The northern arm of Route 112 joins Route 111 near Route 113. | [Mt. Chimney](https://bulbapedia.bulbagarden.net/wiki/Mt._Chimney) · [Route 112](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_112) · [Emerald walkthrough](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Emerald/Part_12#Jagged_Pass) |
| Shallows and Dive water | Offshore shallows are authored separately from open ocean. Dark patches in the regional sheet surround the reviewed Dive anchors on Routes 124, 126, 127, 128, and 134. Surface markers survive compilation while the cross-layer links stay in the edition graph. | [Underwater edition locations](https://bulbapedia.bulbagarden.net/wiki/Underwater#Locations) · [Route 134](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_134) |
| Inland and enclosed water | River and channel cells support surface crossings. Route 120's lake has a Surf approach to Scorched Slab. Sootopolis has a separate crater-basin class for sea water accessed underwater. Johto's Lake of Rage uses the inland lake class. | [Scorched Slab](https://bulbapedia.bulbagarden.net/wiki/Scorched_Slab) · [Sootopolis geography](https://bulbapedia.bulbagarden.net/wiki/Sootopolis_City#Geography) |
| Engineering reference | alohayo-world separates bathymetry from waterbody connectivity and traversal. Pokéco starts with ordered, edition-specific polygons and separate topology. Continuous depth measurements and procedural basin classification can be evaluated when another edition needs them. | [alohayo-world GIS foundations](https://github.com/GarfieldZHU/alohayo-world/blob/bd1c8e1bcffdc98984e72db0e908a81dea2da44e/docs/GIS_FOUNDATIONS.md#bathymetry-and-waterbodies) |

The [edition inventory](../data/world/editions/emerald.json) stores names, source links, conditions, and graph edges. The [surface layout](../data/world/regional-layouts/emerald.json) stores only surface node coordinates, ordered terrain patches, and reviewed geometry overrides. Rust emits the surface sheet and 126 terrain chunks. The browser uses the same palette for the vector preview and the decoded tiles. Only surface-to-surface segments are drawn. Water depth colors describe terrain and the graph gives the actual permitted transitions.

Review by opening Hoenn from the world map or using Enter on its index row. Search for `110`, `凹凸山道`, and `126号道路潜水入口` and check that each result focuses its position. Inspect the Route 110 gate layout and the Route 126 basin before and after the terrain chunks load. Return to the world map and open the Johto–Kanto sheet to check that the prior edition remains available. Review the same flow in a narrow viewport before calling the public Demo accepted. Record release and any remaining issues in #28 and #15.

## ORAS geography calibration · #138

[Issue #138](https://github.com/GarfieldZHU/Pokeco/issues/138) adopts Omega Ruby / Alpha Sapphire as the geographic reference for the shared Hoenn surface. The coordinates remain original atlas-scale approximations. The registered sheet ID `emerald`, its historical version inventory and existing scene transfers retain their original meaning.

| Geography | Calibrated placement and traversal | Reference |
| --- | --- | --- |
| Mt. Pyre | Island inside the Route 122 channel between Routes 121 and 123. Surf around the west side to the southern landing before taking the switchback trail to the summit. The south water junction also continues to Route 123. | [ORAS walkthrough](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pokémon_Omega_Ruby_and_Alpha_Sapphire/Part_12) |
| Weather Institute | West bank of Route 119 at [431, 157]. Route 119 crosses two bridges, including the northern bridge beside the institute toward Fortree. | [Route 119](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_119) |
| Desert Ruins and New Mauville | Wider sand field south of Route 113, with a southern ruins anchor [394, 175]. New Mauville has a small entrance island east of the cycling road, reached via Surf. | [Route 111](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_111) · [New Mauville](https://bulbapedia.bulbagarden.net/wiki/New_Mauville) |
| Pacifidlog | Submerged coral shoals around the raft town. The building layer can later place the rafts and houses above the water. | [Pacifidlog Town](https://bulbapedia.bulbagarden.net/wiki/Pacifidlog_Town) |
| Sootopolis and Route 126 | Compact impact-crater relief for the ORAS reference. The descent marker [638, 361] and registered seabed entry are southwest of the lagoon, and Surf goes around the rim. | [Route 126](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_126) |
| Ever Grande | North–south flower terraces with the southern waterfall. The upper approach requires Waterfall and leads through Victory Road to the northern league anchor. | [ORAS walkthrough](https://bulbapedia.bulbagarden.net/wiki/Appendix:Omega_Ruby_and_Alpha_Sapphire_walkthrough/Section_21) |
| Southern Island | Schematic island south of the mainland, with an Emerald Eon Ticket ferry. ORAS story travel and Eon Ticket boarding from Slateport require their own edition graph. | [Southern Island](https://bulbapedia.bulbagarden.net/wiki/Southern_Island) |

Version counterparts for the existing surface and future ORAS edition.

| Emerald | ORAS | Shared surface anchor |
| --- | --- | --- |
| Abandoned Ship | [Sea Mauville](https://bulbapedia.bulbagarden.net/wiki/Sea_Mauville) | [292, 447], north of Route 108 |
| Battle Frontier | [Battle Resort](https://bulbapedia.bulbagarden.net/wiki/Battle_Resort) | [819, 478], offshore south of Hoenn |

The location aliases describe the geographic counterparts. ORAS-specific interiors, encounter placements, events and routing remain tracked separately. The terrain updates are included in [terrain-assets-v16](https://github.com/GarfieldZHU/Pokeco/releases/tag/terrain-assets-v16); the matching runtime and manifest require Pages deployment.

### ORAS coastal route refinement (v16)

- Mt. Pyre now fills nearly the whole island. Its southern shore, western Surf approach, east-side reef closure, ascending exterior trail and compact summit stone terrace with two decorative orb settings follow the geographic relations in [Route 122](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_122) and [Mt. Pyre](https://bulbapedia.bulbagarden.net/wiki/Mt._Pyre). The south channel splits through-travel and the island landing. The orb art does not represent story state.
- Around Routes [105](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_105)–[109](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_109), author the west-side six-islet group and Island Cave access across the wooded sandbar, plus optional boarding from the Route 108 through-channel. Move shore anchors to the dry edge and retain the existing scene transfers.
- Routes [124](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_124)–[128](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_128) add the northeast island pair, separated shoals and island channels surrounding the mapped Dive patches. Route 124 connects east–west directly with a separate Route 126 branch. The route to Shoal Cave approaches from Mossdeep's north shore.
- Routes [129](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_129)–[134](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_134) use intermittent sandbars and small reef clusters beside the sea routes. The branch to Sky Pillar follows a winding channel. Preserve the westbound currents on Routes 132–134 and the registered Dive anchors.

Reef guides are original atlas coordinates with local placement tolerance, stored in [hoenn-terrain.ts](../scripts/hoenn-terrain.ts). The bake checks the complete footprint in actual shallow water and both authored and rounded route clearances. The v16 package also contains the Meteor Falls, Route 114, 119, 104 and 122 waterways and southern Ever Grande waterfall from #141 and #142. Verify the actual Pages build before closing the linked issues.
