# Atlas and field Pokédex experience

English | [中文](../zh_CN/docs/atlas-dex-experience.md)

Baseline is the API 1.10 Pages release at `07aa8d9`. The benchmark tasks are to find the right game version, distinguish a reachable place from a diagram, find a Pokémon by name or number, then follow a distribution record out and back. Keep story spoilers, uncertainty and version differences legible throughout. [Release and CI](https://github.com/GarfieldZHU/Pokeco/actions/runs/47636798137)

## Published-flow audit

| Step and viewport | What worked | Improvement |
| --- | --- | --- |
| 1 · World overview, desktop | All nine region labels are legible and town dots stay hidden at world scale. | The directory repeats entries and detail buttons before the user has chosen an edition. Tall layouts leave large strips of ocean around the useful map. Give the canvas intentional framing at each scale and make one directory the starting point. [#63](https://github.com/GarfieldZHU/Pokeco/issues/63) |
| 2 · Hoenn → Route 126 underwater → surface, desktop | The scene has its own legend and two named exits. Surfacing restores the Hoenn overview. | Put the active edition, floor and schematic coverage beside the map title. Show what Dive means at the entrance and put the route condition beside the action. [#63](https://github.com/GarfieldZHU/Pokeco/issues/63) |
| 3 · Charizard distribution → Kanto Route 1 → species link, desktop | The point opens a readable near-view. The return link retains the species, Distribution tab and location. | Before the fix, the map could focus Route 1 while Hoenn stayed selected. The viewport title could also reflect an adjacent inset. Use the focused encounter as the shared context. [#58](https://github.com/GarfieldZHU/Pokeco/issues/58) |
| 4 · Enter Coulant distortion with mainland encounters open, desktop | The independent view and named exit work. | The mainland list takes space from the local exits and can imply an association between unrelated records. Temporarily suspend that panel and restore its state at the surface. [#58](https://github.com/GarfieldZHU/Pokeco/issues/58) |
| 5 · Species, distribution and moves, 360 CSS px | The URL opens the selected species and includes the requested distribution location. The published move table loads. | The search results dominate the first screen even on a deep link. Move the readout forward and make the directory one explicit action away. Put edition, method and precise acquisition type ahead of cross-edition totals in the research flow. [#60](https://github.com/GarfieldZHU/Pokeco/issues/60) · [#61](https://github.com/GarfieldZHU/Pokeco/issues/61) |

This audit used the in-app browser, desktop and 360 CSS pixel layouts, captured visual states, and exercised the actions in the table. Physical-phone interaction, broad screen-reader coverage and frame time on low-end devices remain verification work.

## Map interaction direction

- Keep one short breadcrumb for place, edition and active floor or inset. Put route condition, precision and evidence within reach of the action. Let a user close the explanation without moving the camera or clearing the route filter.
- Use three zoom intents. The world is for choosing a region, regional zoom is for reading transport and destinations, and near-field zoom reveals buildings, exits and terrain. Start with readable orientation and preserve a full keyboard-search path when map labels are decluttered. Keep regional extent and art clipping separate from the navigable bounds.
- A location picked from the Pokédex should synchronize camera, map title, selected region and encounter highlights from a single placement event. Keep geographically registered depth views distinct from independent portals. An independent portal temporarily suspends mainland encounter UI and keeps its own exits visible. Preserve the filters when returning.
- Review the contrast of terrain labels and the side panel at 320, 360 and desktop widths in all three map languages. Keep the encounter dock clear of the overview and zoom controls, reserve room for the HUD and minimap, and validate orientation, route transitions and seam continuity against [the evidence-led cartography plan](evidence-led-cartography.md).

The map caption follows the active place before reporting an adjacent detail sheet. It shows the source edition, current layer or scale, and the schematic or pending evidence status. The region index is the main entry point for regional sheets. The caption opens the applicable source links or returns focus to the current region in the directory. Portrait layouts devote less height to empty ocean while region framing uses viewport-specific padding.

## Pokédex direction

Make the main surface feel like an original field device. The burgundy bevel belongs to the hardware, a dark cyan readout identifies the species, and the light research pages support scanning dense species and move data. The field sequence is selection, a short visual scan, then the species overview. An original chassis and existing project assets support that cadence. The anime provides the interaction reference for identifying a species, displaying an image and reading a short entry aloud. [Anime Pokédex reference](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9dex#In_animation)

- Keep the National number, localized names, types and recognizable species imagery in the first readout. Let Profile, Distribution and Moves keep their different questions. Show exact numbers in tables alongside any radar chart.
- Mobile detail links and selections open the readout first. Provide a clear return to search and preserve filter fields. Search and return actions should put focus where a keyboard user can continue.
- Show the active game edition and documented acquisition context. A gift, an evolution and a wild encounter answer different questions. Compare two editions and carry valid version and form inputs into linked tools. Preserve a separately explained state for a record with no placement or no source. [Encounter data](pokedex-ecology.md)
- The next interaction is an optional local-voice readout of the displayed, version-sourced entry. Keep visible text and stop controls. Respect reduced motion and user-triggered playback. [Narration](https://github.com/GarfieldZHU/Pokeco/issues/64)

## Delivery sequence

| Stage | Acceptance |
| --- | --- |
| First implementation · #58, #60 | Fix selected-region and portal context, add the field device frame, and put the readout first on mobile. Check the round trip, keyboard, URLs, tab state and no overflow at 320, 360 and 1366 CSS px. |
| Navigation and art · #63, #39 | Deliver edition-aware directory, meaningful framing and the HGSS and Hoenn terrain pilots. Verify scene continuity, locale width, search reachability and an unchanged host navigation contract. |
| Research and device interaction · #61, #64 | Edition-aware encounters and moves, side-by-side comparison and optional entry narration. Preserve evidence and edition-specific conditions. Coordinate data gaps through #46 and #50. |

Distribution and moves share the edition and PokéAPI variety context in the entry URL. Research comparisons show a pair of editions, recorded methods, mapped locations and the pinned source. Alolan Meowth in Ultra Sun and Let’s Go, Eevee! exercises the wild-versus-trade distinction. Learnsets use the PokéAPI group associated with each individual game, and an edition with missing records remains visible as a gap.

The field readout can speak the printed Pokédex entry after the player selects its read button. The entry’s source version and language remain visible while the browser uses a matching local device voice. The same button stops reading. Changing the game view, variety, species or interface language cancels the current entry. A short status explains when the device has no matching voice.
