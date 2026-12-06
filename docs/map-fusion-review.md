# Surface detail and town exterior registration

English | [中文](../zh_CN/docs/map-fusion-review.md)

The edition sheet is the shared geometry for geographic details. A detail link is a camera extent in that sheet. It carries the stable IDs of every place used in the independent scene and can include adjacent places checked during registration. The build projects 71 such records across 11 windows. Standalone schematic scenes keep their local coordinates, and the six detached surface insets have disjoint atlas footprints. [Release gate #67](https://github.com/GarfieldZHU/Pokeco/issues/67)

| Integration | Verification target | Issue |
| --- | --- | --- |
| New Bark exteriors | Four roofs, Elm Lab's existing anchor, walking approaches and the original terrain under the buildings toggle | [#68](https://github.com/GarfieldZHU/Pokeco/issues/68) |
| Cherrygrove exteriors | Three roofs and local branches meeting the regional routes without redrawing their centerlines | [#69](https://github.com/GarfieldZHU/Pokeco/issues/69) |
| Routes 29, 30 and 46 | Both settlements, the lab and all three routes in one extent, including Route 30's northern anchor | [#70](https://github.com/GarfieldZHU/Pokeco/issues/70) |
| Johto–Kanto | New Bark shore, Route 27, Tohjo Falls and Route 26 on the same grid | [#71](https://github.com/GarfieldZHU/Pokeco/issues/71) |
| Cycling Road | Routes 16–18, both gates and the inlet under Route 17 | [#72](https://github.com/GarfieldZHU/Pokeco/issues/72) |
| Pallet and Seafoam | Both islands, cave route and shore changes on Routes 19–21 | [#73](https://github.com/GarfieldZHU/Pokeco/issues/73) |
| Safari coast | Cianwood, Cliff Cave, Embedded Tower, shore crossings and the Routes 47/48 junction | [#74](https://github.com/GarfieldZHU/Pokeco/issues/74) |
| Lake Verity | Platinum's lake, shore-to-Surf transition, Twinleaf, Sandgem and Route 201 | [#75](https://github.com/GarfieldZHU/Pokeco/issues/75) |
| Skyarrow Bridge | Castelia, the channel under the bridge, Pinwheel Forest and Nacrene | [#76](https://github.com/GarfieldZHU/Pokeco/issues/76) |
| Azure Bay | Shalour, Coumarine, Route 12 access to the bay and the shore at Sea Spirit’s Den | [#77](https://github.com/GarfieldZHU/Pokeco/issues/77) |
| Hau’oli–Iki | Trainer School, Ten Carat Hill and the Route 1 branch positions on Melemele | [#78](https://github.com/GarfieldZHU/Pokeco/issues/78) |
| Southern Wild Area | Axew’s Eye inside the lake, Meetup Spot and Motostoke approach | [#79](https://github.com/GarfieldZHU/Pokeco/issues/79) |
| Cabo Poco–Mesagoza | Inlet Grotto, Poco Path, Los Platos and the south gate | [#80](https://github.com/GarfieldZHU/Pokeco/issues/80) |

Keep ground, shore and through-routes in `regional-layouts/`. Register each window in `surface-details.json` with `sheetId`, `bounds` and `sheetPlaces`. Edition sources and the standalone scene's source list describe real in-game connections. The sheet curves and exact atlas cells are original schematic positions. [Route 27](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_27) · [Route 47](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_47) · [Skyarrow Bridge](https://bulbapedia.bulbagarden.net/wiki/Skyarrow_Bridge)

The compiler rejects mismatched or missing place IDs, invalid bounds, old raster warp guides, and overlapping detached insets. Town validation checks the entire roof and street envelope against the sheet's curved coastline and water. It also checks that local streets connect to edition routes and rejects an overlapping duplicate street. The Pages artifact depends on the build, catalog checks and Chromium verification at 320, 360 and 1366 CSS px. Verify each issue on the published commit before closure.
