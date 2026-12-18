# Vector Map Editor User Guide

English | [中文](../zh_CN/docs/vector-editor-guide.md) · [Architecture & Data Design](vector-editor-design.md)

## 1. Launch the editor

Build the static atlas once (if `dist/` is not yet present), then start the local editor (which automatically compiles and loads the dedicated `pokeco_editor.wasm` Rust engine on demand):

```bash
pnpm run build
pnpm run editor
```

Open <http://127.0.0.1:4182/> in your browser. You can also pass a custom port:

```bash
node scripts/vector-editor.ts --port 4200
```

## 2. Basic navigation & tools

- **Zoom**: Mouse wheel (zooms around cursor; cell grid appears automatically at close zoom).
- **Pan**: Drag empty canvas area or right-drag anywhere.
- **Select / Drag (`选择 / 拖拽`)**:
  - Click any **place**, **route** (or its white waypoint handles), or **building** to inspect and edit its properties in the right-hand sidebar.
  - Drag places, route waypoints, or buildings directly on the canvas.
- **Add Place (`+ 地点`)**: Click any grid cell to create a new custom place, then rename or adjust its coordinates in the sidebar.
- **Add Route (`+ 线路`)**: Left-click sequential waypoints on the grid; **double-click** or **right-click** to finish, or press `Esc` to cancel. Select the route afterward to switch its travel mode (`walk`, `surf`, `cave`, `rail`, `ferry`, `trail`, `bike`, `cable_car`, `portal`).
- **Place Building (`+ 建筑`)**:
  - Pick a type from **建筑类型库（可扩展）**, or click **`+ 新类型`** to define a brand-new building type (ID, localized names, default size, roof color).
  - Move the cursor over the map to see the **Red-Alert-style per-cell footprint preview**:
    - **Green cells**: buildable land, no overlap.
    - **Red cells**: blocked by water, mountains/cliffs, sheet edge, or an existing building.
  - Toggle **碰撞检测** in the top bar ON to enforce buildability rules, or OFF to place freely (e.g., over-water piers).

## 3. Saving, exporting & applying overrides

- **Save to `data/overrides/`**: Click **保存到 overrides** to write `data/overrides/<sheetId>.override.json`. Source files under `data/world/` are **never** modified.
- **Export / Import JSON**: Use **导出 JSON** to share an override file or keep multiple drafts, and **导入 JSON** to reload one into the editor.
- **Run with overrides**: With `data/overrides/<sheetId>.override.json` in place, run `node scripts/build-web.ts --overrides && pnpm run preview` to preview your vector overrides live in the Pokéco Demo (plain `pnpm run build` ignores local overrides to keep builds reproducible).

## 4. Maintainer workflow: merging verified overrides into `data/world/`

When you (as maintainer) want to promote a verified override into canonical source data:

```bash
# 1. Preview changes without touching data/world/
cargo run --locked -p pokeco-editor --bin apply-override -- data/overrides/hgss.override.json

# 2. Apply place & building edits to data/world/
cargo run --locked -p pokeco-editor --bin apply-override -- data/overrides/hgss.override.json --write

# 3. Validate with the full Rust workspace tests
cargo test --locked --workspace
```

Note: Route geometry edits are listed as manual review notes and are not auto-merged into `data/world/editions/` or `data/world/regional-layouts/`.
