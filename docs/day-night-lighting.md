# Day–night lighting, local clock and time-aware encounters

English | [中文](../zh_CN/docs/day-night-lighting.md) · [Atlas design](design.md) · [Pokédex ecology](pokedex-ecology.md) · [Tracking issue #125](https://github.com/GarfieldZHU/Pokeco/issues/125)

## 1. Switch and clock

Lighting is an optional component of each atlas instance. Fresh mounts use `day` with `lightingEnabled: false`. The demo exposes **Legend → Day/night lighting** and the same controls in the encounter and Pokédex distribution panels. Selecting a period in the demo enables the effect; the checkbox can be turned off while retaining the selected clock mode. The ecology filter has its own unchecked-by-default switch. A disabled clock or an enabled daytime period preserves the original canvas pixels.

| Period | Local device time | Visual treatment |
| --- | --- | --- |
| `morning` | 04:00–09:59 | Cool morning atmosphere with a gentle warm horizon |
| `day` | 10:00–16:59 | Original palette |
| `dusk` | 17:00–19:59 | Amber twilight and subdued window lights |
| `night` | 20:00–03:59 | Indigo shadows and warm window and landmark lights |

`auto` checks the local device time every 60 seconds and when the document becomes visible. It redraws only if the effective lighting period changes. Manual modes have no timer. Switching is immediate, including under reduced motion. The demo persists `{mode, enabled}` in local storage under `pokeco-map-time`. `?time=night` explicitly enables night, while `?time=night&lighting=0` selects the clock with lighting disabled. SDK mounts have independent state and never read the demo's preference.

## 2. Canvas rendering

```mermaid
flowchart LR
  A[Existing terrain, routes and building geometry] --> B[Optional atmosphere]
  B --> C[Optional emissive windows and beacons]
  C --> D[Existing markers, labels, selection and overlays]
```

The rendering pass in `typescript/map-lighting.ts` uses two screen-space fills. There are zero additional terrain tiles or terrain requests. The existing shared decoded tile cache and minimap base cache remain in use. The mini atlas applies the same palette before drawing its viewport indicator. Underground, underwater, crater and otherworld scenes retain their own lighting.

| Period | Multiply color / opacity | Screen gradient color / opacity |
| --- | --- | --- |
| Morning | `#bfd5ea` / 0.25 | `#ffe1b7` / 0.11 |
| Day | none | none |
| Dusk | `#b18a9d` / 0.46 | `#f8b576` / 0.15 |
| Night | `#3f5291` / 0.83 | `#718cda` / 0.13 |

Window emitters share the exact facade coordinates of the rendered town buildings, including editor overrides, and use the existing building opacity and category visibility. Dusk emits at 56% of night strength. Regional city, station, lighthouse and portal beacons are decorative screen-blended light stamps attached to existing feature IDs. They fade in with regional zoom and give way to building lights where building detail is displayed. Lighthouses use an elongated soft glow. At night the overview adds a diffuse moonlight reflection clipped to the existing coastline, fading away before close-up terrain. The cached procedural halo is 64 × 64 pixels. No image downloads, geometry edits, new hit targets, or simulated geographic lighting data are involved.

## 3. Time-aware ecology

The pinned PokéAPI source provides encounter rows and condition values. At build time the generated location index includes a compact four-bit availability mask per edition and a list of editions with explicit dusk records. Record IDs, ordering, species/variety IDs and original conditions are preserved.

| Map period | Source conditions included |
| --- | --- |
| Morning | `time-morning` |
| Day | `time-day` |
| Dusk | `time-dusk` if that edition has explicit dusk data, otherwise `time-day` |
| Night | `time-night` |
| All four | Records without a time restriction and records with finer time conditions that cannot be resolved to an entire period |

Users can select **Match map time** to filter locations, markers, edition comparisons and encounter records. The filter remains independent of the visual switch. When enabled, source rows are labeled as time-restricted, unrestricted in the source, or having a detailed time condition. The latter is retained for inspection because minute-specific or hour-range conditions need a finer-grained model. Missing source coverage retains its existing distinct empty state. The dawn/dusk presentation is an atlas interpretation and the original game condition values are always included.

Map and distribution links preserve the selected game, variety, encounter method and condition, as well as `time`, `lighting` and `matchTime=1` when applicable. All labels are available in Chinese, English and Japanese.

## 4. Browser SDK and controlled iframe

The API v1.11 capability is `time-of-day.v1`. Check the discovery manifest before using it.

```ts
type TimePeriod = 'morning' | 'day' | 'dusk' | 'night';
type TimeMode = 'auto' | TimePeriod;
type TimeState = { mode: TimeMode; resolved: TimePeriod; enabled: boolean };

const map = await mountAtlas(container, { client, timeOfDay: 'auto', lightingEnabled: false });
map.setLightingEnabled(true);
map.setTimeOfDay('dusk');
const state = map.getTimeOfDay();
map.setLightingEnabled(false);
```

The `timechange` event carries `{mode, resolved, enabled, previousResolved}` when any of the three state fields changes. Controlled iframe hosts can request `getTimeOfDay`, `setTimeOfDay` and `setLightingEnabled` through the same origin-checked protocol and subscribe to `timechange`. Changing the clock does not change the camera, selection, route graph, feature coordinates or layer visibility. Disposing an atlas also disposes its auto clock.

## 5. Regression checks

- `node --test tests/time-of-day.test.ts` verifies exact time boundaries, timer state, instance isolation, source masks and URL context.
- `node scripts/check-atlas-controller.ts` exercises SDK and controlled iframe methods, event payloads and isolation.
- `node scripts/check-day-night-lighting.ts` uses Chromium at 1366 and 360 CSS px, DPR 2. It compares exact canvas pixels for day and disabled modes, four distinct periods, minimap synchronization, unchanged camera/selection, zero terrain refetches, keyboard controls, and unaffected underwater, underground, crater and otherworld scenes. It records mobile pan frame/draw P95 and checks the existing 40 ms HGSS frame gate. It also checks time-restricted HeartGold Route 29 records and map-to-Pokédex links in all three languages.

All checks are part of CI. A local comparison with the original master renderer at `58f7940` matched both canvases pixel-for-pixel in world, regional, town and underwater views at 1366 and 360 CSS px, DPR 2. Local Chromium timing at 360 CSS px, DPR 2 gave 16.8–18.3 ms disabled and 17.2–18.3 ms night P95 frame intervals, with 0.3 ms P95 JavaScript draw time in both modes. The existing 40 ms gate passes; the 16.7 ms target remains a hardware-dependent performance goal. Seasonal effects and physically based dynamic shadows remain separate extensions.
