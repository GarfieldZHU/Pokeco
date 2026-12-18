# 矢量地图编辑器与增量覆盖设计

[English](../../docs/vector-editor-design.md) | 中文 · [使用手册](vector-editor-guide.md) · [总体设计](design.md) · [建筑控制 API](building-controls.md)

## 1. 目标与边界

Pokéco **矢量地图增量编辑器**（`scripts/vector-editor.ts`）是一款零外部依赖的浏览器可视化编辑器，面向全部 8 张核心地区版本图（`hgss`、`emerald`、`platinum`、`black-white`、`x-y`、`sun-moon`、`sword-shield`、`scarlet-violet`）的非纹理矢量图层：

- **编辑范围**：地点（坐标拖拽、增删、改名）、线路（拐点拖拽、9 种通行方式切换、新增与删除）、建筑图层（摆放、移动、缩放、屋顶配色、可持续扩展的新增建筑类型）以及实时红警式地形与建筑碰撞检测。
- **明确边界**：不涉及烘焙栅格纹理/瓦片（`data/terrain/`），且**绝不直接修改 `data/world/` 下的任何原始数据文件**。

## 2. 非破坏式增量覆盖架构

```mermaid
flowchart LR
  A[只读原始数据：data/world/*] --> B[矢量编辑器 UI]
  C[增量覆盖文件：data/overrides/sheet.override.json] --> B
  B -->|保存 / 导出| C
  A --> D[构建与运行时合并器：applyMapOverride]
  C --> D
  D --> E[应用覆盖后的 dist/ 发布产物]
  C -->|作者合入 CLI：apply-map-override.ts --write| A
```

1. **原始数据只读**：编辑器本地服务（`scripts/vector-editor.ts`）仅从 `dist/` 读取矢量底图，**仅向 `data/overrides/<sheetId>.override.json` 写入增量补丁**。
2. **运行时 / 构建期自动覆盖**：将 `<sheetId>.override.json` 放入 `data/overrides/` 后，`scripts/build-atlas-api.ts` 会在构建阶段自动通过 `applyMapOverride()`（`typescript/map-override.ts`）在内存中叠加覆盖内置数据，零改动原始源码即可生效。
3. **作者一键合入源码**：维护者校对完成后，可执行 `node scripts/apply-map-override.ts <override.json> [--write]` 先做 dry-run 预览，确认无误后再安全合入 `data/world/regional-layouts/<sheetId>.json` 与 `data/world/town-buildings.json`，并运行 `cargo test --locked -p pokeco-world` 验收。

## 3. 增量覆盖数据契约（`MapOverrideV1`）

定义于 `typescript/map-override.ts`：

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

### 可持续扩展的建筑类型库（`BuildingTypeDef`）

除内置 12 类建筑（民宅、研究所、宝可梦中心、友好商店、道馆、百货大楼、高塔、车站、关口、洞口、墓园、其他）外，编辑器与增量文件均支持随时注册新建筑类型：

```ts
interface BuildingTypeDef {
  id: string;                      // 如 'marina'、'gym-water'、'lighthouse'
  names: AtlasNames;               // 中／英（可选日）名称
  defaultSize: [number, number];   // 默认占地宽高（格）
  defaultColor: string;            // 默认屋顶色 #RRGGBB
  roofKind?: RoofKind;             // 屋顶绘制模板
  allowedTerrains?: readonly string[]; // 可选：该建筑允许放置的地形白名单
}
```

## 4. 红警式逐格碰撞检测引擎

`checkBuildingPlacement()`（`typescript/map-override.ts`）对候选建筑覆盖的每一个整数格 `[gx, gy]`（`center ± size / 2`）执行三项实时检测：

1. **越界检测（`bounds`）**：拦截超出 `[0, width) × [0, height)` 范围的格子。
2. **已有建筑重叠检测（`building`）**：与同地区其他现存建筑做矩形 AABB 碰撞检测（拖拽自身时通过 `ignoreId` 排除自身）。
3. **地形可建性检测（`terrain`）**：通过 `terrainAtCell()` 对格中心 `(gx + 0.5, gy + 0.5)` 解析最顶层地形类型。默认允许 `land`、`city`、`sand`、`foothill`、`marsh`、`basin`、`forest`，禁止 `ocean`、`deep_sea`、`shallows`、`water`、`lake`、`lagoon`、`cliff`、`mountain`、`snow`、`volcanic`（支持按建筑类型配置 `allowedTerrains` 覆盖，如水上栈桥）。
4. **可随时开关**：顶栏提供 **碰撞检测 ON/OFF** 开关。开启时，非法格子呈半透明红色高亮并阻止落盘；关闭时仍保留绿/红视觉提示，但允许自由摆放特殊地标或水上建筑。
