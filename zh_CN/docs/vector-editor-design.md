# 矢量地图编辑器与增量覆盖设计

[English](../../docs/vector-editor-design.md) | 中文 · [使用手册](vector-editor-guide.md) · [总体设计](design.md) · [建筑控制 API](building-controls.md)

## 1. 目标与边界

Pokéco **矢量地图增量编辑器**（`scripts/vector-editor.ts`）是一款零外部依赖的浏览器可视化编辑器，面向全部 8 张核心地区版本图（`hgss`、`emerald`、`platinum`、`black-white`、`x-y`、`sun-moon`、`sword-shield`、`scarlet-violet`）的非纹理矢量图层：

- **编辑范围**：地点（坐标拖拽、增删、改名）、线路（拐点拖拽、9 种通行方式切换、新增与删除）、建筑图层（摆放、移动、缩放、屋顶配色、可持续扩展的新增建筑类型）以及实时红警式地形与建筑碰撞检测。
- **明确边界**：不涉及烘焙栅格纹理/瓦片（`data/terrain/`），且**绝不直接修改 `data/world/` 下的任何原始数据文件**。

## 2. Rust 三层 Crate 架构与 Wasm 严格隔离

为保证地图数据结构、几何算法和碰撞校验拥有**唯一事实源（Single Source of Truth）**，同时严格守住线上地图首屏 250 KiB 的体积预算，Rust Workspace 拆分为三个职责清晰的 crate：

```mermaid
flowchart TB
  CORE["rust/core (pokeco-core)<br/>共享几何内核、Wasm 线性内存工具、<br/>MapOverrideV1 契约与碰撞引擎"]
  WORLD["rust/world-core (pokeco-world)<br/>线上地图渲染 -> world.wasm (29 KB, 零依赖)<br/>原生编译器 -> build-atlas"]
  EDITOR["rust/editor (pokeco-editor)<br/>编辑器会话引擎 -> pokeco_editor.wasm<br/>仅在启动编辑器时按需加载"]
  UI["TypeScript UI (scripts/vector-editor/)<br/>Canvas 2D 渲染与交互面板"]

  CORE --> WORLD
  CORE --> EDITOR
  EDITOR -->|WebAssembly| UI
```

- **`rust/core`（`pokeco-core`）**：
  - 默认零外部依赖（`geometry.rs`：`point_in_polygon`、`overlaps`、`building_footprint_cells`；`wasm.rs`：Wasm 字节缓冲工具）。
  - 可选 `serde` feature（`override_model.rs`）：权威定义 `MapOverrideV1`、`BuildingTypeDef`、`EditorBuilding`、`PlacementCheckResult`、`terrain_at_cell`、`check_building_placement`、`validate_override` 与 `apply_map_override`。
- **`rust/world-core`（`pokeco-world`）**：
  - 线上地图 `world.wasm` 以 `--no-default-features` 编译（仅依赖无 `serde` 的 `pokeco-core`），**完全不包含任何编辑器代码或 JSON 解析器**。
  - 原生二进制 `build-atlas` 开启 `compiler` feature，用于地图校验与静态编译。
- **`rust/editor`（`pokeco-editor`）**：
  - 独立编译为 `pokeco_editor.wasm`（`cdylib`），**仅在运行 `pnpm run editor` 时加载**。
  - 持有 `EditorSession`（只读底图与建筑基线、增量合并、逐格地形查询、实时红警碰撞引擎）。
- **TypeScript 渲染层（`scripts/vector-editor/editor.ts` + `typescript/editor-wasm.ts`）**：
  - 仅负责 Canvas 2D 视图变换/绘制、鼠标键盘交互与属性表单，所有地图数据计算与校验均委托给 `EditorWasmEngine`。

## 3. 非破坏式增量覆盖工作流

```mermaid
flowchart LR
  A[只读原始数据：data/world/*] --> B[Rust 编辑器 Wasm 引擎 + TS UI]
  C[增量覆盖文件：data/overrides/sheet.override.json] --> B
  B -->|保存 / 导出| C
  A --> D[构建与运行时合并器]
  C --> D
  D --> E[应用覆盖后的 dist/ 发布产物]
  C -->|作者合入 CLI：cargo run -p pokeco-editor --bin apply-override -- --write| A
```

1. **原始数据只读**：编辑器本地服务（`scripts/vector-editor.ts`）仅从 `dist/` 读取矢量底图，**仅向 `data/overrides/<sheetId>.override.json` 写入增量补丁**。
2. **显式开关构建覆盖（`--overrides`）**：默认 `pnpm run build` 不读取本地 `data/overrides/*.override.json`，确保本地构建与 CI 产物一致（且 CI 环境一旦检测到残留覆盖文件会立即报错）。需要预览覆盖效果时显式运行 `node scripts/build-web.ts --overrides`（或 `POKECO_OVERRIDES=1`），构建管线会在生成 `catalog`、`views` 与 `coverage` **之前**通过 `pokeco_editor.wasm` 完成叠加。说明：线路覆盖会校验整数正交网格几何并更新 `regions/<id>.json` 渲染线段，但寻路数据（`routing/*.json`）仍由 `data/world/editions/` 生成。
3. **作者合入源码（唯一 Rust CLI）**：维护者校对完成后，执行 `cargo run --locked -p pokeco-editor --bin apply-override -- <override.json> [--write]` 先做 dry-run 预览，确认无误后再安全合入 `data/world/regional-layouts/<sheetId>.json` 与 `data/world/town-buildings.json`，并运行 `cargo test --locked --workspace` 验收。**当前限制**：线路几何改动会输出人工复核提示，暂不支持自动合入 `data/world/editions/` 或 `data/world/regional-layouts/`。

## 4. 增量覆盖数据契约（`MapOverrideV1`）

唯一权威 Rust 实现位于 `rust/core/src/override_model.rs`（`typescript/map-override.ts` 仅保留 TS 类型接口与 UI 常量，全部校验、合并、地形查询与碰撞计算均由 Rust / `pokeco_editor.wasm` 执行）。遇到未知 `op`、目标 ID 不存在、必填字段缺失或线路 `segmentIndex` 与 `feature` 不匹配时会立即返回错误：

```ts
interface MapOverrideV1 {
  schemaVersion: 1;
  sheetId: string;
  updatedAt?: string;
  buildingTypes?: readonly BuildingTypeDef[]; // 可持续新增的自定义建筑类型
  places?: readonly PlaceOverride[];          // op: 'move' | 'add' | 'remove'
  routes?: readonly RouteOverride[];          // op: 'update' | 'add' | 'remove'（含 mode 与拐点）
  buildings?: readonly BuildingOverride[];    // op: 'add' | 'move' | 'update' | 'remove'
}
```

## 5. 红警式逐格碰撞检测引擎

`pokeco_core::override_model::check_building_placement()` 对候选建筑覆盖的每一个整数格 `[gx, gy]`（`center ± size / 2`）执行三项实时检测：

1. **越界检测（`bounds`）**：拦截超出 `[0, width) × [0, height)` 范围的格子。
2. **已有建筑重叠检测（`building`）**：与同地区其他现存建筑做矩形 AABB 碰撞检测（拖拽自身时通过 `ignoreId` 排除自身）。
3. **地形可建性检测（`terrain`）**：通过共享 `pokeco_core::geometry::point_in_polygon` 与 `terrain_at_cell()` 对格中心 `(gx + 0.5, gy + 0.5)` 解析最顶层地形。默认允许 `land`、`city`、`sand`、`foothill`、`marsh`、`basin`、`forest`，禁止 `ocean`、`deep_sea`、`shallows`、`water`、`lake`、`lagoon`、`cliff`、`mountain`、`snow`、`volcanic`（支持按建筑类型配置 `allowedTerrains` 覆盖，如水上栈桥）。
4. **可随时开关**：顶栏提供 **碰撞检测 ON/OFF** 开关。开启时，非法格子呈半透明红色高亮并阻止落盘；关闭时仍保留绿/红视觉提示，但允许自由摆放特殊地标或水上建筑。
