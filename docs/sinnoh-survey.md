# Sinnoh survey · Pokémon Platinum

English | [中文](../zh_CN/docs/sinnoh-survey.md)

[Open Canalave in the review atlas](https://garfieldzhu.github.io/Pokeco/sinnoh-review.html#sinnoh/canalave-city). Switch the plans off to inspect the underlying terrain. The main map shares terrain and route geometry. Only the review page loads the reservation overlay. Its controls and site labels are in Chinese.

The edition inventory covers 89 named entries and 95 segments. The table links to place references. Use the Generation IV Platinum sections. Building identities and access relationships inform these plans. Dimensions, street alignments, doors, cliff projections and bank shapes are authored estimates. The list covers selected buildings, with no claim of a full census or surveyed game coordinates.

| Settlement and reference | Lots | Local IDs |
| --- | ---: | --- |
| [Twinleaf Town](https://bulbapedia.bulbagarden.net/wiki/Twinleaf_Town) | 2 | player, rival |
| [Sandgem Town](https://bulbapedia.bulbagarden.net/wiki/Sandgem_Town) | 4 | lab, assistant, center, mart |
| [Jubilife City](https://bulbapedia.bulbagarden.net/wiki/Jubilife_City) | 7 | tv, terminal, school, center, mart, poketch, condominiums |
| [Oreburgh City](https://bulbapedia.bulbagarden.net/wiki/Oreburgh_City) | 4 | museum, gym, center, mart |
| [Floaroma Town](https://bulbapedia.bulbagarden.net/wiki/Floaroma_Town) | 3 | flowers, center, mart |
| [Eterna City](https://bulbapedia.bulbagarden.net/wiki/Eterna_City) | 7 | gym, galactic, cycles, herbs, center, condominiums, mart |
| [Hearthome City](https://bulbapedia.bulbagarden.net/wiki/Hearthome_City) | 9 | contest, club, poffin, gym, center, mart, foreign, hotel, bebe |
| [Solaceon Town](https://bulbapedia.bulbagarden.net/wiki/Solaceon_Town) | 5 | daycare, news, center, mart, seals |
| [Veilstone City](https://bulbapedia.bulbagarden.net/wiki/Veilstone_City) | 5 | warehouse, store, gym, center, headquarters |
| [Pastoria City](https://bulbapedia.bulbagarden.net/wiki/Pastoria_City) | 4 | gym, center, mart, reminder |
| [Celestic Town](https://bulbapedia.bulbagarden.net/wiki/Celestic_Town) | 3 | shop, elder, center |
| [Canalave City](https://bulbapedia.bulbagarden.net/wiki/Canalave_City) | 4 | library, gym, inn, center |
| [Snowpoint City](https://bulbapedia.bulbagarden.net/wiki/Snowpoint_City) | 5 | gym, northeast, center, mart, temple |
| [Sunyshore City](https://bulbapedia.bulbagarden.net/wiki/Sunyshore_City) | 5 | market, lighthouse, gym, center, julia |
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

1. Edit references and connections in `data/world/editions/platinum.json`, cells and polygons in `data/world/regional-layouts/platinum.json`. Match the 10 deck sections and 17 projected mouths in `typescript/map-lines.ts`. These are surface cues. Cave floors remain separate work.
2. In `data/world/platinum-reservations.json`, key plans by settlement ID. Site center and optional approach points are offsets from the cell center (+0.5 on each axis), east and south positive. Size is width × height. A door on the south edge leads one cell out, then follows the approach or returns via the center axes. Keep the temple, headquarters and Frontier approaches on their registered markers.
3. The builder checks terrain, overlaps, street clearance, anchors and deck attachment. Use `POKECO_REVIEW_DRAFT=1` locally to diagnose reservation conflicts. CI rejects conflicts. The separate `platinum-review.json` is generated alongside the versioned assets. Rebuild tiles after geometry changes.

```sh
POKECO_BAKE_SINNOH=1 pnpm run build
node scripts/check-platinum-review.ts
node scripts/check-atlas-api.ts
node scripts/check-terrain-seams.ts
node scripts/check-hgss.ts
```

Follow-up in order · asset archive, L16/L32 close-ups, cave floors, exterior verification · [#154](https://github.com/GarfieldZHU/Pokeco/issues/154) · [#155](https://github.com/GarfieldZHU/Pokeco/issues/155) · [#156](https://github.com/GarfieldZHU/Pokeco/issues/156) · [#157](https://github.com/GarfieldZHU/Pokeco/issues/157)
