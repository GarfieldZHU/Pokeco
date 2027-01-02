# Pokéco Roadmap

English | [中文](../zh_CN/docs/issue-roadmap.md)

[Grass & flowers](vegetation.md) · Optional layer `terrain:vegetation` · [#227](https://github.com/GarfieldZHU/Pokeco/issues/227)

[Sinnoh survey](sinnoh-survey.md) · Tiles, close-ups, cave floors and buildings · [#154](https://github.com/GarfieldZHU/Pokeco/issues/154) · [#155](https://github.com/GarfieldZHU/Pokeco/issues/155) · [#156](https://github.com/GarfieldZHU/Pokeco/issues/156) · [#157](https://github.com/GarfieldZHU/Pokeco/issues/157)

The [v20 terrain manifest](terrain-assets.md) covers 1,178 files in ten packages.

## Release and review status

The [merged 509f0f2 baseline](https://github.com/GarfieldZHU/Pokeco/commit/509f0f2) uses API 1.14 and terrain v18. It includes the [Sinnoh building review](sinnoh-survey.md), mixed GPU roof batches, HUD-aware labels and Japanese overview names during dictionary loading. The baseline covers 109 views, 257 directed transfers and 320 exteriors across 80 sites. The [Iron Island survey](sinnoh-survey.md) adds one view and three transfers. Verify the [Pages commit](https://garfieldzhu.github.io/Pokeco/release.json) before comparing counts.

The published [layer audit](layered-atlas.md) closed #59 and #62. Unresolved census and field checks stay with #39, #156 and #157. See [GPU measurements](gpu-terrain.md) for the limits of semantic tiles. Keep Canvas2D and high-resolution terrain available. New terrain and bridge art remains local pending a separate asset release.

The v20 integration includes the seven town corrections for [#210](https://github.com/GarfieldZHU/Pokeco/issues/210) and [#211](https://github.com/GarfieldZHU/Pokeco/issues/211) and winter wetlands for #172. See the [town audit](town-buildings.md) and [Unova survey](kalos-unova-survey.md). Public verification remains open, along with physical mobile checks for #172.

| Order | Regional work | Tracking |
| --- | --- | --- |
| 1 | Unova bridges, seasonal marsh and Black City / White Forest | [#172](https://github.com/GarfieldZHU/Pokeco/issues/172), [#181](https://github.com/GarfieldZHU/Pokeco/issues/181) |
| 2–5 | Kalos, Alola, Galar, Paldea | [#173](https://github.com/GarfieldZHU/Pokeco/issues/173), [#174](https://github.com/GarfieldZHU/Pokeco/issues/174), [#175](https://github.com/GarfieldZHU/Pokeco/issues/175), [#176](https://github.com/GarfieldZHU/Pokeco/issues/176) |

## Milestone references

[Pokédex and encounter rollout schedule](pokedex-ecology.md)

| Priority | Tracking issue | Deliverable |
| --- | --- | --- |
| P0 | [#8](https://github.com/GarfieldZHU/Pokeco/issues/8) | Initial snapshot and GitHub Actions verification |
| P1 | [#162](https://github.com/GarfieldZHU/Pokeco/issues/162) | [Water and bridge audit](terrain-texture-plan.md) |
| P1 | [#160](https://github.com/GarfieldZHU/Pokeco/issues/160) | [Road system](road-system.md) · Road widths, regional materials, entrance alignment and acceptance plan |
| P1 | [#2](https://github.com/GarfieldZHU/Pokeco/issues/2) | [Atlas API](api.md) and [map implementation plan](map-design.md) for hosts, Wasm and advanced map functions |
| P2 | [#125](https://github.com/GarfieldZHU/Pokeco/issues/125) | [Day and night](day-night-lighting.md) · API 1.14 pending published verification |
| P2 | [#221](https://github.com/GarfieldZHU/Pokeco/issues/221) | [Wet banks, window reflections and building contact](day-night-lighting.md) · local candidate pending deployment review |
| P2 | [#143](https://github.com/GarfieldZHU/Pokeco/issues/143) | [GPU terrain compositor and staged rendering modernization](gpu-terrain.md) |
| P2 | [#149](https://github.com/GarfieldZHU/Pokeco/issues/149) | [Packed spatial query index and benchmark](spatial-index.md) |
| P1 | [#31](https://github.com/GarfieldZHU/Pokeco/issues/31) | Versioned ESM, Wasm geometry, controller, overlays and events |
| P1 | [#33](https://github.com/GarfieldZHU/Pokeco/issues/33) | Atlas layers, spatial queries, controlled embeds and Hoenn transfers |
| P2 | [#35](https://github.com/GarfieldZHU/Pokeco/issues/35) | Edition-aware route planning with provenance and coverage |
| P1 | [#3](https://github.com/GarfieldZHU/Pokeco/issues/3) | Kanto, Johto, and a sample cross-region route |
| P1 | [#15](https://github.com/GarfieldZHU/Pokeco/issues/15) | [Detailed atlas expansion](atlas-expansion-plan.md) with complete regional inventories and road networks |
| P1 | [#39](https://github.com/GarfieldZHU/Pokeco/issues/39) | [HeartGold / SoulSilver Johto–Kanto detail and edition register](hgss-inventory.md) |
| P1 | [#96](https://github.com/GarfieldZHU/Pokeco/issues/96) | [Terrain texture rollout](terrain-texture-plan.md) from the HGSS pilot to continuous regional sheets |
| P1 | [#16](https://github.com/GarfieldZHU/Pokeco/issues/16) | [World overview geography review and regeneration](world-geography.md), first deliverable under #15 |
| P1 | [#28](https://github.com/GarfieldZHU/Pokeco/issues/28) | [Emerald Hoenn surface atlas](hoenn-surface-plan.md), settlement and route coverage plus water terrain |
| P1 | [#7](https://github.com/GarfieldZHU/Pokeco/issues/7) | Hoenn underwater and Paldea Area Zero layers |
| P2 | [#44](https://github.com/GarfieldZHU/Pokeco/issues/44) | Interior floors and shared-coordinate underground entrances |
| P2 | [#43](https://github.com/GarfieldZHU/Pokeco/issues/43) | Edition and story-specific otherworld portals and exits |
| P2 | [#5](https://github.com/GarfieldZHU/Pokeco/issues/5) | Core region and DLC coverage by game edition |
| P2 | [#6](https://github.com/GarfieldZHU/Pokeco/issues/6) | Encounter index by game edition |
| P2 | [#46](https://github.com/GarfieldZHU/Pokeco/issues/46) | Audited version coverage, new encounter sources and coordinates |
| P2 | [#145](https://github.com/GarfieldZHU/Pokeco/issues/145) | Additional exact-edition and missing encounter sources |
| P2 | [#146](https://github.com/GarfieldZHU/Pokeco/issues/146) | Edition-scoped remaining encounter placements |
| P3 | [#4](https://github.com/GarfieldZHU/Pokeco/issues/4) | Index of spin-off, animation, and card-game settings |
| P3 | [#55](https://github.com/GarfieldZHU/Pokeco/issues/55) | Optional planar atlas editor |
| P3 | [#56](https://github.com/GarfieldZHU/Pokeco/issues/56) | Versioned map data comparisons and evidence reports |

Verify Sinnoh underground layers first. Check water, roads, building access and night lighting for each subsequent region. [Unova #172](https://github.com/GarfieldZHU/Pokeco/issues/172) → [Kalos #173](https://github.com/GarfieldZHU/Pokeco/issues/173) → [Alola #174](https://github.com/GarfieldZHU/Pokeco/issues/174) → [Galar #175](https://github.com/GarfieldZHU/Pokeco/issues/175) → [Paldea #176](https://github.com/GarfieldZHU/Pokeco/issues/176)

## Published status · 2026-12-07

The released seam corrections in [#66](https://github.com/GarfieldZHU/Pokeco/pull/66) were checked across 81 views, 183 directed transfers, 17 continuous details and two town exteriors in Chromium at desktop and narrow widths. The seam register [#67](https://github.com/GarfieldZHU/Pokeco/issues/67) and its thirteen area issues are closed. The encounter context [#58](https://github.com/GarfieldZHU/Pokeco/issues/58) and mobile field readout [#60](https://github.com/GarfieldZHU/Pokeco/issues/60) are also verified on the public demo. [CI and Pages](https://github.com/GarfieldZHU/Pokeco/actions/runs/47718389343)

The live release `56a680a` passed 83-view, 189-transfer verification. The optional editor, release comparison and edition-aware Pokédex research passed their release checks, closing #55, #56 and #61. [CI and Pages](https://github.com/GarfieldZHU/Pokeco/actions/runs/47838180914)

[Experience design and audit](atlas-dex-experience.md)

| Priority | Open issue | Remaining scope |
| --- | --- | --- |
| P1 | [#63](https://github.com/GarfieldZHU/Pokeco/issues/63) | Atlas navigation, edition context and zoom |
| P1 | [#96](https://github.com/GarfieldZHU/Pokeco/issues/96) | HGSS texture integration, seam checks and performance gates |
| P2 | [#138](https://github.com/GarfieldZHU/Pokeco/issues/138) | [ORAS Hoenn geography](hoenn-surface-plan.md), v16 deployment and route verification |
| P2 | [#140](https://github.com/GarfieldZHU/Pokeco/issues/140) | [HGSS coast and landmark audit](terrain-texture-plan.md#hgss-coastal-and-landmark-audit--140), islands, cliffs and landmarks rebaked locally. Publication and live verification pending |
| P2 | [#168](https://github.com/GarfieldZHU/Pokeco/issues/168) · [#170](https://github.com/GarfieldZHU/Pokeco/issues/170) | Five Unova bridges and two S.S. Aqua berths fixed locally, awaiting published verification |
| P2 | [#141](https://github.com/GarfieldZHU/Pokeco/issues/141) | [Waterfall material](terrain-material-guide.md), v16 deployment verification |
| P2 | [#142](https://github.com/GarfieldZHU/Pokeco/issues/142) | [Connected waterways](terrain-material-guide.md), v16 deployment verification |
| P2 | [#5](https://github.com/GarfieldZHU/Pokeco/issues/5) | Edition coverage |
| P2 | [#15](https://github.com/GarfieldZHU/Pokeco/issues/15) | Regional cartography expansion |
| P2 | [#39](https://github.com/GarfieldZHU/Pokeco/issues/39) | HGSS exterior details and device checks |
| P2 | [#46](https://github.com/GarfieldZHU/Pokeco/issues/46) | Missing encounter evidence and mapped placements |
| P2 | [#50](https://github.com/GarfieldZHU/Pokeco/issues/50) | Encounter terminology and locale coverage |
| P2 | [#59](https://github.com/GarfieldZHU/Pokeco/issues/59) | Dynamic alternate entrances |

| P2 | [#62](https://github.com/GarfieldZHU/Pokeco/issues/62) | Remaining deep terrain variants and rooms |
| P2 | [#108](https://github.com/GarfieldZHU/Pokeco/issues/108) | [Modular application and build architecture](design.md#web-architecture) |
