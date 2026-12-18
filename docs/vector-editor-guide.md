# Vector Map Editor User Guide

English | [中文](../zh_CN/docs/vector-editor-guide.md) · [Architecture & Data Design](vector-editor-design.md) · [Overrides Directory](../data/overrides/README.md)

The Pokéco **Vector Map Editor** lets you visually edit non-texture vector layers—places, orthogonal routes, buildings, and custom building types—across all eight core regional sheets (`hgss`, `emerald`, `platinum`, `black-white`, `x-y`, `sun-moon`, `sword-shield`, `scarlet-violet`).

All geometry rules, Red-Alert-style footprint collision checks, and incremental override merges run in the dedicated **`pokeco_editor.wasm`** Rust engine. Source files under `data/world/` are **never modified** by the editor.

---

## 1. Command Cheatsheet

| Task | Command | Notes |
| --- | --- | --- |
| **Launch editor UI** | `pnpm run editor` | Auto-builds `dist/` if missing, compiles incremental `pokeco_editor.wasm`, opens <http://127.0.0.1:4182/> |
| **Build & preview with overrides** | `pnpm run editor:preview` | Runs `build-web.ts --overrides` and starts the local preview server at <http://127.0.0.1:4173/> |
| **Validate saved overrides** | `pnpm run editor:check` | Validates every `data/overrides/*.override.json` via the Rust Wasm engine |
| **List / export override JSON** | `pnpm run editor:export` / `pnpm run editor:export -- hgss ./hgss.override.json` | Lists saved overrides, or validates & exports a normalized standalone JSON file |
| **Preview maintainer merge** | `pnpm run editor:merge -- hgss` | Dry-run preview via native Rust `apply-override` CLI (no files written) |
| **Merge into `data/world/`** | `pnpm run editor:merge -- hgss --write` | Promotes verified place & building overrides into `data/world/` |

> **Custom port**: `pnpm run editor -- --port 4200`

---

## 2. End-to-End Workflow

```mermaid
flowchart LR
  A["1. Edit<br/>pnpm run editor"] -->|Save to data/overrides/| B["2. Validate<br/>pnpm run editor:check"]
  B --> C["3. Preview in Demo<br/>pnpm run editor:preview"]
  C -->|Share / Backup| D["Export JSON<br/>pnpm run editor:export -- hgss"]
  C -->|Maintainer Promote| E["Merge to data/world/<br/>pnpm run editor:merge -- hgss --write"]
```

---

## 3. Canvas Controls & Editing Tools

### Navigation
- **Zoom**: Mouse wheel (zooms around cursor; a 1-cell grid appears automatically at close zoom).
- **Pan**: Drag empty canvas space with left mouse button, or right-drag anywhere.
- **Cancel in-progress route**: Press `Esc`.

### Tools

| Tool | How to use | Notes |
| --- | --- | --- |
| **Select / Drag (`选择 / 拖拽`)** | Click any place, route (or its white waypoint handles), or building; drag directly to reposition | Right sidebar displays live editable properties |
| **Add Place (`+ 地点`)** | Left-click any grid cell | Edit localized names (`zh` / `en`) and exact integer cell `[x, y]` in the sidebar |
| **Add Route (`+ 线路`)** | Left-click sequential waypoints; **double-click** or **right-click** to finish | Diagonal clicks automatically insert an orthogonal corner to satisfy `pokeco-world` grid rules; switch among all 9 travel modes (`walk`, `surf`, `cave`, `rail`, `ferry`, `trail`, `bike`, `cable_car`, `portal`) in the sidebar |
| **Place Building (`+ 建筑`)** | Pick a type from **建筑类型库（可扩展）** (or click **`+ 新类型`** to register a custom building type), then click on the canvas | Live Red-Alert-style per-cell footprint preview highlights buildable cells **green** and blocked cells **red** |

### Red-Alert-Style Collision Check
- **ON (default)**: Prevents placing or resizing buildings over sheet boundaries (`bounds`), existing buildings (`building`), or unbuildable terrain (`ocean`, `deep_sea`, `shallows`, `water`, `lake`, `lagoon`, `cliff`, `mountain`, `snow`, `volcanic`).
- **OFF**: Keeps the green/red visual grid as guidance while allowing free placement (for example, over-water piers or special landmarks).
- **Custom building types**: New types created with **`+ 新类型`** are saved inside `buildingTypes` in your `<sheetId>.override.json` and can optionally specify custom `allowedTerrains` in JSON.

---

## 4. Saving, Exporting, Importing & Previewing

1. **Save to `data/overrides/`**: Click **保存到 overrides** in the top bar. This writes `data/overrides/<sheetId>.override.json` (gitignored by default so scratch edits never pollute `git status`).
2. **Export / Import in UI or CLI**:
   - In the browser UI, click **导出 JSON** to download `<sheetId>.override.json` or **导入 JSON** to load an existing file.
   - From the terminal, run `pnpm run editor:export -- hgss ./hgss.override.json` to validate and export a clean JSON file, or `node scripts/editor-cli.ts import ./hgss.override.json` to import one into `data/overrides/`.
3. **Preview in Pokéco Demo**:
   ```bash
   pnpm run editor:preview
   ```
   Open <http://127.0.0.1:4173/> to inspect your overridden places, routes, and buildings live in the full atlas.
   - Plain `pnpm run build` **ignores** local `data/overrides/*.override.json` so local builds match CI.
   - In CI (`CI=true`), any stray `*.override.json` under `data/overrides/` fails the build fast.

---

## 5. Maintainer Workflow: Promoting Overrides into `data/world/`

Once an override has been validated and previewed:

```bash
# 1. Validate all saved overrides via Rust Wasm
pnpm run editor:check

# 2. Preview exact changes to data/world/ (dry-run, no disk writes)
pnpm run editor:merge -- hgss

# 3. Merge place & building edits into data/world/
pnpm run editor:merge -- hgss --write

# 4. Run full Rust workspace tests to verify all atlas contracts
cargo test --locked --workspace
```

### Known Scope & Limitations
- **Route overrides**: Validate orthogonal integer cell geometry and update rendered `regions/<id>.json` segments during `editor:preview`, while pathfinding (`routing/*.json`) remains compiled from `data/world/editions/`. When running `editor:merge`, route edits are printed as manual review notes rather than auto-merged into `data/world/editions/` or `data/world/regional-layouts/`.
- **Raster terrain textures**: This editor focuses strictly on non-texture vector layers; baked WebP terrain tiles are managed via `scripts/sync-terrain.ts` (see [Terrain Asset Management](terrain-assets.md)).
