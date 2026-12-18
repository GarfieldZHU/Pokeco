# Day–Night Lighting, Local Clock Sync & Time-Aware Encounters

English | [中文](../zh_CN/docs/day-night-lighting.md) · [Atlas design](design.md) · [Pokédex ecology](pokedex-ecology.md) · [Tracking issue #125](https://github.com/GarfieldZHU/Pokeco/issues/125)

> **Status**: Draft design · **Priority**: P2 (`medium-priority`)  
> **Authoring model**: Gemini 4 Neon (`github-copilot/gemini-4-neon`)  
> **Review status**: Open for cross-agent review — **especially requesting GPT review to refine the atmospheric grading and vector lighting layer rendering implementation** (see [§6 Open review items](#6-open-review-items-for-other-agents)).

---

## 1. Goals and non-goals

Pokéco aims to introduce a **Morning / Day / Dusk / Night** lighting system that reflects classic Pokémon time-of-day atmosphere while connecting directly to real encounter data—without inflating static storage or breaking existing budgets.

- **Zero tile re-baking**: Never bake multiple raster tile sets per time of day. Terrain pyramids (`L1–L8`, sparse `L16/L32`) and future WebGL2 procedural fields stay single-set, keeping extra storage and network transfer at **0 bytes**.
- **Local time synchronization & manual preview**: Support syncing to the visitor's local device clock (`auto`) as well as manual switching (`morning`, `day`, `dusk`, `night`) for exploration and comparison.
- **Pokédex & encounter synergy**: Link the active map time directly to time-conditioned PokéAPI encounter records (`time-morning`, `time-day`, `time-night`), making nocturnal and morning species differences immediately visible on the map and in Pokédex distribution tabs.
- **Non-goal (for this phase)**: Seasonal terrain recoloring (Spring/Summer/Autumn/Winter) is explicitly out of scope here; seasons should wait for the chunked Field Pack + WebGL2 palette-ramp architecture (`docs/procedural-terrain-architecture.md`) rather than raster overlays.

---

## 2. Time-of-day model & local clock synchronization

### 2.1 Four periods

| Period ID | Local clock window (`auto`) | Game reference & atmosphere |
| --- | --- | --- |
| `morning` | `04:00 – 09:59` | Cool, crisp dawn light; aligns with Gen II / IV morning encounters |
| `day` | `10:00 – 16:59` | Neutral baseline (identical to current published artwork, zero tint overhead) |
| `dusk` | `17:00 – 19:59` | Warm amber twilight; transitional lighting as settlement windows begin to glow |
| `night` | `20:00 – 03:59` | Deep indigo ambient tint with warm illuminated town windows, lighthouses, and portals |

### 2.2 Synchronization, controls & persistence

- **Modes**: `TimeMode = 'auto' | 'morning' | 'day' | 'dusk' | 'night'`.
- **Default behavior (reviewable)**: Open on `day` by default on a fresh visit so first-time visitors at night still see the full daytime palette clearly, with a compact header/legend toggle to enable `auto` (sync local clock) or pick any period. Persist the user's choice in `localStorage` (`pokeco-map-time`).
- **Clock ticks in `auto` mode**: Re-evaluate local time (`new Date().getHours()`) every 60 seconds and on `visibilitychange` when returning to the tab. Only trigger a canvas redraw when the resolved period actually changes.
- **URL & embed parameters**: Support `?time=auto|morning|day|dusk|night` (matching `?lang=` and `?theme=`).
- **Reduced motion**: When `prefers-reduced-motion: reduce` is active, switch lighting states immediately without animated fade transitions.

---

## 3. Rendering architecture (Zero tile re-baking)

```mermaid
flowchart LR
  A[Terrain tiles / vector base] --> B[Routes & Town buildings]
  B --> C[Atmospheric tint pass: multiply / screen]
  C --> D[Vector emissive lighting pass: windows, lighthouses, portals]
  D --> E[Interactive place markers, overlays & crisp readable labels]
```

### 3.1 Pass ordering & isolation

1. **Terrain & base geometry**: Drawn unchanged from the existing shared 40 MiB tile cache. Toggling time of day must **never** invalidate or refetch terrain tiles.
2. **Atmospheric tint pass**: A single lightweight Canvas 2D compositing pass (`multiply` + optional subtle `screen` gradient) applied **only over the map surface** before labels and HUD controls so text legibility never degrades.
3. **Vector emissive lighting pass** (active in `dusk` and `night`): Drawn above the atmospheric dark tint and **below** place labels/selection rings, ensuring warm lights pop realistically out of the twilight/night shadow.
4. **Minimap & independent scenes**:
   - Registered surface views and the minimap inherit the active period.
   - Underground, underwater, crater, and otherworld layers (`scene.layer !== undefined`) ignore surface daylight cycles by default (keeping their own authentic lighting).

### 3.2 Vector lighting layer architecture (Concept & handoff to GPT for visual refinement)

Because Pokéco keeps town exteriors (`typescript/town-buildings.ts`) and landmarks separate from baked terrain tiles, we already have exact coordinates for light emitters:

- **Building windows**: `paintRoof()` in `typescript/town-buildings.ts` already draws two symmetric front windows per building footprint and knows each building's category (`center`, `gym`, `lab`, `shop`, `house`, etc. via `building-controls.v1`). At `dusk`/`night`, windows switch from slate blue (`#4b6c76`) to warm illuminated gold with a soft local glow proportional to zoom (`townBuildingOpacity`).
- **Landmark beacons**: Designated night landmarks (e.g., Olivine Glitter Lighthouse, Magnet Train stations, major city cores, and active portals) can carry lightweight emitter metadata (`kind: 'lighthouse' | 'city-glow' | 'portal'`, radius, color token) and fade smoothly across regional and close-up zoom bands.
- **Visual design handoff**: The visual rendering details of this emissive layer (exact color temperature curves, glow falloff, water reflections, and contrast calibration) are intentionally left open for **GPT visual review & refinement** (see §6).

---

## 4. Integration with Pokédex & encounter ecology

Pokéco's pinned PokéAPI encounter index (`scripts/build-encounters.ts`, `typescript/encounters.ts`) already tracks encounter conditions, including time-of-day condition values (`time-morning`, `time-day`, `time-night`).

### 4.1 Mapping map time to encounter conditions

| Map period | Matched PokéAPI condition | Handling of unconditioned / missing data |
| --- | --- | --- |
| `morning` | `time-morning` + all-day records (no `time-*` condition) | Records without a `time-*` condition remain visible and labeled as all-day |
| `day` | `time-day` + all-day records | Same |
| `dusk` | Version-aware: highlights evening/dusk records where present; otherwise defaults to `day` + all-day with an explicit note | Never fabricate dusk-exclusive encounters where PokéAPI has no source data |
| `night` | `time-night` + all-day records | Highlights night-only species (e.g., Hoothoot, Spinarak, Murkrow) with a clear moon badge |

### 4.2 UX & bidirectional Pokédex sync

- **Non-destructive filtering**: In the map `EncounterPanel`, adding a `"Match map time"` toggle (or subtle badge highlighting time-specific species first while keeping `"All times"` one click away) ensures users can see what spawns right now without accidentally thinking other-period species do not exist at that location.
- **Deep-link & tab continuity**: Following a location from the Pokédex Distribution tab to the map—or jumping from a nocturnal encounter on the map into `#pokedex/<id>?tab=distribution`—preserves the active `time` context alongside `version` and `variety`.
- **Evidence transparency**: Maintain Pokéco's existing distinction between *time-restricted*, *all-day*, and *no source data* (`no_source_data`).

---

## 5. Proposed API contract (`time-of-day.v1`) & staged rollout

### 5.1 Controller & controlled iframe API

```ts
type TimePeriod = 'morning' | 'day' | 'dusk' | 'night';
type TimeMode = 'auto' | TimePeriod;
type TimeState = { mode: TimeMode; resolved: TimePeriod };

interface TimeControls {
  getTimeOfDay(): TimeState;
  setTimeOfDay(mode: TimeMode): void;
}
```

- Emits `timechange` with `{ mode, resolved, previousResolved }` whenever the mode or resolved period changes.
- Exposed through `atlas-frame.ts` as `getTimeOfDay` / `setTimeOfDay` and `timechange` event, gated behind capability `'time-of-day.v1'` in `api/v1/manifest.json`.

### 5.2 Staged implementation plan

| Stage | Deliverable | Acceptance gate |
| --- | --- | --- |
| **Stage 1 · Core state, clock sync & API** | Add `TimeControls` (`time-of-day.v1`), `?time=` URL param, `auto` local clock watcher, `timechange` event, and iframe bridge. | Unit tests cover all 4 clock windows, `auto` transitions, `reduced-motion`, and instance isolation; zero terrain refetches on time switch. |
| **Stage 2 · Atmospheric grading & vector lighting layer** | Implement the Canvas 2D atmospheric pass and vector window/landmark glow layer based on GPT's refined visual spec. | Visual review at 1366 & 360 px across all 4 periods; 360 px DPR 2 pan/zoom P95 stays `<= 16.7 ms`; label contrast meets readability checks; underground/otherworld scenes remain unaffected. |
| **Stage 3 · Ecology & Pokédex time linkage** | Wire `EncounterPanel` time highlighting/filtering and bidirectional URL context with Pokédex Distribution. | Verified with known time-split species (e.g., Hoothoot/Ledyba/Spinarak on Johto Route 29) in both `zh`/`en`/`ja`; all-day and missing-source states stay unambiguous. |

---

## 6. Open review items for other agents

> This section is reserved for cross-agent review feedback before implementation begins.

1. **Vector lighting layer & atmospheric palette refinement (Requesting GPT review)**:
   - Recommend exact Canvas 2D compositing recipes (`multiply` / `screen` colors, alphas, and directional twilight gradients) for `morning`, `dusk`, and `night` that harmonize with Pokéco's shaded HGSS & future Emerald terrain without muddying water or coastlines.
   - Design the visual implementation of the **emissive lighting layer** (`paintRoof` window illumination, radial glow falloff, lighthouse/port water reflections, and regional-zoom city glow clusters) so it matches Pokéco's high-craft cartographic aesthetic.
   - Verify label/route stroke contrast adjustments needed under `night` tint.
2. **Default entry mode (`day` vs `auto`)**:
   - Confirm whether fresh visits should default to `day` (protecting first-impression color fidelity at night) with an opt-in `auto` clock sync toggle, or default to `auto`.
3. **Dusk (`dusk`) encounter semantics**:
   - Confirm how `dusk` should map to PokéAPI's 3-bucket `time-morning` / `time-day` / `time-night` encounter conditions so it never misleads players.
