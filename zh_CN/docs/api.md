# Pokéco 图集 API

[English](../../docs/api.md) | 中文 · [地图设计](map-design.md) · [追踪 Issue #2](https://github.com/GarfieldZHU/Pokeco/issues/2)

## 可用状态与集成方式

静态构建包含 Demo、普通 iframe 和 P1 SDK。构建后可打开 `atlas-example.html`，查看使用真实地区图的宿主示例。[实施计划](map-design.md#实施计划)追踪高阶能力。

| 使用方 | 入口 | 典型用法 |
| --- | --- | --- |
| 博客或 CMS | 普通 iframe 已可用，P2 增加可控 iframe 消息桥 | 展示可浏览地图，随后支持与宿主同步地点选择及视图变化 |
| 浏览器应用 | P1 发布 ESM 和 TypeScript 声明 | 挂载与 Demo 共用的地图控制器，调整相机、加覆盖层并订阅事件 |
| 无界面的 JavaScript 或 Wasm 宿主 | P1 发布图集数据客户端或 Wasm 数值模块 | 在无 DOM 时查询地图与地点，或不加载图集即可调用同一套几何函数 |

普通 iframe 加载站点 URL，沿用已有的 hash 路由。应提供可读的标题和足够高度。ESM 使用方可把同一发布版部署到任意子路径。跨域直接加载模块、Wasm 或 JSON 时，资源服务器需配置 CORS。普通 iframe 在地图站点自身的源中运行。

## 发现与版本兼容

在部署根目录发布 `api/v1/manifest.json`。清单描述一个发布版本，包含 `apiVersion`（SemVer）、`schemaVersion`（编译数据）、`geometryAbi`（Wasm 数值 ABI）、`releaseId`、`assetBase`、相对路径 `entry`、`types`、`wasm`、`catalog` 和 `views`，以及带版本的 `capabilities` 列表。以清单 URL 解析 `assetBase`，再以该根路径解析各资源。使用前校验解析结果。每个会话的文件来自同一发布根路径。自托管可固定一套完整发布版。若托管站更新后移除了会话尚未请求的旧文件，返回 `ASSET_UNAVAILABLE`，让宿主重新发现和启动。

```ts
interface AtlasManifestV1 {
  apiVersion: string;
  schemaVersion: number;
  geometryAbi: number;
  releaseId: string;
  assetBase: string;
  entry: string;
  types: string;
  wasm: string;
  catalog: string;
  views: string;
  capabilities: readonly string[];
}
```

增量能力提升 API 次版本。破坏性改动使用新主版本发现路径。不支持的编译数据模式或几何 ABI 在地图激活前拒绝。可选能力与发现版本独立协商。资源哈希标识构建产物。HTML 结构、内部 JSON 和 Canvas 渲染器由项目维护。公开契约包括本文的 API、发现格式和带版本的 Wasm 导出。

## 数据客户端与坐标（P1）

```ts
type Point = readonly [x: number, y: number];
type Bounds = readonly [minX: number, minY: number, maxX: number, maxY: number];
type ViewRef =
  | { kind: 'world' }
  | { kind: 'region'; sheetId: string }
  | { kind: 'scene'; sceneId: string };
type FeatureRef = { namespace: string; id: string };
type Camera = { center: Point; scale: number };
type FeaturePlacement = { view: ViewRef; anchor: Point; bounds?: Bounds };
```

- 每个 `ViewRef` 有自己的坐标系。世界总览用图集逻辑坐标，地区及场景用连续格坐标。原点均在左上，y 轴向下。第 `[col, row]` 格中心为 `[col + 0.5, row + 0.5]`。屏幕点用相对地图容器左上的 CSS 像素。相机倍率相对于当前视图适配尺寸时的比例。转换时指定视图，或明确使用当前视图。
- 内置要素使用 `pokeco` 命名空间。`hoenn` 等地区 ID，以及 `hoenn/route-110` 等限定地点或道路 ID 保持稳定。一个要素可分布在多个地区图与场景，也可能仅有索引。楼层和不同版本分别使用各自发布的视图 ID，关联关系由目录提供。
- 数据客户端独立于 Canvas。调用 `createAtlasClient({ manifestUrl, manifest? }, { signal? })` 创建。传入清单可固定为与导入 ESM 对应的发布版。`dispose()` 取消客户端未完成的工作。地图借用共享客户端，可以单独销毁。

| 客户端方法 | 契约 |
| --- | --- |
| `listViews({ signal? })` | 列出已发布视图的 ID、边界、版本或层、覆盖状态。 |
| `getView(view, { signal? })` | 读取单个视图的边界、版本、范围、入口或返回关系。 |
| `getFeature(ref, { signal? })` | 查询内置要素的名称、种类、来源、覆盖状态和 `FeaturePlacement[]`。锚点及可选范围沿用对应视图坐标。未知 ID 返回 `null`。 |
| `search({ text, view?, kinds?, limit?, cursor?, signal? })` | 在轻量目录按名字或标识搜索。返回 `{ items, nextCursor }` 及可用视图。默认 20 条、最高 100 条。游标为不透明值，与发布版和查询绑定。同分条目按 ID 排序。 |

同步命令失败时抛出 `AtlasError`，异步请求以同一错误类型拒绝，附稳定的 `code` 和可展示的 `message`。必需错误码为 `INVALID_ARGUMENT`、`NOT_FOUND`、`NOT_MAPPED`、`UNSUPPORTED`、`INCOMPATIBLE_VERSION`、`ASSET_UNAVAILABLE`、`ABORTED` 和 `DISPOSED`。仅登记而未落图的要素可被搜索，无法聚焦。请求可传入 `AbortSignal`。取消共享请求的某个使用方时，继续服务其余使用方。

## 浏览器地图控制器（P1）

`mountAtlas(container, { client, initialView?, locale?, activation?, signal? })` 在首个视图可操作时返回控制器。它在宿主容器内管理 Canvas、限定作用域的样式和支持键盘的要素操作。默认沿用 Demo 的鼠标、触屏、键盘和减少动效行为。各实例拥有自己的相机、选择和覆盖层，可以共享客户端。宿主自行管理页面地址，Demo 的 hash 路由由外层接入。 `activation: 'navigate'` 为默认值，激活时打开已配置的下一级视图或执行缩放。宿主自行处理激活时使用 `activation: 'notify'`。

| 控制器方法 | 契约 |
| --- | --- |
| `getState()` | 返回已提交的 `view`、`camera` 和 `selection` 快照。 |
| `setView(view, { signal? })`、`goBack({ signal? })` | 打开视图，或恢复上一个视图及其相机。已在根视图时无操作。必要元数据就绪后才提交。被替换的请求以 `ABORTED` 结束。 |
| `setCamera(camera, { animate? })`、`fitBounds(bounds, { padding?, animate? })` | 调整当前视图相机，动效遵循系统减少动效设置。留白用 CSS 像素。 |
| `project(point)`、`unproject(screenPoint)` | 用当前相机在视图坐标和相对容器的 CSS 像素之间转换。结果允许超出内容边界。 |
| `focusFeature(ref, { animate? })`、`setSelection(refOrNull)` | 聚焦当前视图可见图层上的已落图要素，或修改选择。聚焦可用于屏幕外及当前缩放未标注的要素。两个命令可独立使用。跨视图时先调用 `setView`。 |
| `setOverlay(overlay)`、`removeOverlay(id)` | 原子替换覆盖层组，或按 ID 移除。 |
| `on(type, listener)`、`destroy()` | 订阅并获得注销函数。销毁可重复调用，释放 DOM、监听器、观察器、绘制工作与未完成的视图加载。销毁后命令返回 `DISPOSED`。 |

`setOverlay` 接收分组 `{ id, view, order?, features }`。要素包含组内 `id`、`geometry`（`Point`、`LineString` 或单外环 `Polygon`）、可选 `label`、`style`、`interactive` 和 JSON 兼容的 `properties`。坐标采用目标视图坐标系，多边形自动闭合。可交互要素须提供纯文本名称，并可用键盘访问。P1 样式参数包括颜色、线宽、标记大小和不透明度，均有范围和复杂度限制。组 ID 用作要素命名空间，不与其他组或 `pokeco` 重名，组内 ID 唯一。替换校验失败时保留原组。覆盖层参与渲染、无障碍操作与命中检测，图集目录和通行图对覆盖层只读。

宿主可在渲染器之外附加自己的面板或弹窗。SDK 将要素数据当作文本或结构化数据处理。P2 可支持登记图标和由可信宿主实现的标记展示组件。

### 事件

事件信封包括实例内递增的 `sequence`、已提交的 `view`、来源 `source`（`pointer`、`keyboard` 或 `api`）和对应类型的 `payload`。先提交状态再通知。成功的异步导航在提交事件发出后完成。取消或被替换的请求失去提交权限。事件处理期间提出的新变更排到本次分发后执行，单个监听器报错时隔离处理。

| 事件 | 内容和触发时机 |
| --- | --- |
| `viewchange` | 视图切换提交后发送 `{ previousView }` |
| `camerachange`、`cameraidle` | `{ camera }`，移动中至多每帧通知一次，停止后通知空闲 |
| `selectionchange` | 有效选择改变时发送 `{ selection, previousSelection }`，包括切换视图或移除覆盖层导致选择失效 |
| `featureactivate` | 双击或按 Enter 等语义激活时发送 `{ feature, point? }`。宿主可观察激活，导航由控制器配置决定。 |
| `error` | 地形请求等后台失败发送 `{ code, message, recoverable }`，命令失败已通过其调用结果返回 |

### P1 接入示例

下方示例假设宿主页面与发布资产在同一路径下。固定发布版或使用构建工具时，也可直接引入 ESM 并传入配套清单。

```js
const manifestUrl = new URL('./api/v1/manifest.json', document.baseURI);
const response = await fetch(manifestUrl);
if (!response.ok) throw new Error('Pokéco discovery failed');
const manifest = await response.json();
const assetBase = new URL(manifest.assetBase, manifestUrl);
const { createAtlasClient, mountAtlas } = await import(new URL(manifest.entry, assetBase).href);

const client = await createAtlasClient({ manifestUrl, manifest });
const view = { kind: 'region', sheetId: 'emerald' };
const map = await mountAtlas(document.querySelector('#atlas'), { client, initialView: view });
map.setOverlay({
  id: 'blog',
  view,
  features: [{ id: 'note', label: 'Trip note', geometry: { type: 'Point', coordinates: [370, 350] }, interactive: true }],
});
const unsubscribe = map.on('selectionchange', ({ payload }) => {
  document.querySelector('#selection').textContent = payload.selection?.id ?? '';
});
// 卸载时执行 unsubscribe(); map.destroy(); client.dispose();
```

宿主只从自己信任的部署引入模块。使用远程 iframe 时，通过消息桥控制地图，父页面不需要加载地图模块。

## 独立 Wasm 几何（P1）

ESM 发布从 URL 加载的 `loadGeometry({ wasmUrl, signal? })` 和接收内存字节的 `loadGeometry({ wasmBytes, signal? })`。两种形式均无需 DOM，返回带类型的数值导出。直接使用 Wasm 的宿主可实例化同一模块并在调用前校验 `pokeco_abi_version()`。响应条件合适时优先流式编译，其余情况用字节缓冲加载。[WebAssembly 加载](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Loading_and_running)

| ABI v1 导出 | 签名与行为 |
| --- | --- |
| `pokeco_abi_version` | `() → u32`，返回 `1`。 |
| `project_axis` | `(origin: f64, extent: f64, local: f64) → f64`，计算 `origin + extent × local`。调用方传入有限数。 |
| `snapped` | `(value: f64, grid: f64) → f64`，正格距时舍入到最近的格距倍数，中点向远离零方向取整。格距非正时返回原值。 |

ABI v1 无需宿主管理内存缓冲，无 DOM 或网络前提。经性能评估后，可按版本增加批量几何、索引或路线搜索能力。任何缓冲区 ABI 发布前须明确内存布局、边界、所有权、分配与释放配对、状态码及内存增长的影响。JavaScript 客户端继续提供可独立使用的高阶接口。

## 高阶地图 API（P2）

API 1.1 声明 `layers.v1`、`spatial.v1`、`transfers.v1` 和 `iframe.v1` 能力。宿主可继续使用 1.0 契约，并在使用新增接口前检查能力。

| 接口 | 行为 |
| --- | --- |
| `client.listViews({ regionId?, edition?, signal? })` | 筛选已发布的视图，再通过 `setView` 打开目标版本或场景。 |
| `map.listLayers(view?)`、`map.setLayerVisibility(layerId, visible)` | 读取及切换当前实例在指定视图中的图层。交通方式使用 `route:bike` 等 ID。线路组控制所有方式，变化触发 `layerchange`。 |
| `client.queryFeatures({ view, bounds, kinds?, layerIds?, limit?, signal? })` | 按视图矩形与要素落图范围相交查询，返回 `{ items, coverage, truncated }`。数据查询不受渲染可见性影响。 |
| `map.queryRenderedFeatures(screenPoint)` | 命中当前视图中指定容器 CSS 像素位置的可见要素。先按从前到后返回交互覆盖层，再返回内置标记、地区及有名称的地区路段。 |
| `map.updateOverlay(groupId, { upsert?, remove? })` | 以稳定 ID 增量更新现有组，沿用原子替换和数据校验。 |
| `map.followTransfer(id, { signal? })` | 从当前视图的明确端点转场，并聚焦目标锚点。通过 `getView(view).transfers` 读取可用转换。每项提供反向 ID、来源、通行方式和游戏条件，浏览地图时通行条件供查阅。 |

《绿宝石》试点支持从 126 号道路进入水下，经过琉璃市通道的示意场景，或从两端的明确入口返回。其余海底区域和详情由 [#7](https://github.com/GarfieldZHU/Pokeco/issues/7) 继续追踪。

### 可控 iframe

在嵌入 URL 中加入 `parentOrigin` 显式启用。源须准确匹配，省略路径与末尾斜杠。子页面校验指定的源和父窗口，宿主校验 iframe 的源和内容窗口。消息桥使用版本握手、消息大小上限、允许的命令及会话内请求 ID。用 `destroy()` 清理，iframe 导航后重新连接。未启用时可继续使用普通 iframe。[Window.postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage)

```js
const frame = await attachAtlasFrame(document.querySelector('#atlas-frame'), { origin: 'https://garfieldzhu.github.io' });
await frame.request('setView', { kind: 'region', sheetId: 'emerald' });
const unsubscribe = frame.on('selectionchange', ({ payload }) => {
  document.querySelector('#selection').textContent = payload.selection?.id ?? '';
});
// 卸载时执行 unsubscribe(); frame.destroy();
```

iframe 的 `src` 指向 Pokéco 部署并带上 `?parentOrigin=<编码后的宿主源>#map`。父页面从可信发布版引入 `attachAtlasFrame`。跨页请求接收可结构化克隆的数据。相机事件提供提交后的 `cameraidle`，适合宿主同步。

## 后续 API（P3）

[路线规划 #35](https://github.com/GarfieldZHU/Pokeco/issues/35) 追踪 `planRoute({ edition, from, to, modes, prerequisites, signal? })`，按版本路网返回分段、已核实的转换、来源和覆盖状态。后续可通过 `loadChunk({ releaseId, view, layerId, key, signal })` 提供受大小和范围约束的外部补充数据。见[地图实施计划](map-design.md)的性能与兼容门槛。图鉴遭遇由 [#6](https://github.com/GarfieldZHU/Pokeco/issues/6) 追踪。
