# Vector Map Editor & Incremental Override Design

English | [中文](../zh_CN/docs/vector-editor-design.md) · [User Guide](vector-editor-guide.md) · [Atlas Design](design.md) · [Building Controls](building-controls.md)

## 1. Purpose and scope

Pokéco's **Vector Map Editor** (`scripts/vector-editor.ts`) is a zero-dependency, browser-based visual editor for non-texture vector map layers across all eight core regional sheets (`hgss`, `emerald`, `platinum`, `black-white`, `x-y`, `sun-moon`, `sword-shield`, `scarlet-violet`).

- **In scope**: Places (position, names, additions/removals), routes (waypoints, travel mode switching across all 9 modes, additions/removals), buildings (placement, dimensions, roof color, extensible building type catalog), and real-time Red-Alert-style terrain & building collision checking.
- **Out of scope**: Baked raster terrain textures (`data/terrain/`), shaders, or direct mutation of authored files under `data/world/`.

## 2. Three-crate Rust architecture & Wasm isolation

To guarantee a **single source of truth** for map data structures, geometry math, and buildability rules—while keeping the online world map under its 250 KiB initial-load budget—the Rust workspace is split into three isolated crates:

```mermaid
flowchart TB
  CORE["rust/core (pokeco-core)<br/>Shared geometry, Wasm memory helpers,<br/>MapOverrideV1 & collision rules"]
  WORLD["rust/world-core (pokeco-world)<br/>Online map renderer -> world.wasm (29 KB, zero-dep)<br/>Native compiler -> build-atlas"]
  EDITOR["rust/editor (pokeco-editor)<br/>Editor session engine -> pokeco_editor.wasm<br/>Loaded ONLY when running the editor"]
  UI["TypeScript UI (scripts/vector-editor/)<br/>Canvas 2D rendering & pointer/inspector UI"]

  CORE --> WORLD
  CORE --> EDITOR
  EDITOR -->|WebAssembly| UI
```

- **`rust/core` (`pokeco-core`)**:
  - Zero default dependencies (`geometry.rs`: `point_in_polygon`, `overlaps`, `building_footprint_cells`; `wasm.rs`: linear-memory buffer helpers).
  - Optional `serde` feature (`override_model.rs`): canonical `MapOverrideV1`, `BuildingTypeDef`, `EditorBuilding`, `PlacementCheckResult`, `terrain_at_cell`, `check_building_placement`, `validate_override`, and `apply_map_override`.
- **`rust/world-core` (`pokeco-world`)**:
  - Compiles online `world.wasm` with `--no-default-features` (depends only on `pokeco-core` without `serde`), so **no editor code or JSON parser is ever shipped to online map visitors**.
  - Compiles native `build-atlas` with `compiler` feature for atlas validation and static generation.
- **`rust/editor` (`pokeco-editor`)**:
  - Compiles its own dedicated `pokeco_editor.wasm` (`cdylib`), loaded **only** when launching `pnpm run editor`.
  - Owns the live `EditorSession` (read-only base sheet/towns, incremental override application, terrain lookup, and Red-Alert collision checking).
- **TypeScript UI (`scripts/vector-editor/editor.ts` + `typescript/editor-wasm.ts`)**:
  - Thin Canvas 2D rendering, camera pan/zoom, pointer interactions, and inspector forms delegating all data/collision logic to `EditorWasmEngine`.

## 3. Non-destructive incremental override workflow

```mermaid
flowchart LR
  A[Read-only source: data/world/*] --> B[Rust Editor Wasm Engine + TS UI]
  C[Incremental patch: data/overrides/sheet.override.json] --> B
  B -->|Save / Export| C
  A --> D[Build / Runtime Merger]
  C --> D
  D --> E[Published dist/ with overrides applied]
  C -->|Maintainer CLI: cargo run -p pokeco-editor --bin apply-override -- --write| A
```

1. **Read-only source guarantee**: `scripts/vector-editor.ts` reads compiled vector layers from `dist/` and **only writes** to `data/overrides/<sheetId>.override.json`. Source files under `data/world/` are never touched by the UI.
2. **Explicit build-time override (`--overrides`)**: Plain `pnpm run build` never reads local `data/overrides/*.override.json`, keeping local and CI outputs reproducible (and CI fails fast if any override file is present). Passing `node scripts/build-web.ts --overrides` (or `POKECO_OVERRIDES=1`) applies overrides via `pokeco_editor.wasm` **before** catalog, views, and coverage generation. Note: route overrides validate orthogonal integer cell geometry and update rendered `regions/<id>.json` segments, while pathfinding (`routing/*.json`) remains generated from `data/world/editions/`.
3. **Maintainer merge-back (single Rust CLI)**: Once verified, `cargo run --locked -p pokeco-editor --bin apply-override -- <file> [--write]` previews (dry-run by default) or merges place node moves and building records back into `data/world/regional-layouts/<sheetId>.json` and `data/world/town-buildings.json`, ready for `cargo test --locked --workspace`. **Current limitation**: route edits are emitted as manual review notes and are not yet auto-merged into `data/world/editions/` or `data/world/regional-layouts/`.

## 4. Override data contract (`MapOverrideV1`)

Single canonical Rust implementation in `rust/core/src/override_model.rs` (`typescript/map-override.ts` contains only TypeScript type interfaces and UI constants; all validation, merging, terrain lookup, and collision checks execute in Rust / `pokeco_editor.wasm`). Unknown `op` values, missing target IDs, missing required fields, or mismatched route `segmentIndex` values fail fast with explicit errors:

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

## 5. Red-Alert-style footprint collision engine

`pokeco_core::override_model::check_building_placement()` evaluates every integer cell `[gx, gy]` covered by a candidate building's footprint (`center ± size / 2`):

1. **Bounds check (`bounds`)**: Rejects cells outside `[0, width) × [0, height)`.
2. **Existing building overlap (`building`)**: Checks AABB intersection against every other building on the same sheet (excluding the building being dragged via `ignoreId`).
3. **Terrain buildability (`terrain`)**: Resolves the topmost polygon at `(gx + 0.5, gy + 0.5)` via `terrain_at_cell()` using the shared `pokeco_core::geometry::point_in_polygon`. By default, `DEFAULT_BUILDABLE_TERRAINS` allows `land`, `city`, `sand`, `foothill`, `marsh`, `basin`, and `forest`, while blocking `ocean`, `deep_sea`, `shallows`, `water`, `lake`, `lagoon`, `cliff`, `mountain`, `snow`, and `volcanic` (customizable per `BuildingTypeDef.allowedTerrains`).
4. **Toggleable enforcement**: The UI provides a live **Collision Check ON/OFF** toggle (`enabled`). When ON, blocked footprints display per-cell red highlights and cannot be committed; when OFF, the per-cell preview remains visible as guidance while allowing free placement.
