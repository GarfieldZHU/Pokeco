# 矢量地图编辑器使用手册

[English](../../docs/vector-editor-guide.md) | 中文 · [架构与数据设计](vector-editor-design.md) · [覆盖目录说明](../../data/overrides/README.md)

Pokéco **矢量地图增量编辑器**用于可视化编辑全部 8 张核心地区版本图（`hgss`、`emerald`、`platinum`、`black-white`、`x-y`、`sun-moon`、`sword-shield`、`scarlet-violet`）的非纹理矢量图层，涵盖地点、正交线路、建筑布局以及可持续扩展的自定义建筑类型。

全部几何校验、红警式逐格碰撞检测与增量覆盖合并均运行在独立的 **`pokeco_editor.wasm`** Rust 引擎中。编辑器**绝不修改 `data/world/` 下的任何原始数据文件**。

---

## 1. 常用快捷命令速查

| 场景 | 命令 | 说明 |
| --- | --- | --- |
| **启动编辑器** | `pnpm run editor` | 若缺少 `dist/` 自动先构建，增量编译 `pokeco_editor.wasm`，访问 <http://127.0.0.1:4182/> |
| **带覆盖一键构建并预览 Demo** | `pnpm run editor:preview` | 执行 `build-web.ts --overrides` 并启动本地预览服务 <http://127.0.0.1:4173/> |
| **离线校验本地覆盖文件** | `pnpm run editor:check` | 通过 Rust Wasm 引擎校验 `data/overrides/*.override.json` |
| **查看 / 导出覆盖 JSON** | `pnpm run editor:export` / `pnpm run editor:export -- hgss ./hgss.override.json` | 列出全部已保存覆盖，或校验并导出独立规范化 JSON 文件 |
| **作者合入预览（不写盘）** | `pnpm run editor:merge -- hgss` | 调用原生 Rust `apply-override` CLI 做 dry-run 预览 |
| **正式合入 `data/world/`** | `pnpm run editor:merge -- hgss --write` | 将校验通过的地点与建筑改动合并回 `data/world/` 源码 |

> **指定端口**：`pnpm run editor -- --port 4200`

---

## 2. 完整工作流

```mermaid
flowchart LR
  A["1. 可视化编辑<br/>pnpm run editor"] -->|保存到 data/overrides/| B["2. Rust 引擎校验<br/>pnpm run editor:check"]
  B --> C["3. 在 Demo 中预览<br/>pnpm run editor:preview"]
  C -->|分享 / 备份| D["导出独立 JSON<br/>pnpm run editor:export -- hgss"]
  C -->|作者正式收录| E["合入 data/world/<br/>pnpm run editor:merge -- hgss --write"]
```

---

## 3. 画布操作与编辑工具

### 视图导航
- **缩放**：滚轮（以鼠标指针为中心缩放，放大后自动显示 1 格细网格）。
- **平移**：在画布空白处按住左键拖动，或在任意位置按住右键拖动。
- **取消绘制线路**：按 `Esc`。

### 编辑工具一览

| 工具 | 操作方式 | 说明 |
| --- | --- | --- |
| **选择 / 拖拽** | 单击任意地点、线路（及其白色拐点手柄）或建筑，直接拖拽调整位置 | 右侧属性面板实时显示并可精确修改参数 |
| **新增地点（`+ 地点`）** | 左键点击画布任意网格 | 在右侧面板修改中英文名称与精确整数格坐标 `[x, y]` |
| **绘制线路（`+ 线路`）** | 左键依次点击拐点，**双击或右键**完成 | 对角点击会自动补全正交拐点以满足 `pokeco-world` 网格规则；选中后可在右侧切换全部 9 种通行方式（`walk`、`surf`、`cave`、`rail`、`ferry`、`trail`、`bike`、`cable_car`、`portal`） |
| **摆放建筑（`+ 建筑`）** | 在右侧 **建筑类型库（可扩展）** 选择类型（或点 **`+ 新类型`** 即时注册新建筑类型），再点击画布放置 | 鼠标悬停时实时显示红警风格逐格预览：**绿格**可建、**红格**拦截 |

### 红警式碰撞检测开关
- **开启（默认）**：实时拦截超出底图边界（`bounds`）、与已有建筑重叠（`building`）或位于不可建地形（`ocean`、`deep_sea`、`shallows`、`water`、`lake`、`lagoon`、`cliff`、`mountain`、`snow`、`volcanic`）的摆放与缩放操作。
- **关闭**：保留绿/红视觉提示，同时允许自由摆放特殊地标或水上栈桥等建筑。
- **可扩展建筑类型**：点击 **`+ 新类型`** 添加的类型会随当前地区的 `<sheetId>.override.json` 保存在 `buildingTypes` 中，必要时还可在 JSON 中为该类型配置专属 `allowedTerrains` 白名单。

---

## 4. 保存、导出、导入与预览

1. **保存到 `data/overrides/`**：点击顶栏 **保存到 overrides**，增量补丁写入 `data/overrides/<sheetId>.override.json`（已加入 `.gitignore`，不会污染 `git status`）。
2. **界面 / 命令行导入导出**：
   - 在编辑器界面点击 **导出 JSON** 下载独立文件，或点击 **导入 JSON** 载入已有增量；
   - 在终端执行 `pnpm run editor:export -- hgss ./hgss.override.json` 校验并导出，或执行 `node scripts/editor-cli.ts import ./hgss.override.json` 将外部增量文件导入 `data/overrides/`。
3. **在 Pokéco Demo 中实时预览**：
   ```bash
   pnpm run editor:preview
   ```
   打开 <http://127.0.0.1:4173/> 即可查看覆盖后的地点、线路与建筑效果。
   - 常规 `pnpm run build` 默认**不读取**本地 `data/overrides/*.override.json`，确保本地构建与 CI 产物一致；
   - CI 环境（`CI=true`）若检测到残留的 `*.override.json` 会直接报错退出。

---

## 5. 作者工作流：将增量正式合入 `data/world/`

确认增量在编辑器与 Demo 中校对无误后：

```bash
# 1. 通过 Rust Wasm 校验全部本地覆盖文件
pnpm run editor:check

# 2. 先做 dry-run 预览变更明细（不写盘）
pnpm run editor:merge -- hgss

# 3. 正式合入 data/world/
pnpm run editor:merge -- hgss --write

# 4. 运行全量 Rust 测试确认数据契约全部通过
cargo test --locked --workspace
```

### 已知边界与说明
- **线路覆盖**：在 `editor:preview` 中会校验整数正交网格并更新渲染层（`regions/<id>.json`），寻路图（`routing/*.json`）仍由 `data/world/editions/` 生成；执行 `editor:merge` 时线路改动会输出人工复核提示，暂不自动写回 `data/world/editions/` 与 `data/world/regional-layouts/`。
- **栅格地形纹理**：本编辑器仅针对非纹理矢量图层；烘焙 WebP 地形瓦片由 `scripts/sync-terrain.ts` 管理（详见[地形资产管理与分发方案](terrain-assets.md)）。
