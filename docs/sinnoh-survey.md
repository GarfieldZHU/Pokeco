# Sinnoh survey · Pokémon Platinum

English | [中文](../zh_CN/docs/sinnoh-survey.md)

[Open Canalave in the review atlas](https://garfieldzhu.github.io/Pokeco/sinnoh-review.html#sinnoh/canalave-city). The review overlay and main map read the same exterior inventory. Hide footprints to inspect the underlying streets.

The edition inventory covers 99 named entries and 97 segments. The table links to place references. Use the Generation IV Platinum sections. Building identities and access relationships inform these plans. Dimensions, street alignments, doors, cliff projections and bank shapes are authored estimates. The list covers selected buildings, with no claim of a full census or surveyed game coordinates.

| Settlement and reference | Lots | Local IDs |
| --- | ---: | --- |
| [Twinleaf Town](https://bulbapedia.bulbagarden.net/wiki/Twinleaf_Town) | 3 | player, rival, home |
| [Sandgem Town](https://bulbapedia.bulbagarden.net/wiki/Sandgem_Town) | 4 | lab, assistant, center, mart |
| [Jubilife City](https://bulbapedia.bulbagarden.net/wiki/Jubilife_City) | 7 | tv, terminal, school, center, mart, poketch, condominiums |
| [Oreburgh City](https://bulbapedia.bulbagarden.net/wiki/Oreburgh_City) | 6 | museum, gym, center, mart, mart-west-house, east-house |
| [Floaroma Town](https://bulbapedia.bulbagarden.net/wiki/Floaroma_Town) | 4 | flowers, center, mart, home |
| [Eterna City](https://bulbapedia.bulbagarden.net/wiki/Eterna_City) | 8 | gym, galactic, cycles, herbs, center, condominiums, mart, fossil |
| [Hearthome City](https://bulbapedia.bulbagarden.net/wiki/Hearthome_City) | 9 | contest, club, poffin, gym, center, mart, foreign, hotel, bebe |
| [Solaceon Town](https://bulbapedia.bulbagarden.net/wiki/Solaceon_Town) | 5 | daycare, news, center, mart, seals |
| [Veilstone City](https://bulbapedia.bulbagarden.net/wiki/Veilstone_City) | 8 | warehouse, store, gym, center, headquarters, game, prizes, massage |
| [Pastoria City](https://bulbapedia.bulbagarden.net/wiki/Pastoria_City) | 5 | gym, center, mart, reminder, home |
| [Celestic Town](https://bulbapedia.bulbagarden.net/wiki/Celestic_Town) | 3 | shop, elder, center |
| [Canalave City](https://bulbapedia.bulbagarden.net/wiki/Canalave_City) | 7 | library, gym, inn, center, mart, deleter, sailor-house |
| [Snowpoint City](https://bulbapedia.bulbagarden.net/wiki/Snowpoint_City) | 5 | gym, northeast, center, mart, temple-exterior |
| [Sunyshore City](https://bulbapedia.bulbagarden.net/wiki/Sunyshore_City) | 6 | market, lighthouse, gym, center, julia, mart |
| [Fight Area](https://bulbapedia.bulbagarden.net/wiki/Fight_Area) | 3 | center, mart, frontier |
| [Survival Area](https://bulbapedia.bulbagarden.net/wiki/Survival_Area) | 3 | battleground, center, mart |
| [Resort Area](https://bulbapedia.bulbagarden.net/wiki/Resort_Area) | 3 | villa, syndicate, center |

## Field checkpoints

| Routes | Inspect |
| --- | --- |
| [201](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_201)–[204](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_204) | Twinleaf north exit, Sandgem shore, Verity east bank and island, Ravaged Path and both sides of Oreburgh Gate. |
| [205](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_205)–[207](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_207) | Meadow, ironworks, wind farm, Eterna Forest, Old Chateau and Oreburgh Mine. Separate the hidden entrance under Cycling Road from the eastern Wayward Cave mouth. |
| [208](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_208)–[211](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_211) | Coronet ravine, Spear Pillar terrace, 209 waterway, Lost Tower, Solaceon Ruins and two spans in the fog on 210. |
| [212](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_212)–[215](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_215) | Trophy Garden, Great Marsh, Valor shore, Ruin Maniac Cave, Sendoff Spring and Turnback foot approach, ridge bridge on 215. |
| [216](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_216)–[217](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_217) | Northern Coronet passage, snow line, Acuity shore, Snowpoint Temple and port. |
| [218](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_218)–[221](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_221) | Canalave canal crossing and Iron Island ferry, southern sea routes from Sandgem to Pal Park. |
| [222](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_222)–[224](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_224) | Sunyshore solar walkway, 223 islets, Victory Road, League and White Rock. |
| [225](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_225)–[230](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_230) | Fight Area port, Battle Frontier, Stark Mountain volcanic belt, sand and Resort Area landings. |

See [Wayward Cave](https://bulbapedia.bulbagarden.net/wiki/Wayward_Cave) and [Mt. Coronet](https://bulbapedia.bulbagarden.net/wiki/Mt._Coronet). Keep the eastern cave ID and use `sinnoh/wayward-hidden` for the second entrance. Lake Verity moved from (135,403) to surfable water east of the island (140,403). The other lake markers remain on land.

## Editing and acceptance

1. Edit references and connections in `data/world/editions/platinum.json`, cells and polygons in `data/world/regional-layouts/platinum.json`. Match the 10 deck sections and 18 projected mouths and five landing decks in `typescript/map-lines.ts`. These are surface cues. Cave floors remain separate work.
2. Edit `data/world/town-buildings.json` by settlement ID. Centers and paths are relative to the town cell center, east and south positive. Allow a one-cell approach outside the south door. Keep temple, headquarters and Frontier approaches on registered markers.
3. The builder checks terrain, overlaps, street clearance, anchors and deck attachment. Use `POKECO_REVIEW_DRAFT=1` locally to diagnose exterior conflicts. CI rejects conflicts. The separate `platinum-review.json` is generated alongside the versioned assets. Rebuild tiles after geometry changes.

```sh
POKECO_TERRAIN_STAGE=1 pnpm run build
node scripts/check-platinum-review.ts
node scripts/check-atlas-api.ts
node scripts/check-terrain-seams.ts
node scripts/check-hgss.ts
```

Follow-up in order · asset archive, L16/L32 close-ups, cave floors, exterior verification · [#154](https://github.com/GarfieldZHU/Pokeco/issues/154) · [#155](https://github.com/GarfieldZHU/Pokeco/issues/155) · [#156](https://github.com/GarfieldZHU/Pokeco/issues/156) · [#157](https://github.com/GarfieldZHU/Pokeco/issues/157)

## Local refinement · #155

Follow [local staging](terrain-assets.md) to bake four 96 × 96 cell patches starting at (384,288), (384,192), (320,96) and (416,96), with 36 L16 and 144 L32 tiles. They span the north and south passes, Spear Pillar and snowy Routes [216](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_216) and [217](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_217). Route 217 leaves north to avoid retracing 216. Snow ridges, columns, conifers and drifts are original illustrations.

- [Fuego Ironworks](https://bulbapedia.bulbagarden.net/wiki/Fuego_Ironworks) and [Iron Island](https://bulbapedia.bulbagarden.net/wiki/Iron_Island) retain the original IDs for dry entrances. Water arrivals use /landing and /dock with Surf and ferry access preserved. Canalave, Snowpoint and Fight Area also have checked landings. All five decks are route overlays.
- The six [Great Marsh](https://bulbapedia.bulbagarden.net/wiki/Great_Marsh) basins, [Sendoff Spring](https://bulbapedia.bulbagarden.net/wiki/Sendoff_Spring) rim, [Stark Mountain](https://bulbapedia.bulbagarden.net/wiki/Stark_Mountain) scree and islands on [226](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_226) and [230](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_230) are schematic. Dunes on [228](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_228) give way to brush on [229](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_229).
- The survey refines [Pal Park](https://bulbapedia.bulbagarden.net/wiki/Pal_Park), [Trophy Garden](https://bulbapedia.bulbagarden.net/wiki/Trophy_Garden) and the Celestic clearing. Select White Rock on the review page for a detached [Flower Paradise](https://bulbapedia.bulbagarden.net/wiki/Flower_Paradise) event diagram. It has no surveyed world position or permanent route and is separate from [Floaroma Meadow](https://bulbapedia.bulbagarden.net/wiki/Floaroma_Meadow).

## Underground survey · [#156](https://github.com/GarfieldZHU/Pokeco/issues/156)

Twenty-five aligned diagrams cover selected passages at seven Platinum sites. Coordinates are authored on the regional grid. Add each local cell to its scene origin to compare entrances. Interior bends and distances are schematic.

- [Wayward Cave](https://bulbapedia.bulbagarden.net/wiki/Wayward_Cave) has two disconnected approaches below Cycling Road. Cut opens the approach. Rock Smash is needed for the partner branch. Bike ramps belong to the hidden basement. The Diamond/Pearl Strength gate is absent in Platinum.
- [Ravaged Path](https://bulbapedia.bulbagarden.net/wiki/Ravaged_Path) connects both Route 204 mouths via Rock Smash. The northern bank is a Surf detour.
- [Oreburgh Gate](https://bulbapedia.bulbagarden.net/wiki/Oreburgh_Gate) keeps the main east–west crossing open. Rock Smash gates the stair descent only. Both floors share the stair cell.
- [Mt. Coronet](https://bulbapedia.bulbagarden.net/wiki/Mt._Coronet) south 1F connects Routes 207 and 208 freely. The east approach to the snow route checks Strength and the Lake Verity story event. Rock Smash accesses optional items. The [Platinum ascent](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Platinum/Part_16) uses Surf and Rock Climb to reach 2F, then Strength to continue north to 3F. The east stairs descend to an isolated 2F alcove. The Route 207 high ledge is a dead end. The diagram stops at the lower summit exit. The remaining route to Spear Pillar stays unreviewed. Coordinates and outlines are schematic. PokéAPI areas 12 and 13 identify the main floors without assigning encounters to the alcove.
- [Iron Island](https://bulbapedia.bulbagarden.net/wiki/Iron_Island) combines the entrance and B1F in the upper diagram. The west passage ends there. The east lift leads to B2F with Riley to the west and workers to the east. Clearing Team Galactic opens the lower lift to B3F. The Iron Ruins doorway is marked without simulating the encounter. The last lift and one-way ledge return to the regional island anchor. Only the upper mine can be entered from the surface.
- [Victory Road](https://bulbapedia.bulbagarden.net/wiki/Victory_Road_(Sinnoh)) links the south 1F approach to 2F, central 1F, B1F and northern 1F. It opens the eastern branch after both the Hall of Fame and the National Dex. The return adds no gate.
- [Solaceon Ruins](https://bulbapedia.bulbagarden.net/wiki/Solaceon_Ruins) follows six stair choices to HM05. The seven chambers use puzzle order and schematic stair spacing.

Each of the eight survey records in `coverage-evidence.json` states its limits. Only edition paths and transfers carry machine-readable gates. Remaining work includes the upper snowfields and summit chambers, Victory Road side paths, ruin dead ends and one-way ledges. Turnback Cave keeps its portal approach without inventing a fixed room sequence.

## Inspect individual exteriors · #157

Select a town in the [review](https://garfieldzhu.github.io/Pokeco/sinnoh-review.html). Toggle **实际外景** for production elevations and **夜间灯光** for the night pass. Leave **建筑占地** on to compare footprints or turn it off to isolate the selected door. Click a lot or activate its list button with Enter. The readout gives three names, the stable ID and separate center and south threshold in sheet coordinates. **核对来源** follows the selected record. These offsets are schematic, including the light positions.

The review uses the same town records, facade painter and light profiles as the atlas. The API check compares every reviewed facade with the renderer and every projected door with the exterior audit. The browser check exercises selection, clear, canvas hit, night and footprint toggles at 1366, 360 and 320 CSS pixels. The review only loads elevations for the current town on demand. It keeps up to 32 decoded terrain tiles.

### Cave transfers and terrain registration

The [north approach](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Platinum/Part_14) separates the Route 211 entrances, the lake and the Route 216 exit. The [League approach](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Platinum/Part_19) records five required field moves. Floor changes mark checkpoints for the preceding passage. The drawings simplify optional detours and do not predict Feebas tiles. Turnback Cave has a separate portal diagram outside the 25-floor survey.

Ten additional markers use existing cave endpoints. The baker excludes these labels from both terrain paint and its input key. A detached marker fails the build. The review, world, route graph and regional views keep the markers. Run the scene branch suite and API checks before comparing all returns in the browser.

### Encounter floors

The pinned PokéAPI location areas identify thirteen floors or approaches on Mt. Coronet, Victory Road, Oreburgh Gate, Wayward Cave and Iron Island. The crosswalk in `data/world/encounter-anchors.json` retains the area names and points at an existing locator in the Platinum diagram. The point identifies a floor, not a spawn tile. Each area has Diamond, Pearl and Platinum rows. Version filters still select the encounters. A species absent on the mapped floor gets no cave-wide fallback pin there. Victory Road 1F spans three diagrams and remains unsplit until more precise evidence is available.

### Turnback Cave access

In [Platinum](https://bulbapedia.bulbagarden.net/wiki/Turnback_Cave), reaching Sendoff Spring after the story and entering the cave are separate events. The surface route reaches the mouth. Only the inward transfer requires `hall-of-fame`. The optional Distortion World branch retains `postgame-turnback-portal`. Both reverse transfers have empty requirements. The diagram summarizes finding three pillars within thirty rooms. Intermediate doors change, so its line cannot predict a sequence of rooms.

### Residential additions (#157, staged)

[Oreburgh](https://bulbapedia.bulbagarden.net/wiki/Oreburgh_City) uses Platinum item locations for the Heal Ball house west of the Mart and the Great Ball house southeast of the museum and east of the Center. Whether the northwestern trade house shares the western address remains unresolved. No extra lot or trade is assumed. [Canalave](https://bulbapedia.bulbagarden.net/wiki/Canalave_City) places the sailor’s home by the west-bank pier with a spur to the existing port access. Ferry permissions stay unchanged. Footprints and south-facing doors are schematic. Interiors remain unsurveyed.
