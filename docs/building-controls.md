# Building layer API design

English | [中文](../zh_CN/docs/building-controls.md) · [API reference](api.md) · [Exterior rollout](town-buildings.md)

## Available layer switch

Check the current view first. This example toggles the layer. Pass `false` to hide it or `true` to show it.

```js
const layer = map.listLayers().find(item => item.id === 'buildings');
if (layer) map.setLayerVisibility('buildings', !layer.visible);
```

Each map remembers visibility per view. Sync controls with `map.on('layerchange', …)`. A controlled iframe accepts `frame.request('setLayerVisibility', 'buildings', false)`. Disable the control when the layer is absent. Zoom thresholds still apply.

## Capability building-controls.v1

Check `manifest.capabilities.includes('building-controls.v1')` before calling the methods below. Existing `town-buildings.v1` indicates support for town exteriors. These methods are available on the map controller and as matching controlled iframe commands.

```ts
type BuildingKey = { sheetId: string; ref: FeatureRef };
type ExteriorStyle = { assetId?: string; roofColor?: string };
type Exterior = BuildingKey & {
  category: string; names: AtlasNames; center: Point; size: Point;
  entrances: readonly Point[]; style?: ExteriorStyle; visible?: boolean;
};
type BuildingChange =
  | { op: 'patch'; key: BuildingKey; changes: Partial<Omit<Exterior, keyof BuildingKey>> }
  | { op: 'add'; building: Exterior }
  | { op: 'remove' | 'reset'; key: BuildingKey };

interface BuildingControls {
  listBuildingCategories(): readonly { id: string; names: AtlasNames; visible: boolean }[];
  setBuildingCategoryVisibility(id: string, visible: boolean): void;
  listBuildings(sheetId: string): readonly Exterior[];
  updateBuildings(changes: readonly BuildingChange[]): void;
}
```

### Categories and visibility

Classify each building by function independently of its artwork. Sprout Tower belongs to `tower` even while using lab artwork. Build checkboxes from the localized names returned by `listBuildingCategories()` and store preferences by stable ID.

| Category IDs | Uses |
| --- | --- |
| `house`, `lab`, `center`, `shop`, `gym` | Residence, laboratory, Pokémon Center, shop, Gym |
| `department-store`, `tower`, `cemetery` | Department store, tower (including Burned Tower), cemetery |
| `gate`, `station`, `cave-entrance`, `other` | Gatehouse, station, cave exterior, other or unverified |

Each building has one primary category. Category switches default to on per view and survive turning the whole layer off. Drawing requires the layer, category, individual preference and zoom threshold to allow it. Hide shadows, dedicated labels and hit targets together. Independent places, routes and cave transfers remain available. Clear selection when the last visible placement disappears.

The registered `cave-entrance` asset supports the two Mt. Moon Square mouths. The shop and the entrances can be queried, edited and toggled by category, with the same exterior zoom threshold.

### Customize and restore

`listBuildings(sheetId)` returns records with overrides applied, including hidden entries. The individual `visible` preference defaults to true. Identify buildings by sheet ID and feature reference. Built-ins use `pokeco`. Additions use a separate host namespace. Unregistered schematic roofs support only the layer switch.

- `patch` merges fields and individual style properties, replacing arrays in full. Use absolute sheet cells for centers, cell counts for sizes and offsets from the center for entrances. Positive axes point right and down. Move entrances, shadows, labels and hit bounds together. Use registered asset IDs and `#RRGGBB` roof colors.
- `add` requires a complete record. `remove` deletes host additions only. Hide a built-in with `visible: false`. Use `reset` to clear all overrides for one built-in. Overrides belong to one map instance and apply across world, regional and registered detail views. Hosts handle persistence and replay.
- Validate each batch before applying it. Duplicate keys, unknown targets or categories, invalid assets, out-of-bounds footprints and invalid dimensions raise `AtlasError('INVALID_ARGUMENT')` without changing any record. Refresh hit testing and keyboard navigation on success. Each effective category or record change emits one `buildingchange` per call so hosts can reread state. Source atlas queries and routing stay unchanged.

```js
if (manifest.capabilities.includes('building-controls.v1')) {
  await map.setView({ kind: 'region', sheetId: 'hgss' });
  map.setLayerVisibility('buildings', true);
  map.setBuildingCategoryVisibility('house', false);
  const key = { sheetId: 'hgss', ref: { namespace: 'pokeco', id: 'johto/elm-lab' } };
  map.updateBuildings([{ op: 'patch', key, changes: { style: { roofColor: '#3276A8' } } }]);
  // Run the next two lines when the user chooses Restore defaults.
  map.updateBuildings([{ op: 'reset', key }]);
  map.setBuildingCategoryVisibility('house', true);
}
```

## Acceptance

Check layer and category preferences in world, regional and scene views. Hide houses and cycle the master switch. Houses must stay hidden. Verify moves, removal, reset, invalid batch rollback and isolation between two maps. Inspect previews, detail tiles and vector fallback for residual artwork. Filtering and recoloring must reuse terrain. Check vegetation overlap when moving beyond the original clearance.

## Landmark artwork

Use a registered design ID in `style.assetId`, for example `johto/bell-tower`, `johto/slowpoke-well` or `kanto/celadon-department-store`. Earlier Kanto maps can request `kanto/pokemon-tower`. Changing the drawing preserves category, footprint and entrance coordinates.
