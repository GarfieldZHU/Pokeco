# 地图数据手册

[English](../../docs/map-data.md) | 中文

## 数据归置与来源

[`data/world/`](../../data/world/) 是地图可编辑输入的统一目录。构建会发布文件职责清单和版本化数据索引。修改时先查明哪份文件维护目标事实或形状，然后重新构建。同一个地点 ID 在地区图、世界图和深层场景中可以有不同坐标。

| 数据 | 修改入口 | 如何解读 |
| --- | --- | --- |
| 地点、上级地区、世界通路 | `atlas.json`、`geography.json` | 名称、已知关系和资料登记。`geography.json` 记录关系的证据强度。未知位置留空。 |
| 分版本路网 | `editions/*.json` | 地点、节点、方向、方式、条件和来源键。标记为 `unreviewed` 的边不会进入已核实路径。 |
| 地形、道路和场景几何 | `layout.json`、`terrain.json`、`regional-layouts/*.json`、`scenes.json` | 项目绘制摆位、地貌、曲线和格坐标。参考资料支撑相应地点、拓扑或地貌类别。 |
| 配准与跨图移动 | `world-sheets.json`、`surface-details.json`、`view-transfers.json`、`layer-transfers.json` | 构建时计算注册坐标。地图转场独立记录方向和条件，路径规划使用各版本的已核实边。 |
| 样式、建筑与语种 | `terrain-style.json`、`town-buildings.json`、`map-names-ja.json` | 项目绘制材质与建筑轮廓，参考资料确认建筑身份和用途。已收录名称优先来自 PokéAPI，其余审校名称和图集自拟描述有独立语言报告。 |
| 遭遇分布 | `encounter-anchors.json`、`encounter-location-aliases.json`、[PokéAPI 快照](../../data/pokeapi/manifest.json) | 保留版本、方式、条件与上游 ID。落点和别名逐项维护。遭遇记录本身只代表数据收录位置。 |
| 版本核对 | [`coverage-evidence.json`](../../data/world/coverage-evidence.json) | 每条核对记录包含作品或 DLC、事实表述、来源、覆盖状态、关联 ID 和精度限制。 |

Pokémon、Nintendo 官方资料，游戏文本、攻略，以及 Bulbapedia、Serebii 等参考资料按使用位置登记于 `sources` 表和[世界地理审核](world-geography.md)。`feature-metadata`、`scene-metadata` 表示相关地点或场景的参考，`coverage-claim` 对应具体事实及其限制。`route-topology`、`route-requirement`、`world-topology` 和 `transfer-requirements` 分别对应路网、通行条件、世界连接和转场。未标证据类别的引用 `basis` 为空。`world-geography.json` 保留原始地理登记的来源标题、分类和审阅过的地理关系。

外部资料用于核对名称和事实。发行版的示意几何和材质由 Pokéco 绘制。代码适用[本项目许可](../../LICENSE)，快照适用 [PokéAPI 数据许可](../../data/pokeapi/LICENSE.md)。引用页面各自保留其条款。新增外部素材须单独记录许可。

随版本变化的遭遇地点使用 `encounter-location-placements.json`。每行关联上游地点键、地图地物和资料链接，并为每个已有视图列出经过核对的游戏键。发布的遭遇索引将版本 ID 存入落点的 `versionIds`，地点保留 `placementSource`。选定版本时，地图与覆盖统计只使用该版本的落点。地区图上的点代表有据可查的地点，如洞口。刷新格坐标仍未核实。

补充遭遇资料保存在 [`data/encounter-sources/`](../../data/encounter-sources/)。`encounters/index.json` 的 `supplementalSources` 包含来源标识、记录 ID 区间、固定修订版本、许可及清单路径。查询时按记录元组首字段匹配来源区间。原 PokéAPI 版本 ID 保持一致。朱／紫三个保留版本组 ID（`90001`–`90003`）带有 `scope: 'edition-family'` 及关联的真实版本 `versionIds`，保留单独版本野外遭遇尚未确认的状态。`coverage.json` 提供按来源和版本统计、`missingSpeciesEvidence` 物种事实关系，以及 `missingPlacements` 待审核落点的地点／版本组合。[来源和映射指南](pokedex-ecology.md#数据与交互)

遭遇构建优先采用固定快照的显示文字。缺失时使用 [双语术语表](../../data/world/encounter-terminology.json)，或结合已有的宝可梦译名、数字条件和楼层格式生成。遭遇索引旁的 `encounters/locale-coverage.json` 按语种统计遭遇方式、条件、分区与版本，并区分数据集标签、校对过的描述或格式以及仍回退的条目。没有核实译名的命名分区继续显示英文。

### 覆盖状态

`mapped` 表示该项按记录的精度绘在相关地图上。`indexed` 表示资料足以登记地点或版本差异，尚无对应的几何记录。`dynamic` 表示位置或路径随版本、事件状态或生成结果改变。`pending` 表示已登记但仍需补证或补绘。状态始终与该条目的 `limitation` 一起解读。地点目录中的 `schematic`、`catalogued` 独立记录该地点的地图表现。

拟议的逐形状证据关联、地形检视及审核契约见[地图扩建的数据能力](evidence-led-cartography.md#拟新增的数据能力)。

## 发布索引与 API

从 API 1.10 开始，`api/v1/manifest.json` 可声明 `atlas-data.v1`，其可选 `data` 字段指向版本化数据索引。宿主按需加载其中任一表。Demo 和 SDK 沿用原有资源加载流程，默认页面新增 DuckDB 或分析表请求为零。

```js
const discoveryUrl = new URL("./api/v1/manifest.json", atlasBase);
const manifest = await fetch(discoveryUrl).then(response => response.json());
const assets = new URL(manifest.assetBase, discoveryUrl);
if (manifest.capabilities.includes("atlas-data.v1") && manifest.data) {
  const index = await fetch(new URL(manifest.data, assets)).then(response => response.json());
  const coverageUrl = new URL(index.tables.coverage.path, assets);
  const text = await fetch(coverageUrl).then(response => response.text());
  const claims = text.trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
  console.table(claims.filter(row => row.issue === 7));
}
```

索引包含 `schemaVersion`、精确行数、相对路径、可编辑文件清单，以及路由、遭遇、建筑、样式和渲染变换的原生入口。可比较的请求应固定到同一个发布 ID，该 ID 由构建内容哈希确定。交互调用使用 `getFeature`、`getView`、`queryFeatures`、`planRoute`。接口、限制、语种和宿主图层参见 [API 手册](api.md)。

| 表名 | 关联规则与数据 |
| --- | --- |
| `features` | 以 `id` 标识地点，含分类和 `en`、`zh`、`ja`。 |
| `placements` | 通过 `feature_id` 和 `view_id` 关联地点与视图。同一地点在同一视图可能有多个落点。`ordinal` 仅在当前发布内有意义。 |
| `views` | `id` 是 `world`、`region/<地区图 ID>` 或 `scene/<场景 ID>`。含版本、图层、范围、坐标系和可选配准。 |
| `transfers` | `(from_view, id)` 是有向边键。通过 `to_view` 和地点 ID 解析终点。`reverse_id` 为空表示单向，世界图导出行与原视图保持相同转场 ID。各方向条件分别见 `requires`。 |
| `geometry` | 每行含视图、坐标空间 `space`、类别、子类和点对数组。无对应具名地点的几何允许 `feature_id` 为空。 |
| `sources` | 记录 `url`、所指条目 `subject`、用途 `relatesTo`、可用的标题与证据类别。 |
| `coverage` | 记录 `id`、Issue、版本、主题、状态、依据、链接、核对事实、限制、相关视图和地点。 |
| `routing_editions`、`route_nodes`、`route_ways`、`route_conditions` | 先按版本 ID 关联，再按节点、地点、条件 ID 查找。路径含有序节点、同一地点的路径序号、方向、方式及出处。 |
| `world_links` | 世界图具名连接，记录地点端点、方式及出处。 |

本机 Node.js 24 对八张地区图与四张场景图执行 192 个范围查询，按视图建立索引前后结果完全一致。每轮 5,760 次查询，六轮预热后测量的中位数从 448.7 毫秒降至 123.3 毫秒，吞吐提升 3.64 倍。结果包含 SDK 复制返回值的开销，独立于浏览器渲染。

### 逐版本地图清单

从发布索引读取 `assets.editionInventory`，可取得八套路线版本的可查询清单。每套版本包含 PokéAPI 版本组和版本 ID、地区地图及相关场景键，并为清单中的每个地点和连接记录原始资料链接。地点状态取决于该版本已发布的落点，只有 `mapped` 项有视图键。道路保留各条路径的方向、交通方式、节点顺序和前提条件，包含仍为 `unreviewed` 的路径。节点坐标查询 `route_nodes`。其他版本的逐条核对可查询 `coverage` 表。

### 坐标和计算规则

各图原点在左上角，Y 轴向下。

- `world-logical` 为图集摆位使用的逻辑坐标。归一化点 `[u,v]` 投影到矩形 `[left,top,width,height]` 的公式为 `[left+u*width,top+v*height]`。地区表和白银山脉等边界按声明的布局约束计算。逻辑距离没有千米换算关系。
- `sheet-cells`、`scene-cells` 是图内格坐标。地形顶点写在格边。分析表中道路的点是格索引，两轴加 0.5 得到道路中心。SDK 地点锚点已经包含半格偏移。运行时描边、平滑、纹理和地形瓦片保留在原生资源。
- 配准图层的地点与视图范围使用世界坐标。`geometry` 保留原始场景格坐标，方便追溯手工绘制。先按上项确定格点含义，再用 `origin + local * world_units_per_cell` 转成世界坐标。独立插图另有 `surface_bounds`，嵌入变换在 `renderer.json` 的 `surfacePatches`，含必要的分段锚点。
- 进入异空间时按视图和地点 ID 连接，目标使用独立格坐标。轮换扭曲点和漂移洞窟可以登记候选与证据，只有固定且可核对的入口才放置坐标。

## 离线查询和分析

Node.js 24 脚本使用锁定版本的 DuckDB 开发依赖。打开内存数据库，按显式字段类型读取 NDJSON，运行时无需下载任何扩展或维护数据库服务。

```bash
pnpm install --frozen-lockfile
pnpm run build
pnpm run data:analyze validate
pnpm run data:analyze coverage
pnpm run data:analyze summary
pnpm run data:analyze transfers
pnpm run data:analyze unmapped
pnpm run data:analyze --dist ./dist --sql-file query.sql
```

`--dist` 可指向保存的构建或解包的其他版本发布。`--sql-file` 读取可信的本机 SQL 文件。结果以 JSON 输出到标准输出。DuckDB 可能用字符串输出 64 位整数，以保留精度。分享分析时同时保留发布 ID、SQL 和引用。

在 `query.sql` 统计各版本可验证的道路，按通行方式计数，每组带一条出处。

```sql
SELECT edition_id, mode, count(DISTINCT feature_id)::INTEGER AS features,
       min(source) AS example_source
FROM route_ways
WHERE direction <> 'unreviewed'
GROUP BY edition_id, mode
ORDER BY edition_id, mode;
```

查看有出处但未绑定固定落点的数据缺口。

```sql
SELECT issue, edition, subject, status, features, limitation, source
FROM coverage
WHERE status IN ('indexed', 'dynamic', 'pending')
ORDER BY issue, edition, subject;
```

持续分析可用原生 SQL 将所需表导出为本地 Parquet，再跨发布比较。当前发行格式为 NDJSON 和地图原生资源。

```sql
COPY (
  SELECT p.*, f.en, v.space
  FROM placements p
  JOIN features f ON f.id = p.feature_id
  JOIN views v ON v.id = p.view_id
) TO 'atlas-placements.parquet' (FORMAT PARQUET, COMPRESSION ZSTD);
```

## 可选平面编辑器

[#55 原型](https://github.com/GarfieldZHU/Pokeco/issues/55) 打开已与地表配准的《绿宝石》126 号水道水下图，以及独立的《究极之日》究极大都会。界面标明示意几何并列出出处。编辑器使用本机 [OpenLayers 10.11.0](https://openlayers.org/en/latest/apidoc/) 的绘制、修改和吸附功能。公开 Demo 单独使用 Canvas/Wasm 渲染。

构建后，把锁定版本的编辑器资源放到临时目录，启动本地服务。

```bash
editor_assets="$(mktemp -d)"
curl -fsSL https://cdn.jsdelivr.net/npm/ol@10.11.0/dist/ol.js -o "$editor_assets/ol.js"
curl -fsSL https://cdn.jsdelivr.net/npm/ol@10.11.0/ol.css -o "$editor_assets/ol.css"
node scripts/atlas-editor.ts --ol-dir "$editor_assets"
node scripts/check-atlas-editor.ts "$editor_assets"
```

打开本地地址并选择场景和几何。可以拖动现有顶点、绘制替换几何，或键盘输入整数坐标后确认。地形以格边为坐标，线路使用格心并保留两个端点及顺序。导出的补丁保留发布版本、场景 ID、配准变换和修改后的几何。应用命令另写一份 `scenes.json` 供审核，原场景有改动时会拒绝应用。后续完整构建检查地形与线路。

编辑已上线版本时，启动或应用补丁命令需传入 `--release <base-url> --commit <full-sha>`。使用 `--world <directory>` 指向该版本的源数据。

```bash
node scripts/atlas-editor.ts --apply exported-patch.json --output /tmp/pokeco-scenes-edited.json
```

## 数据自定义与验证

1. 确定版本、DLC 和范围。添加来源键或直接 HTTPS 链接，在核对表中写清楚已证实内容和限制。版本间的连接差异各自登记。为地点分配稳定 ID，并在名称入口添加对应语言。
2. 将可靠的端点、连线和通行条件录入该版本路由数据。地形画在格边，地点放在合法格内，同一路段的相邻路线点须横向或纵向相连。证据不足的入口先保留在资料表。只有具备登记依据的地表与深层视图才配准。
3. 用 `surface-details.json` 嵌入地表细节，为独立插图配置无重叠范围。版本备选场景可以在 `surface-details.json` 使用 `{"detached": true}`。场景必须同时登记未放置的插图和已绘父级。插图保留局部坐标，由父级目录进入。地下或水下场景配准到对应版本地表。异空间通过具名传送连接。蓝莓学园的电梯用地点 ID 连接两张独立插图。返程通往其他地点时单独登记方向和条件。
4. 执行 `cargo test --locked -p pokeco-world`、`pnpm run typecheck`、`pnpm run build`、`pnpm run data:analyze validate` 和[设计文档中的 API 与浏览器检查](design.md)。浏览器验证转场、键盘操作和窄屏。
5. 第三方临时数据用[自定义手册](customization.md)中的命名空间与 `replaceOverlay`、`patchOverlay`。需要修改底图时在项目输入中修改并构建。区分遭遇的物种、个体和形态 ID。

## 比较两次发布

输入两套解压的 Pages 制品或本地 `dist`。工具核对两份发布清单，通过已有的 DuckDB 类型化视图比较地物、视图、转接、证据和落点，输出两个发布 ID 与比较工具版本。坐标空间与配准相同才计算位移数值。世界逻辑单位不可换算为物理距离。动态证据单独列出，固定地物使用落点表。

```bash
node scripts/compare-atlas-releases.ts /tmp/atlas-before /tmp/atlas-after --output /tmp/atlas-diff.json
node scripts/compare-atlas-releases.ts /tmp/atlas-before /tmp/atlas-after --format markdown --output /tmp/atlas-diff.md
```

## 库选型与后续能力

DuckDB 已用于离线连接查询、覆盖检查、导出及可复现统计。可进一步用来生成跨发布差异、待核实清单和质量报告。[DuckDB Node API](https://duckdb.org/docs/stable/clients/node_neo/overview)

OpenLayers 支持自定义平面坐标及绘制、修改交互。可评估独立编辑器，加载单图、修改场景格并将结果导出供审核。先用真实配准场景验证格对齐和导出稳定性。当前网页使用已有 Canvas、Wasm、键盘交互和世界缩放变换。[OpenLayers 像素投影](https://openlayers.org/en/latest/examples/static-image.html) · [绘制与修改](https://openlayers.org/en/latest/examples/draw-and-modify-features.html)

MapLibre GL JS 的自定义平面坐标仍属实验能力。后续规模扩大到桌面连续缩放的 95% 帧耗时超过 16.7 毫秒时，再实测 worker 切片或空间索引，验证坐标、命中、图层切换和键盘结果一致。可选编辑和分析工具独立于 Demo。[MapLibre 平面坐标](https://maplibre.org/maplibre-gl-js/docs/guides/custom-crs/)

究极空间等地点的中日语名称参照[三语地点表](https://wiki.52poke.com/zh-hans/地点列表)。

详细排期见[版本数据扩建计划](atlas-expansion-plan.md#版本数据扩建计划)。
