# 矢量地图编辑器使用手册

[English](../../docs/vector-editor-guide.md) | 中文 · [架构与数据设计](vector-editor-design.md)

## 1. 启动编辑器

若本地尚未构建 `dist/`，先执行一次构建，然后启动本地编辑器（会自动按需编译并加载独立的 `pokeco_editor.wasm` Rust 引擎）：

```bash
pnpm run build
pnpm run editor
```

在浏览器打开 <http://127.0.0.1:4182/>。如需指定端口：

```bash
node scripts/vector-editor.ts --port 4200
```

## 2. 画布操作与编辑工具

- **缩放**：滚轮（以鼠标位置为中心缩放，放大后自动显示 1 格细网格）。
- **平移**：在空白处左键拖动，或在任意位置按住右键拖动。
- **选择 / 拖拽**：
  - 单击任意**地点**、**线路**（及其白色拐点手柄）或**建筑**，右侧属性面板会显示详细参数；
  - 直接拖拽地点、线路拐点或建筑即可调整位置。
- **新增地点（`+ 地点`）**：点击画布任意网格即放置新地点，在右侧面板修改中英文名与精确格坐标。
- **绘制线路（`+ 线路`）**：左键依次点击拐点，**双击或右键**完成绘制，按 `Esc` 取消。选中任意线路后可在右侧面板一键切换全部 9 种线路类型（`walk`、`surf`、`cave`、`rail`、`ferry`、`trail`、`bike`、`cable_car`、`portal`）。
- **摆放建筑（`+ 建筑`）**：
  - 在右侧 **建筑类型库（可扩展）** 选择建筑类型，或点击 **`+ 新类型`** 即时新增自定义建筑类型（ID、中英文名、默认宽高与屋顶色）；
  - 鼠标悬停画布时实时显示 **红警风格逐格碰撞预览**：
    - **绿色格**：可建陆地且无重叠；
    - **红色格**：位于水域／山脉／峭壁、超出边界或与已有建筑重叠。
  - 可通过顶栏 **碰撞检测** 勾选框随时开启（严格拦截非法放置）或关闭（允许自由放置水上栈桥等特殊建筑）。

## 3. 保存、导出与运行时覆盖

- **保存到 `data/overrides/`**：点击 **保存到 overrides**，增量文件将写入 `data/overrides/<sheetId>.override.json`，**原始 `data/world/` 目录始终只读不被修改**。
- **导出 / 导入 JSON**：通过 **导出 JSON** 下载独立增量文件用于备份或分享，通过 **导入 JSON** 随时载入已有增量。
- **运行生效**：只要 `data/overrides/<sheetId>.override.json` 存在，执行 `pnpm run build && pnpm run preview` 即可在 Pokéco Demo 中直接看到覆盖后的矢量地图效果。

## 4. 作者工作流：将校验后的增量合入原始源码

作为作者，当增量文件已在编辑器与 Demo 中校准无误、希望正式合入 `data/world/` 源码时：

```bash
# 1. 先做 dry-run 预览将要变更的条目（不写盘）
node scripts/apply-map-override.ts data/overrides/hgss.override.json

# 2. 确认无误后正式合入 data/world/
node scripts/apply-map-override.ts data/overrides/hgss.override.json --write

# 3. 运行 Rust 校验器确认全部数据契约通过
cargo test --locked -p pokeco-world
```
