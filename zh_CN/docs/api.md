# Pokéco 图集 API

[English](../../docs/api.md) | 中文 · [地图设计](map-design.md) · [追踪 Issue #2](https://github.com/GarfieldZHU/Pokeco/issues/2)

**PMTiles v3（可选）**　挂载传 `terrainArchive: true`，或打开 `?pmtiles=1#map`。每张纹理底图的 `terrain/<sheet>/tiles.pmtiles` 纳入发布哈希。预览和 L1 沿用单图。L2 起按需加载读取器，复用位图缓存，合并至多 512 KiB 的相邻范围。取消一块不影响其他使用者。范围错误、单次读取超过两秒、尺寸错误或 ETag 变化时，该图在本次挂载内退回独立 WebP。部署保留两套文件，跨域需暴露 Content-Range 和 ETag。

## 宫门市剧情进度

在伽勒尔地区索引选择进度，或打开 `?wyndon=key#map`。切换会重新加载地图，浏览器历史记录保留选项。API 使用 `createAtlasClient({ manifestUrl, wyndon: 'key' })`，每个客户端独立。切换后重新发起搜索，不复用旧分页游标。

| wyndon | 塔楼与车站名称 | 广场至塔区的单轨 |
|---|---|---|
| locked | 洛兹大厦 | 未取得钥匙，阻断 |
| key | 洛兹大厦 | 已取得钥匙，可乘 |
| postgame | 对战塔 | 通关后可乘 |

显式进度优先于 `tower-access`，只影响《剑／盾》。省略时沿用原有名称和手动前提。塔楼 ID 始终为 `galar/battle-tower`，生态数据、车站铁路和竞技场不变。站名是按[剧情资料](https://bulbapedia.bulbagarden.net/wiki/Wyndon)生成的图集标注。

## 合众版本选择

在合众地区索引选择版本，或用 `createAtlasClient({ manifestUrl, unova: 'white' })` 指定。演示页通过 `?unova=white#map` 重新载入，刷新和浏览器返回均保留版本。API 客户端创建后固定版本，切换时新建客户端。省略参数保留合并索引，不叠放外景。

| 参数 | [689,306] 的地点与常驻设施 |
| --- | --- |
| `black` | [黑色市](https://bulbapedia.bulbagarden.net/wiki/Black_City)，不足四位训练家，宝可梦中心 |
| `black-market` | 黑色市，至少四位训练家，宝可梦中心及市场 |
| `white` | [白色森林](https://bulbapedia.bulbagarden.net/wiki/White_Forest)，宝可梦中心及市长之家 |

地图、搜索和路由按初版黑白分流，共用道路只画一次。建筑位置为示意。白色森林的草丛、池塘和遭遇取决于居民名单，选择版本不会生成物种或加入续作设施。原始目录保留两个地点。

## 从这里开始

[接入指南](integration.md)介绍 iframe、浏览器 SDK、无界面 JavaScript 与独立 Wasm。[自定义指南](customization.md)包含覆盖层、事件、图层和 iframe 消息桥示例。本页为 API 契约与版本化能力参考。

## 昼夜与建筑光照（1.14）

检查 `time-of-day.v1`、`exterior-lights.v1` 和 `encounter-time.v1`。详见[时段、显示与证据规则](day-night-lighting.md)。

```ts
const map = await mountAtlas(container, { client, timeOfDay: 'auto', lightingEnabled: true });
const unsubscribe = map.on('timechange', ({ payload }) => {
  console.log(payload.mode, payload.previousResolved, payload.resolved, payload.enabled);
});
map.setTimeOfDay('dusk', true);
map.setLightingEnabled(false);
const { resolved } = map.getTimeOfDay();
unsubscribe();
```

默认 `day` 且关闭光照。时段允许 `auto | morning | day | dusk | night`。单参数调用保留开关。1.14 可在一次调用中同时设置时段与开关，最多发送一个事件。无效参数返回 `INVALID_ARGUMENT`，状态保持原样。受控 iframe 同样支持 `await frame.request('setTimeOfDay', 'dusk', true)`。与 1.13 交互时分别设置时段与开关。

```ts
const key = { sheetId: 'hgss', ref: { namespace: 'pokeco', id: 'johto/elm-lab' } };
map.updateBuildings([{ op: 'patch', key, changes: {
  style: { lights: [
    { at: [0.26, 0.78], radius: 0.22 },
    { at: [0.74, 0.78], kind: 'warm' },
  ] },
} }]);
map.setTimeOfDay('night', true);
```

`ExteriorStyle.lights` 最多 8 个灯位。`at` 是外景等比缩放后矩形内的归一化坐标，左上角为原点，两轴均为 [0,1]。半径按短边比例计算，范围 (0,1]，默认 0.21。类型为 `warm`（默认）、`lighthouse` 或 `portal`。空数组熄灯，`null` 恢复默认布灯，省略时保留原值。洞口始终不发光。修改通过现有建筑批处理接口原子校验。

```ts
const conditions = encounterTimeConditions(index.conditions);
const { mask, evidence } = encounterTime(row, conditions, index.duskVersions?.includes(row[3]));
const visible = (mask & periodMask(map.getTimeOfDay().resolved)) !== 0;
```

从同一版 SDK 导入上面三个函数。`index` 对应资源目录下的 `encounters/index.json`，`row` 是地点或物种记录。清晨、白天、黄昏、夜晚分别占 1、2、4、8。地点级 `timeByVersion` 是按版本取并集的预筛选索引。区分时段限制、未限定、精细时刻与未知条件（`restricted | unrestricted | detailed | unknown`）。如版本不在 `timedVersions` 中，应标明无时段资料。`dayFallbackVersions` 列出黄昏沿用白天条件的版本。旧索引缺少时段字段时保留原始记录。

## 道路样式（1.13）

检查能力 `road-style.v1`。省略 `roads` 保持经典模式。SDK 和受控 iframe 均可调用 `setRoadStyle`，每次替换整份配置。等待完成后再拾取。非法值或未知目标返回 `INVALID_ARGUMENT`，保留当前图面。道路模块加载失败返回 `ASSET_UNAVAILABLE`。

```ts
const map = await mountAtlas(container, {
  client,
  roads: {
    mode: 'surface',
    width: 1.08,
    sheets: { platinum: { density: 1.2 } },
    features: { 'hoenn/route-113': { material: 'ash' } },
    segments: { 'johto/route-29:walk:258,334>289,334': { color: '#d9b579' } }
  }
});
await map.setRoadStyle({ mode: 'schematic' });
await map.setRoadStyle({ mode: 'legacy' });
```

按全局、版本图、要素、路段逐字段覆盖。仅顶层接受模式。以格为单位的芯宽 `width` 为 0.45–2，单侧路肩 `shoulder` 为 0–0.25，纹理密度 `density` 为 0.25–3，颜色为 `#RRGGBB`。净空可限制实际宽度。材质支持 `earth gravel stone wood steel ash sand snow grass cycle`。从清单的 `assetBase` 读取 `roads.json` 的 `sheets[].segments[].key`，仅陆路支持样式覆盖。详见[道路系统](road-system.md)。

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
  data?: string;
  capabilities: readonly string[];
}
```

增量能力提升 API 次版本。破坏性改动使用新主版本发现路径。不支持的编译数据模式或几何 ABI 在地图激活前拒绝。可选能力与发现版本独立协商。资源哈希标识构建产物。HTML 结构、内部 JSON 和 Canvas 渲染器由项目维护。公开契约包括本文的 API、发现格式和带版本的 Wasm 导出。

API 1.2 提供 `continuous-world.v1`。世界镜头在世界摆位中绘制已发布的地区图，与要素目录里的世界落点共用坐标。缩放时视图保持为 `{ kind: 'world' }`。需要地区格坐标的宿主仍可打开地区视图。版本资源 `map-inventory.json` 提供快照中的地点和分区 ID，包含尚无几何的记录。

API 1.3 提供 `terrain-style.v1`。渲染器加载同一发布版本的地形样式，并提供 `terrain` 下的 `terrain:textures` 子图层。样式用于绘制，坐标、拓扑与转场沿用现有接口。

[草丛与花田](vegetation.md) · 可选图层 `terrain:vegetation` · [#227](https://github.com/GarfieldZHU/Pokeco/issues/227)

本地候选新增 `terrain:unova-winter`，默认关闭。在世界视图放大至合众或打开 `black-white` 地区图后，可在图层面板切换冬季湿地。API 按视图独立保存开关。先用 `map.listLayers().some(l => l.id === 'terrain:unova-winter')` 检查版本，再调用 `map.setLayerVisibility('terrain:unova-winter', true)`。传入 `false` 恢复。父图层 `terrain` 关闭时不显示冰面。该开关只影响地表外观，路线、遭遇记录与通行条件保持不变。

API 1.4 提供 `world-ocean.v1`。世界视图在 `terrain` 下公开 `terrain:ocean`，可独立于 `terrain:textures` 开关装饰性的深浅水带、洋流色带和波纹。关闭父图层 `terrain` 会隐藏两者。独立地区图和局部详图使用各自的地形图层。海洋纹理只参与绘制，空间查询、要素坐标和通行关系沿用现有契约。

API 1.4 还提供 `renderer-bootstrap.v1`。同一客户端挂载多张地图时复用发布版渲染数据与 Wasm，到进行要素查询时再读取完整目录。仅用于查询的客户端仍可独立读取视图索引或地点目录。较早发布版沿用分文件读取。请使用同一份发布清单导入 ESM 和创建客户端。

API 1.5 提供 `registered-layers.v1`。用 `getView({ kind: 'world' }).transfers` 发现世界图中的附加图层入口。已登记场景公开 `coordinates: { kind: 'world', sheetId, origin, cell }`，相机、要素、边界、空间查询和覆盖层用世界坐标。格中心的转换为 `origin + ([x, y] + 0.5) × cell`。具名返回线路可以从另一个已核实的地点出发，例如观测站传送面板。用 `goBack()` 可恢复前一视图和相机。[分层覆盖](layered-atlas.md)

带 `directed-layer-transfers.v1` 能力的发布版可提供单向 `AtlasTransfer`。有配对返回时包含 `reverseId`。单向故事入口省略该字段，出口按当前视图的 `transfers` 发布。浏览器和 SDK 的历史返回仍可恢复此前浏览位置。

API 1.10 增加 `atlas-data.v1`。按发布根路径解析清单中的可选 `data`，得到 NDJSON 表、行数与地图资源索引，可用于离线关联、地理审核及自定义。只有宿主显式请求时才加载这些分析表。`queryFeatures` 按视图建立落点索引，保留地点目录顺序与返回格式。发现流程与早期 1.x 版本兼容。[数据手册与 SQL 示例](map-data.md)

独立地表插图之间可发布成对 `elevator` 转场。从连续世界图使用时，地图平移缩放到目标插图。从世界图进入的异空间可返回原插图或图层。共用异空间只呈现进入时对应版本的返程。宿主可读 `requires` 了解游戏条件，Demo 允许浏览所有已绘场景。

### 当前地图视图

世界地图用八张版本图覆盖九个核心地区。用 `listViews({ regionId, edition? })` 查询版本与视图，再选取返回的 `ViewRef`。世界视图和独立地区图共用登记几何，可将地区格坐标投影到世界坐标。城都和关都共用一张版本图，各地区的世界边界在内部切线处分开。纵向伽勒尔地图保留自身的边界范围。

| 地区 | 独立地图 `sheetId` | 局部详图 `sceneId` 示例 |
| --- | --- | --- |
| 城都与关都 | `hgss` | `johto-kanto-border` |
| 丰缘 | `emerald` | `hoenn-route-126-seabed` |
| 神奥 | `platinum` | `platinum-lake-verity` |
| 合众 | `black-white` | `bw-pinwheel-skyarrow` |
| 卡洛斯 | `x-y` | `xy-coumarine-azure-bay` |
| 阿罗拉 | `sun-moon` | `sm-hauoli-iki` |
| 伽勒尔 | `sword-shield` | `swsh-south-wild-area` |
| 帕底亚 | `scarlet-violet` | `sv-poco-mesagoza` |

帕底亚以具名通道和编号分区组织路网。查询通道时可省略 `kinds` 或加入 `connector`。例如搜索 `paldea/poco-mesagoza-corridor`，再选取与当前视图相符的坐标。八张版本图根据已绘线路提供交通图层，可先用 `getView(view).layers` 确认支持的交通方式。[版本覆盖和资料](atlas-expansion-plan.md)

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

- 每个 `ViewRef` 有自己的坐标系。世界总览与已登记的图层使用图集逻辑坐标，独立地区图与其他场景使用连续格坐标。原点均在左上，y 轴向下。第 `[col, row]` 格中心为 `[col + 0.5, row + 0.5]`。屏幕点用相对地图容器左上的 CSS 像素。相机倍率相对于当前视图适配尺寸时的比例。转换时指定视图，或明确使用当前视图。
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

`mountAtlas(container, { client, initialView?, locale?, activation?, renderer?, signal? })` 在首个视图可操作时返回控制器。它在宿主容器内管理 Canvas、限定作用域的样式和支持键盘的要素操作。默认沿用 Demo 的鼠标、触屏、键盘和减少动效行为。各实例拥有自己的相机、选择和覆盖层，可以共享客户端。宿主自行管理页面地址，Demo 的 hash 路由由外层接入。 `activation: 'navigate'` 为默认值，激活时打开已配置的下一级视图或执行缩放。宿主自行处理激活时使用 `activation: 'notify'`。

API 1.11 通过 `gpu-terrain.v1` 声明可选地形渲染器配置能力。设置 `renderer: 'webgl2'` 可启用实验性 [GPU 地形合成器](gpu-terrain.md)，默认 `canvas2d`。上下文不可用、丢失或视图不满足分层绘制条件时自动回退，相机、图层、选中要素、事件和叠加层保持现有控制器契约。Demo 对应 `?gpu=1#map`。启用 GPU 时原画布为交互层，截图应捕获地图容器以包含所有合成图层。

使用 WebGL2 时，挂载后首次开启夜景或调用 `setTerrainEffects` 会按需加载着色器。加载期间以最后一次设置为准。实例绘制模块在首次启用时加载。销毁地图后，异步加载不会重新创建图层。

API 1.12 提供 `terrain-effects.v1` 与 `time-of-day.v1`。`mountAtlas(container, { client, renderer: 'webgl2', terrainEffects: { water: true, semanticFields: true, instances: true }, timeOfDay: 'night', lightingEnabled: true })` 启用可选着色器试点。`getTimeOfDay()`、`setTimeOfDay('auto' | 'morning' | 'day' | 'dusk' | 'night')`、`setLightingEnabled(boolean)` 沿用 #125 的独立时钟，发布 `timechange`；独立子地图保留自身光照。`getTerrainEffects()` 和 `setTerrainEffects({ water?, semanticFields?, instances?, palette? })` 无需切换视图即可更新已配置的合成器。`palette` 可配置 `grassInk`、`seaInk`、`rockInk` 的 `#RRGGBB`，`{ palette: {} }` 重置色板。若之后需要切换实例化，在挂载时传入 `terrainEffects: { instances: false }` 预备模块。WebGL2 不可用、语义字段缺失、覆盖层次序混合或上下文丢失时沿用静态/Canvas2D 呈现。受控 iframe 支持相同命令。Demo 对应 `?gpu=1&effects=1&water=1&light=night&fields=1&instances=1#map`。[GPU 设计与验收](gpu-terrain.md) · [空间索引](spatial-index.md)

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

## 独立 Wasm 几何（P1）

ESM 发布从 URL 加载的 `loadGeometry({ wasmUrl, signal? })` 和接收内存字节的 `loadGeometry({ wasmBytes, signal? })`。两种形式均无需 DOM，返回带类型的数值导出。直接使用 Wasm 的宿主可实例化同一模块并在调用前校验 `pokeco_abi_version()`。响应条件合适时优先流式编译，其余情况用字节缓冲加载。[WebAssembly 加载](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Loading_and_running)

| ABI v1 导出 | 签名与行为 |
| --- | --- |
| `pokeco_abi_version` | `() → u32`，返回 `1`。 |
| `project_axis` | `(origin: f64, extent: f64, local: f64) → f64`，计算 `origin + extent × local`。调用方传入有限数。 |
| `snapped` | `(value: f64, grid: f64) → f64`，正格距时舍入到最近的格距倍数，中点向远离零方向取整。格距非正时返回原值。 |

独立 ABI 使用上表的数值函数，无需宿主管理缓冲区。Web SDK 在 Rust/Wasm 中批量计算屏幕标签摆放及已绘路线命中。较早的 ABI 1 模块会使用 SDK 的 JavaScript 后备实现。宿主通过公开的控制器方法访问已绘几何。[渲染基准](map-design.md#渲染基准)

## 高阶地图 API（P2）

API 1.1 声明 `layers.v1`、`spatial.v1`、`transfers.v1` 和 `iframe.v1` 能力。宿主可继续使用 1.0 契约，并在使用新增接口前检查能力。

| 接口 | 行为 |
| --- | --- |
| `client.listViews({ regionId?, edition?, signal? })` | 筛选已发布的视图，再通过 `setView` 打开目标版本或场景。 |
| `map.listLayers(view?)`、`map.setLayerVisibility(layerId, visible)` | 读取及切换当前实例在指定视图中的图层。交通方式使用 `route:bike` 等 ID。线路组控制所有方式，变化触发 `layerchange`。 |
| `client.queryFeatures({ view, bounds, kinds?, layerIds?, limit?, signal? })` | 按视图矩形与要素落图范围相交查询，返回 `{ items, coverage, truncated }`。数据查询不受渲染可见性影响。 |
| `map.queryRenderedFeatures(screenPoint)` | 命中当前视图中指定容器 CSS 像素位置的可见要素。先按从前到后返回交互覆盖层，再返回内置标记、地区及有名称的地区路段。 |
| `map.updateOverlay(groupId, { upsert?, remove? })` | 以稳定 ID 增量更新现有组，沿用原子替换和数据校验。 |
| `map.followTransfer(id, { signal? })` | 从当前视图的明确端点转场，并聚焦目标锚点。通过 `getView(view).transfers` 读取可用转换。连续世界地图使用已发布地区图的转场 ID。从世界地图进入水下场景后，上浮会回到世界视图，保留潜水前的倍率并聚焦出口。每项提供反向 ID、来源、通行方式和游戏条件，浏览地图时通行条件供查阅。 |

《绿宝石》试点支持从 126 号道路进入水下，经过琉璃市通道的示意场景，或从两端的明确入口返回。其余海底区域和详情由 [#7](https://github.com/GarfieldZHU/Pokeco/issues/7) 继续追踪。

### 可控 iframe

在嵌入 URL 中加入 `parentOrigin` 显式启用。源须准确匹配，省略路径与末尾斜杠。子页面校验指定的源和父窗口，宿主校验 iframe 的源和内容窗口。消息桥使用版本握手、消息大小上限、允许的命令及会话内请求 ID。用 `destroy()` 清理，iframe 导航后重新连接。未启用时可继续使用普通 iframe。[Window.postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage)

见[完整父页面示例](customization.md#在宿主中控制-iframe)。跨页请求使用可结构化克隆的数据，消息桥提供 `cameraidle` 供宿主同步。

## 版本化路由

API 1.6 提供 `route-planning.v1`。用 `listRoutingEditions()` 查询可用版本，再用 `planRoute({ edition, from, to, modes?, prerequisites?, signal? })` 查询指定版本。一个地点有多个入口时，使用确切的路网节点 ID。仅有一个入口的地点可直接使用稳定地点 ID。

- `verified` 返回满足输入前置条件的已核实线路。
- `blocked` 返回一条已知候选线路及尚缺的条件。
- `unknown` 表示指定交通方式下的已核实路网有覆盖缺口。

路段包含要素 ID、交通方式、图层、来源以及已有的转场 ID。查询以已核实路段最少为准。行程时间、未核实边和仅用于图集浏览的转场由后续工作覆盖。[版本路由 #35](https://github.com/GarfieldZHU/Pokeco/issues/35)

## 后续数据提供器

后续可通过 `loadChunk({ releaseId, view, layerId, key, signal })` 接入有界的补充数据。Worker 和批处理 Wasm 根据实测需求推进。[地图规划](map-design.md)

## 城镇建筑

API 1.9 提供 `town-buildings.v1` 与 `building-controls.v1`。有已绘外景的世界或版本视图会提供 `buildings` 图层。在世界图或《心金／魂银》版本图可用 `map.focusTownExterior('johto/new-bark-town')` 聚焦城镇并保留当前视图。

当 `manifest.capabilities.includes('building-controls.v1')` 时，宿主与受控 iframe 均可按分类开关建筑显示（`listBuildingCategories()`、`setBuildingCategoryVisibility(id, visible)`，含 `cave-entrance` 洞口）、查询外景清单（`listBuildings(sheetId)`）、执行实例级运行时编辑（`updateBuildings(changes)`，支持 `patch`、`add`、`remove`、`reset`）并订阅 `buildingchange` 事件。要素及空间查询同样提供建筑轮廓和三语名称。`town-building-coverage.json` 按城镇记录已绘外景数量。[建筑图层控制](building-controls.md) · [试点和实施规划](town-buildings.md)

## 连续地表详图

API 1.8 提供 `surface-details.v1`。查询地表场景 `getView({ kind: 'scene', sceneId })` 可获得世界坐标 `surfaceDetail.bounds` 及类别。`surface` 是已配准的地区详图并提供 `sheetId`，`inset` 是独立插图。用 `map.focusSurfaceDetail(sceneId, { animate: false })` 在世界视图缩放至详图，保留视图与选中要素。受控 iframe 同样支持此命令。

显式调用 `setView({ kind: 'scene', sceneId })` 仍使用原有的独立视图和格坐标。深层地图和异空间继续通过登记的转接访问。[地表详图覆盖与配置](layered-atlas.md#连续地表详图)

## 地图语言

API 1.7 的 `map-locales.v1` 支持简体中文（`zh`、`zh-CN`）、英语（`en`）和日语（`ja`）。用 `mountAtlas(container, { client, locale, viewLocales, layerLocales })` 设置初始语言。优先级为图层、具体视图、视图类型、全局语言。视图键例如 `world`、`region`、`region/emerald`、`scene/hoenn-route-124-seabed`。图层键包括 `ui`、`regions`、`places`、`routes`、`terrain`、`scenes`、`annotations`，并可为 `route:surf` 等子图层单独配置。

```ts
const map = await mountAtlas(container, {
  client, locale: 'en',
  viewLocales: { scene: 'ja', 'scene/hoenn-route-124-seabed': 'zh' },
  layerLocales: { routes: 'ja', 'route:surf': 'en' },
});
map.setLocale('ja');
const settings = map.getLocale();
```

传入语言字符串只改全局默认。传入配置对象则替换语言设置。相机、选择和图层可见性在切换时保留。SDK 与受控 iframe 支持 `setLocale`、`getLocale` 和 `localechange`。要素、图层、视图和转接的 `names` 保留 `zh` 和 `en`，并提供可用的 `ja`。查询支持三语和日文平片假名。自定义覆盖要素可提供 `labels: { zh, en, ja }`，单个 `label` 仍可使用。

地名优先匹配固定 PokéAPI 快照中的日文，另有核校过的名称与项目自绘要素描述。`map-language-coverage.json` 记录已绘要素与视图标题的覆盖情况。部分生态元数据会回退到英文。[日文地图资料](https://www.pokemoncenter-online.com/feature/20261112.html) · [双语地点索引](https://bulbapedia.bulbagarden.net/wiki/List_of_locations_in_other_languages) · [生态数据翻译进度](https://github.com/GarfieldZHU/Pokeco/issues/50)
