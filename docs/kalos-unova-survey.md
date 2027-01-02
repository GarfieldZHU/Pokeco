# Kalos and Unova surface survey

English | [中文](../zh_CN/docs/kalos-unova-survey.md) · [Buildings](town-buildings.md) · [Asset staging](terrain-assets.md)

## What the map represents

The X/Y sheet has 54 exterior records in 16 settlements. The [building inventory](../data/world/town-buildings.json) links each property to an edition reference. The inventory samples landmarks and services. Exact footprints, doorway offsets, facade colors, lights, planting and pavement are authored for this atlas. No game image is shipped. The v20 manifest covers #172, #173 and #211.

- [X/Y Lumiose](https://bulbapedia.bulbagarden.net/wiki/Lumiose_City) supplies five gates, four avenues, the ring, facilities and their clockwise order. The station is east, after the Route 16 gate. The train still requires the TMV pass. [Chinese names](https://wiki.52poke.com/wiki/密阿雷市) inform the labels.
- The [official Legends: Z-A overview](https://legends.pokemon.com/en-us/story-world/lumiose-city) guides the open central plaza, two southern gardens, planted riverbanks and roof palette. The [Saison Canal](https://bulbapedia.bulbagarden.net/wiki/Saison_Canal) runs beneath the plaza. Two visible reaches and four live bridge decks represent it. The channel beneath the tower is implicit. Rooftops, Wild Zones, redevelopment and story changes stay in the separate Z-A continuity.
- The north and south boulevards form a near-circle around Prism Tower. The X/Y rendering, baked terrain and road picker share one curve over five orthogonal route guides. Gate cells stay fixed on the curve. The two ring bridges use the same curve. Z-A uses a separate circular ground boundary around Centrico Plaza with its own district coordinates. The radii (21 cells for the X/Y boulevard, 31.5 for its urban edge and 56 for the Z-A perimeter) are schematic.
- [Prism Tower](https://bulbapedia.bulbagarden.net/wiki/Prism_Tower) keeps its X/Y gym anchor (448,264). Its 4.8 × 6 cell drawing ends at the city node three cells south. A flared crown, glass faces, lattice, feet and three light anchors use the existing 32–1024 px cache. Small stamps omit the fine lattice. Its height is exaggerated relative to other facades. The museum, station, hotel and lab have distinct rooflines.
- [Anistar](https://bulbapedia.bulbagarden.net/wiki/Anistar_City) uses a local dry polygon above the lake. A footprint must fit inside its rounded edges. [Laverre](https://bulbapedia.bulbagarden.net/wiki/Laverre_City) and [Snowbelle](https://bulbapedia.bulbagarden.net/wiki/Snowbelle_City) use tree and ice gym silhouettes. [Aquacorde](https://bulbapedia.bulbagarden.net/wiki/Aquacorde_Town) keeps its healing shop separate from a formal Pokémon Center.
- In Black/White the [Moor of Icirrus](https://bulbapedia.bulbagarden.net/wiki/Moor_of_Icirrus) branches north from Route 8. The path and landmark share column 305. Shallow pools and stumps are decorative and stay clear of the walk. Winter ice physics, individual interiors and a full property census remain outside this pass.

The puddles along [Route 8](https://bulbapedia.bulbagarden.net/wiki/Unova_Route_8) and in the Moor freeze in winter. The tile baker and optional winter layer share the depth function in `typescript/icirrus.ts`. The 13 pool groups are schematic. The first activation creates a 288 × 216 local cache clipped to the marsh and drawn beneath roads. See the [layer API](api.md) for the switch.

## Lumiose street frontage

The X/Y city has 36 interactive exteriors. The previous 14 additions cover the Battle Institute, Lumiose Press, Loto-ID Center, Stone Emporium, Juice Shoppe, Coiffure Clips, Restaurant Le Wow and seven cafés. The [X/Y street directory](https://bulbapedia.bulbagarden.net/wiki/Lumiose_City), [Chinese city index](https://wiki.52poke.com/wiki/密阿雷市) and [Japanese shop list](https://pente.koro-pokemon.com/xy/map-miare-city.shtml) guide the names and neighbourhoods. Plots are compressed to fit the ring. The station remains on the east in X/Y. The separate Z-A scene retains its southern terminus.

The tower has a clear 5.35-cell plaza. Doorways connect to live streets. Roof shapes, enamel signs and shopfronts are original vector elevations rendered in the shared cache. The garden pass checks roof bounds, road curves and canal clearance before placing small trees and ornamental basins. The basins are decorative and add no water routes. Keep these features on the ground when hiding buildings.

## Published checks

```sh
base=https://garfieldzhu.github.io/Pokeco/
node scripts/check-town-approaches.ts "$base"
node scripts/check-unova-editions.ts --base="$base"
node scripts/check-unova-preview.ts --base="$base"
node scripts/check-unova-preview.ts --base="$base" --kalos
```

## Local verification

Use the existing staged prerequisites in [terrain assets](terrain-assets.md). The first local build may use vector fallback. A final strict build must read matching imagery. Leave the immutable release manifest unchanged until a coordinated release.

```sh
export POKECO_TERRAIN_STAGE=1
pnpm run build
node scripts/bake-hgss.ts --sheet black-white
node scripts/bake-hgss.ts --sheet x-y
CI=1 pnpm run build
node scripts/check-terrain-seams.ts
node scripts/check-town-approaches.ts
node scripts/check-unova-preview.ts
node scripts/check-unova-preview.ts --kalos
```

Review the screenshots in `target/kalos-review/` and `target/unova-review/`. Check both rendering paths, all three widths, light reset, plaza opacity, the four bridges and the tower entrance. A browser viewport does not establish physical phone performance.

### Lumiose district review

The next nine X/Y plots cover Restaurant Le Nah, Friseur Furfrou, Looker Bureau and cafés Classe, Woof, Rouleau, Gallant, Kizuna and Cyclone. Each has a street path and a localised name. The [official city introduction](https://legends.pokemon.com/en-us/story-world/lumiose-city), [Vert District](https://bulbapedia.bulbagarden.net/wiki/Vert_District) and [Hotel Z](https://bulbapedia.bulbagarden.net/wiki/Hotel_Z) inform the separate Z-A inset. The station and Pokémon Center face one another on the south side, Hotel Z sits off the main road, and the tower anchors five coloured plazas.

The inset has eight civic or service buildings and 36 illustrative blocks. Only existing scene anchors are selectable. The building dimensions, facades, gardens, canal curves and secondary lanes are original schematic interpretations. Edit the lots in `typescript/lumiose-districts.ts` and the linked anchors in `data/world/scenes.json` together. The street graph in the scene retains the documented journey. The decorative streets add no travel links. The browser check rasterizes the actual paths at eight samples per cell, walks from Centrico Plaza to every door and checks water and street incursions. The entry cap and the tower's plaza are intentional exceptions.
