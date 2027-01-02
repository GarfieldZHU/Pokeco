# Day–night lighting and encounters

English | [中文](../zh_CN/docs/day-night-lighting.md) · [API](api.md) · [Ecology](pokedex-ecology.md) · [Issue #125](https://github.com/GarfieldZHU/Pokeco/issues/125)

## Try the local 1.14 candidate

Open the legend, expand **Day/night lighting** and choose a period. Selecting a period enables lighting. Clear the checkbox to keep the selected period for research on an ungraded map. The ecology panel and Pokédex distribution tab have a separate **Match map time** checkbox. Clear it to inspect every period without changing version, method or area.

- `?time=auto#map` follows the device clock. The legacy `?light=night` parameter still works.
- `?time=dusk&lighting=0#map` selects dusk with the visual effect off.
- `#map/ecology?location=108&version=15&method=1&time=night&lighting=0&matchTime=1` opens HeartGold Route 29. Hoothoot should appear and Pidgey should be excluded. Follow Hoothoot to its distribution, choose day and clear the filter to compare. Return through the location link.

The demo reads the encounter link first, then query parameters, then the saved mode and switch in `pokeco-map-time`. A fresh visit starts at day with lighting disabled. Opening a link does not overwrite the saved choice. SDK maps are independent and do not read demo preferences.

## Clock and rendering

The demo map and distribution preview subscribe to one clock. Auto mode checks local time every minute and when a hidden document resumes. State changes emit `timechange`. An unchanged period does not invalidate the minimap or trigger a clock redraw. Transitions are immediate, including under reduced motion. These are atlas preview windows, not a simulation of each game's clock.

| Period | Local time | Multiply color and opacity | Screen wash and peak opacity | Light strength |
|---|---|---|---|---|
| Morning | 04:00–09:59 | #bfd5ea · 25% | #ffe1b7 · 11% | 0 |
| Day | 10:00–16:59 | None | None | 0 |
| Dusk | 17:00–19:59 | #b18a9d · 46% | #f8b576 · 15% | 56% |
| Night | 20:00–03:59 | #3f5291 · 83% | #718cda · 13% | 100% |

Canvas2D and the optional WebGL2 compositor share the palette. The compositor grades the ground once. Live buildings receive separate brightness adjustment. Labels, selection and controls retain their colors. Moonlight uses the overview ocean mask. Regional settlements and visible portal markers receive small halos. Underground, underwater, crater and otherworld views keep their own lighting. Hiding terrain suppresses the surface effect.

Near-field views load the town drawing module on demand. The same fitted image rectangle determines the building and its lights. Caves emit nothing. Ruins and wells default to dark. Lighthouse lanterns, pagodas, stores, stations, ports and gyms have distinct profiles. Hosts can override individual emitters through [building styles](api.md). The original halo stamps are generated in memory and reused. Light placement is illustrative and implies neither verified windows nor opening hours. No time-specific terrain tiles are generated.

## Encounter evidence

The build retains raw rows and flags from the [pinned sources](pokedex-ecology.md). The location index stores the union of available periods by version. Species, place lists and comparison results also check individual rows.

- PokéAPI morning, day and night use the source categories. A day record includes dusk only when its version lacks a dedicated dusk category. The notice uses the version's actual records.
- Exact intervals match any overlapping preview period, including intervals across midnight. Minute-only conditions stay visible and are labelled as detailed. A result is not a guarantee at the current minute.
- Scarlet/Violet PKHeX slots use exclusion bits in day, night, dusk, dawn order. The converter inverts the four bits and maps them to atlas order. Shared edition data keeps its original source scope.
- Unrestricted rows remain visible. A version without time evidence or an unknown restriction is labelled as missing information. An empty filtered result differs from missing species or version data.

## Verification

Run `node scripts/check-encounters.ts`, `node scripts/check-atlas-controller.ts`, `node scripts/check-day-night-lighting.ts` and `node scripts/check-terrain-effects.ts` after building. Set `POKECO_LIGHTING_SCREENSHOTS` to a local output directory to save period comparisons. Check exact pixel restoration, zero new terrain requests on toggles, independent layers, emitter visibility, keyboard controls and three-language round trips. A 16.7 ms frame interval remains the mobile target. The existing browser regression ceiling is 40 ms.

This integrates the time controls and encounter work from [PR #135](https://github.com/GarfieldZHU/Pokeco/pull/135) with the clock and compositor from [PR #152](https://github.com/GarfieldZHU/Pokeco/pull/152). Seasonal art, per-game clock simulation and real-time shadow casting remain outside this version.

## Window reflections and diagnostics (#221)

At dusk and night the shared foreground compositor projects the active facade lights down-screen into a cached town stamp. It clips to ordered water polygons plus a faint quarter-cell shore fringe, then subtracts roads and town paths. Canvas and WebGL terrain share this static screen blend. It needs no additional tiles, clock or animation loop. Setting `terrainEffects.water` to false suppresses reflections. Disabling lighting, hiding buildings or supplying an empty light list also removes the corresponding reflections. The Z-A illustration lights its windows after grading, so the cached inset survives period changes.

Open `?debug=overlay#map` for tile levels, label bounds, road picking and compositor diagnostics. Run `node scripts/check-visual-hierarchy.ts --review` after the build to save 1366 and 360 CSS pixel DPR2 comparisons under `target/visual221/current/`. CI measures luminance changes with and without labels, routes and selection.

## Foreground roads on GPU terrain (#225)

WebGL2 shades the terrain below a transparent Canvas foreground. Morning, dusk and night apply a single source-atop tint to the road plane before insets, buildings, lamps and labels. The tint approximates the Canvas stone and sand colors while preserving coverage at road edges. The shader fades both the color and alpha of the sky wash toward transparent black. Day and disabled lighting skip the extra blend.

Run `node scripts/check-gpu-terrain.ts` to compare New Bark, Snowpoint and Undella with buildings shown, hidden and restored. The test requires active GPU terrain, matching cameras and roof hits, and the existing Canvas pixel thresholds. Use `--base=https://garfieldzhu.github.io/Pokeco/` for Pages and `--metal` for supported Apple hardware.
