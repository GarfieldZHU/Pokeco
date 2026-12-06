# Pokéco Roadmap

English | [中文](../zh_CN/docs/issue-roadmap.md)

[Pokédex and encounter rollout schedule](pokedex-ecology.md)

| Priority | Tracking issue | Deliverable |
| --- | --- | --- |
| P0 | [#8](https://github.com/GarfieldZHU/Pokeco/issues/8) | Initial snapshot and GitHub Actions verification |
| P1 | [#2](https://github.com/GarfieldZHU/Pokeco/issues/2) | [Atlas API](api.md) and [map implementation plan](map-design.md) for hosts, Wasm and advanced map functions |
| P1 | [#31](https://github.com/GarfieldZHU/Pokeco/issues/31) | Versioned ESM, Wasm geometry, controller, overlays and events |
| P1 | [#33](https://github.com/GarfieldZHU/Pokeco/issues/33) | Atlas layers, spatial queries, controlled embeds and Hoenn transfers |
| P2 | [#35](https://github.com/GarfieldZHU/Pokeco/issues/35) | Edition-aware route planning with provenance and coverage |
| P1 | [#3](https://github.com/GarfieldZHU/Pokeco/issues/3) | Kanto, Johto, and a sample cross-region route |
| P1 | [#15](https://github.com/GarfieldZHU/Pokeco/issues/15) | [Detailed atlas expansion](atlas-expansion-plan.md) with complete regional inventories and road networks |
| P1 | [#39](https://github.com/GarfieldZHU/Pokeco/issues/39) | [HeartGold / SoulSilver Johto–Kanto detail and edition register](hgss-inventory.md) |
| P1 | [#16](https://github.com/GarfieldZHU/Pokeco/issues/16) | [World overview geography review and regeneration](world-geography.md), first deliverable under #15 |
| P1 | [#28](https://github.com/GarfieldZHU/Pokeco/issues/28) | [Emerald Hoenn surface atlas](hoenn-surface-plan.md), settlement and route coverage plus water terrain |
| P1 | [#7](https://github.com/GarfieldZHU/Pokeco/issues/7) | Hoenn underwater and Paldea Area Zero layers |
| P2 | [#44](https://github.com/GarfieldZHU/Pokeco/issues/44) | Interior floors and shared-coordinate underground entrances |
| P2 | [#43](https://github.com/GarfieldZHU/Pokeco/issues/43) | Edition and story-specific otherworld portals and exits |
| P2 | [#5](https://github.com/GarfieldZHU/Pokeco/issues/5) | Core region and DLC coverage by game edition |
| P2 | [#6](https://github.com/GarfieldZHU/Pokeco/issues/6) | Encounter index by game edition |
| P2 | [#46](https://github.com/GarfieldZHU/Pokeco/issues/46) | Audited version coverage, new encounter sources and coordinates |
| P3 | [#4](https://github.com/GarfieldZHU/Pokeco/issues/4) | Index of spin-off, animation, and card-game settings |
| P3 | [#55](https://github.com/GarfieldZHU/Pokeco/issues/55) | Optional planar atlas editor |
| P3 | [#56](https://github.com/GarfieldZHU/Pokeco/issues/56) | Versioned map data comparisons and evidence reports |

## Published status · 2026-12-06

The public atlas serves API 1.7 and the three-language map from #51. The release also includes distribution focus from #48 and the layers and coverage work from #49. The six earlier map and data follow-ups and the new localization issue remain open with updated acceptance details. [Release verification](https://github.com/GarfieldZHU/Pokeco/wiki/Atlas-Coverage)

| Open issue | Remaining work |
| --- | --- |
| [#5](https://github.com/GarfieldZHU/Pokeco/issues/5), [#15](https://github.com/GarfieldZHU/Pokeco/issues/15) | Edition-by-edition geography, finer regional inventories, and physical-device acceptance |
| [#7](https://github.com/GarfieldZHU/Pokeco/issues/7) | Remaining dive points, room-level puzzles, the research institute and cavern branches |
| [#39](https://github.com/GarfieldZHU/Pokeco/issues/39) | HGSS exteriors, local entries and physical-device verification |
| [#43](https://github.com/GarfieldZHU/Pokeco/issues/43) | Ultra Sun / Ultra Moon destinations and exact Mega Dimension portal positions and conditions |
| [#46](https://github.com/GarfieldZHU/Pokeco/issues/46) | Encounter source coverage and 188 recorded locations awaiting placements |
| [#50](https://github.com/GarfieldZHU/Pokeco/issues/50) | Remaining ecological vocabulary, named areas and editions in Chinese and Japanese |

The main-edition cave and underground milestone [#44](https://github.com/GarfieldZHU/Pokeco/issues/44) is closed as complete. New coverage gaps remain linked from the relevant region or layer issue.

Each issue lists its acceptance criteria. When work spans multiple regions or editions, link its subtasks from the parent issue and record coverage and references for each one.
