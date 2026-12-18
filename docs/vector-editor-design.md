# Vector Map Editor & Incremental Override Design

English | [中文](../zh_CN/docs/vector-editor-design.md) · [User Guide](vector-editor-guide.md) · [Atlas Design](design.md) · [Building Controls](building-controls.md)

## 1. Purpose and scope

Pokéco's **Vector Map Editor** (`scripts/vector-editor.ts`) is a zero-dependency, browser-based visual editor for non-texture vector map layers across all eight core regional sheets (`hgss`, `emerald`, `platinum`, `black-white`, `x-y`, `sun-moon`, `sword-shield`, `scarlet-violet`).

- **In scope**: Places (position, names, additions/removals), routes (waypoints, travel mode switching across all 9 modes, additions/removals), buildings (placement, dimensions, roof color, extensible building type catalog), and real-time Red-Alert-style terrain & building collision checking.
- **Out of scope**: Baked raster terrain textures (`data/terrain/`), shaders, or direct mutation of authored files under `data/world/`.

## 2. Non-destructive incremental override architecture

```mermaid
flowchart LR
  A[Read-only source: data/world/*] --> B[Vector Editor UI]
  C[Incremental patch: data/overrides/sheet.override.json] --> B
  B -->|Save / Export| C
  A --> D[Build / Runtime Merger: applyMapOverride]
  C --> D
  D --> E[Published dist/ with overrides applied]
  C -->|Maintainer CLI: apply-map-override.ts --write| A
```

1. **Read-only source guarantee**: The editor server (`scripts/vector-editor.ts`) reads compiled vector layers from `dist/` and **only writes** to `data/overrides/<sheetId>.override.json`. Source files under `data/world/` are never touched by the UI.
2. **Runtime / build-time override**: Placing `<sheetId>.override.json` under `data/overrides/` causes `scripts/build-atlas-api.ts` to apply the incremental patch cleanly in memory via `applyMapOverride()` (`typescript/map-override.ts`) during static site builds—without editing built-in source files.
3. **Maintainer merge-back**: Once an author verifies an override file visually and functionally, `node scripts/apply-map-override.ts <file> [--write]` previews (dry-run by default) or merges place positions and building records back into `data/world/regional-layouts/<sheetId>.json` and `data/world/town-buildings.json`, ready for `cargo test --locked -p pokeco-world`.

## 3. Override data contract (`MapOverrideV1`)

Defined in `typescript/map-override.ts`:

```ts
interface MapOverrideV1 {
  schemaVersion: 1;
  sheetId: string;
  updatedAt?: string;
  buildingTypes?: readonly BuildingTypeDef[]; // Extensible custom building catalog
  places?: readonly PlaceOverride[];          // op: 'move' | 'add' | 'remove'
  routes?: readonly RouteOverride[];          // op: 'update' | 'add' | 'remove' (mode + waypoints)
  buildings?: readonly BuildingOverride[];    // op: 'add' | 'move' | 'update' | 'remove'
}
```

### Extensible building types (`BuildingTypeDef`)

In addition to the 12 built-in building categories (`house`, `lab`, `center`, `shop`, `gym`, `department-store`, `tower`, `station`, `gate`, `cave-entrance`, `cemetery`, `other`), any override file or UI session can declare new types on the fly:

```ts
interface BuildingTypeDef {
  id: string;                      // e.g. 'marina', 'gym-water', 'lighthouse'
  names: AtlasNames;               // localized zh / en (/ optional ja)
  defaultSize: [number, number];   // footprint width × height in cells
  defaultColor: string;            // #RRGGBB roof color
  roofKind?: RoofKind;             // roof silhouette template
  allowedTerrains?: readonly string[]; // optional per-type terrain allowlist
}
```

## 4. Red-Alert-style footprint collision engine

`checkBuildingPlacement()` (`typescript/map-override.ts`) evaluates every integer cell `[gx, gy]` covered by a candidate building's footprint (`center ± size / 2`):

1. **Bounds check (`bounds`)**: Rejects cells outside `[0, width) × [0, height)`.
2. **Existing building overlap (`building`)**: Checks AABB intersection against every other building on the same sheet (excluding the building being dragged via `ignoreId`).
3. **Terrain buildability (`terrain`)**: Resolves the topmost polygon at `(gx + 0.5, gy + 0.5)` via `terrainAtCell()`. By default, `DEFAULT_BUILDABLE_TERRAINS` allows `land`, `city`, `sand`, `foothill`, `marsh`, `basin`, and `forest`, while blocking `ocean`, `deep_sea`, `shallows`, `water`, `lake`, `lagoon`, `cliff`, `mountain`, `snow`, and `volcanic` (customizable per `BuildingTypeDef.allowedTerrains`).
4. **Toggleable enforcement**: The UI provides a live **Collision Check ON/OFF** toggle (`options.enabled`). When ON, blocked footprints display per-cell red highlights and cannot be committed; when OFF, the per-cell preview remains visible as guidance while allowing free placement (e.g., over-water piers or special landmarks).
