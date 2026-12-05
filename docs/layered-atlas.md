# Atlas layers and entrances

English | [中文](../zh_CN/docs/layered-atlas.md) · [Coverage matrix](region-coverage.md) · [Atlas API](api.md)

The nine core regions have representative extra maps. Each is an original schematic of documented entrances and travel relationships. Coverage is tracked by game edition, floor and story segment.

- Linked water, caves and crater depths use world coordinates. A scene's footprint is placed with its edition sheet's surface projection. A matched entrance stays at the same world position when layers switch. At overview scale the camera zooms in enough to show the footprint. At sufficient zoom the current camera stays in place when its center lies inside the scene.
- An otherworld uses an independent inset and its own camera. The Platinum postgame Distortion World is reached through Turnback Cave. The Sun and Moon story passages lead from their respective altars to Ultra Space.
- Open a layer from the world directory, a region's index, or an entrance marker. Markers support double-click, double-tap and Enter. A named exit returns to its own entrance. **Back to previous view** or Escape restores the preceding map and camera. The scene legend identifies the coordinates. Aligned views retain a darkened surface outside the scene footprint.

[Scene geometry](../data/world/scenes.json) · [Layer links](../data/world/layer-transfers.json) · [Emerald Dive graph links](../data/world/view-transfers.json)

## Regional audit

| Region and edition | Navigable extra maps | Further coverage |
| --- | --- | --- |
| Kanto · HeartGold / SoulSilver | Cerulean Cave 1F, registered to its mouth near Route 24. | Upper and basement floors, rooms and ladders. [Cerulean Cave](https://bulbapedia.bulbagarden.net/wiki/Cerulean_Cave) |
| Johto · HeartGold / SoulSilver | Slowpoke Well B1F and B2F, aligned to the well east of Azalea Town. The descent from B1F records Surf and Strength. | Other caves and floor links. [Slowpoke Well](https://bulbapedia.bulbagarden.net/wiki/Slowpoke_Well) |
| Hoenn · Emerald | Routes 124, 126–Sootopolis, 127, 128 and 134 have registered seabeds. Route 108 connects the Abandoned Ship's B1F, flooded passage and hidden cabins. Route 128 extends through the current chamber to the depths, and Route 134 reaches both rooms of the Sealed Chamber. Emerald's Wailord-first and Relicanth-last inscription is recorded. | Individual dive patches, Shoal Cave tide variants, the full layout of every ship cabin, and puzzle-by-puzzle coverage of Seafloor Cavern. [Underwater](https://bulbapedia.bulbagarden.net/wiki/Underwater#Locations) · [Abandoned Ship](https://bulbapedia.bulbagarden.net/wiki/Abandoned_Ship) · [Seafloor Cavern](https://bulbapedia.bulbagarden.net/wiki/Seafloor_Cavern) · [Emerald Sealed Chamber](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Emerald/Part_17) |
| Sinnoh · Platinum | Explorer Kit access beneath Eterna. Turnback Cave leads to the independent postgame Distortion World inset. | All six Underground sectors, randomized cave rooms, the first Spear Pillar story passage and the BDSP Grand Underground. [Explorer Kit](https://bulbapedia.bulbagarden.net/wiki/Explorer_Kit) · [Underground](https://bulbapedia.bulbagarden.net/wiki/Underground) · [Turnback Cave](https://bulbapedia.bulbagarden.net/wiki/Turnback_Cave) |
| Unova · Black / White | A representative Undella Bay descent to the first floor of the Abyssal Ruins. | Other Dive entrances, upper floors, step limits and ejection rules. [Abyssal Ruins](https://bulbapedia.bulbagarden.net/wiki/Abyssal_Ruins) |
| Kalos · X / Y | Terminus Cave B1F from Route 18. | Lower chambers, additional entrances and the Legends: Z-A hyperspace. [Terminus Cave](https://bulbapedia.bulbagarden.net/wiki/Terminus_Cave) |
| Alola · Sun / Moon | An independent Ultra Space story inset from the two editions' altars. | Reverse World, other Ultra edition warp destinations and event variants. [Ultra Space](https://bulbapedia.bulbagarden.net/wiki/Ultra_Space) |
| Galar · Sword / Shield | Galar Mine, with registered connections to Routes 3 and 4. | Galar Mine No. 2 and building interiors. [Galar Mine](https://bulbapedia.bulbagarden.net/wiki/Galar_Mine) |
| Paldea · Scarlet / Violet | The open crater and lower cavern join at Research Station No. 3. Registered paths reach Zero Lab and the Indigo Disk elevator to the Underdepths. Station warp examples require a previously visited destination, and Station No. 1 retains the return to Zero Gate. | The exact laboratory room layout, remaining in-view warp combinations and the Underdepths side branches and crystal puzzles. [Area Zero](https://bulbapedia.bulbagarden.net/wiki/Area_Zero) · [Zero Lab](https://bulbapedia.bulbagarden.net/wiki/Zero_Lab) · [Underdepths](https://bulbapedia.bulbagarden.net/wiki/Area_Zero_Underdepths) |

The rest of the atlas includes seven insets, one era, two portal entries, sixteen standalone settings and one announced setting. The Ultra Space directory entry now links to the new scene. Other entries continue to follow the title-specific [coverage matrix](region-coverage.md). They use independent coordinates wherever the source supplies no shared geography.

## Integration

With the `registered-layers.v1` capability, read `client.getView({ kind: 'world' }).transfers` and call `map.followTransfer(id)`. A registered scene has `coordinates.kind === 'world'`. Its camera, placements, bounds, spatial queries and overlays use atlas world coordinates. The existing `hoenn-route-126-seabed` local view and transfer IDs retain their cell coordinates.
