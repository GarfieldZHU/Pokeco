# 自定义 Pokéco 地图

[English](../../docs/customization.md) | 中文 · [接入指南](integration.md) · [API 参考](api.md)

示例使用[挂载 Web SDK](integration.md#挂载-web-sdk)中的 `client`、`map` 和 `manifest`。从已挂载的控制器开始，操作只影响该地图实例。CI 使用发布包的 ESM、清单和地图验证五种接入方式，包括包含点、线路和多边形的世界行程、地区骑行图、与地表对齐的海底、独立的异空间插图，以及由宿主控制的 iframe。

| 自定义场景 | 使用接口 |
| --- | --- |
| 初始地图、相机及选中地点 | `initialView`、`setView`、`setCamera`、`fitBounds`、`setSelection`、`focusFeature` |
| 标记、线与区域 | `setOverlay`、`removeOverlay`，API 1.1 支持 `updateOverlay` |
| 宿主界面和激活行为 | `on`、`project`、`unproject` 和挂载选项 `activation` |
| 内置图层与空间查询 | API 1.1 的 `listLayers`、`setLayerVisibility`、`queryRenderedFeatures`、`queryFeatures` |
| 城镇建筑分类与运行时覆盖 | `focusTownExterior`、`listBuildingCategories`、`setBuildingCategoryVisibility`、`listBuildings`、`updateBuildings` 与 `buildingchange`（`building-controls.v1`） |

## 进入视图并聚焦要素

`client.listViews()` 返回可用 ID。世界图采用图集逻辑单位。如果 `client.getView(view)` 返回 `coordinates.kind === 'world'`，该场景也使用世界坐标。其他地区和场景图使用连续格坐标，格 `[col, row]` 的中心是 `[col + 0.5, row + 0.5]`。X 向右，Y 向下。屏幕换算使用相对地图容器的 CSS 像素。

```js
const view = { kind: 'region', sheetId: 'emerald' };
const route = { namespace: 'pokeco', id: 'hoenn/route-110' };

await map.setView(view);
map.setSelection(route);
map.focusFeature(route, { animate: false });
```

用 `fitBounds([minX, minY, maxX, maxY], { padding: 24 })` 让视图坐标中的矩形完整呈现。若要在宿主界面显示悬浮卡片，找出对应视图的落点并调用 `map.project(placement.anchor)`。从指针位置添加注记时，先减去地图的左上位置，再调用 `map.unproject()`。

## 添加标记、线和区域

覆盖层组归属于一个 `ViewRef`。查询与收听选择事件时使用组 ID 作为命名空间。可交互要素需要纯文本标签。

```js
map.setOverlay({
  id: 'trip',
  view,
  order: 10,
  features: [
    {
      id: 'meeting-point',
      label: 'Meeting point',
      interactive: true,
      geometry: { type: 'Point', coordinates: [370.5, 350.5] },
      style: { color: '#d85040', markerSize: 8 },
      properties: { category: 'meeting' },
    },
    {
      id: 'walk',
      geometry: { type: 'LineString', coordinates: [[370.5, 350.5], [390.5, 360.5]] },
      style: { color: '#d85040', strokeWidth: 3 },
    },
    {
      id: 'study-area',
      geometry: { type: 'Polygon', coordinates: [[355, 340], [390, 340], [380, 370]] },
      style: { color: '#2f806c', alpha: 0.75 },
    },
  ],
});
```

多边形使用一组平铺坐标，由渲染器自动闭合。坐标应在 `getView(view)` 返回的边界内。组和要素 ID 长度为 1–64 个字符，首字符为字母或数字，其余可以是字母、数字、`_` 或 `-`。`pokeco` 为内置图集保留。

| 样式字段 | 可用值 |
| --- | --- |
| `color` | 三位或六位十六进制颜色，例如 `#2f806c` |
| `strokeWidth` | 1–20 CSS 像素 |
| `markerSize` | 半径 2–32 CSS 像素 |
| `alpha` | 不透明度 0–1 |

调用 `setOverlay()` 替换整个组。API 1.1 的 `updateOverlay('trip', { upsert: [feature], remove: ['walk'] })` 按 ID 增量更新。用 `removeOverlay('trip')` 移除组。无效数据不会部分写入。自定义数据放在覆盖层或宿主的应用状态里，无界面目录查询面向已发布的图集要素。

## 将地图事件接入宿主界面

希望由宿主处理激活时，在 `mountAtlas()` 传入 `activation: 'notify'`。订阅 `featureactivate` 打开详情面板，订阅 `selectionchange` 同步列表，订阅 `viewchange` 加载各视图的覆盖层，订阅 `cameraidle` 在相机停稳后调整控件位置。详见[事件载荷](api.md#事件)。

```js
const off = map.on('featureactivate', ({ payload }) => {
  if (payload.feature.namespace === 'trip' && payload.feature.id === 'meeting-point') {
    document.querySelector('#status').textContent = 'Meeting point opened.';
  }
});

// Later, on unmount:
off();
```

## 控制图层与查询要素

使用可选能力前，先检查发布清单。

```js
if (manifest.capabilities.includes('layers.v1')) {
  const cycling = map.listLayers().find(({ id }) => id === 'route:bike');
  if (cycling) map.setLayerVisibility(cycling.id, false);
}

if (manifest.capabilities.includes('spatial.v1')) {
  const { items, coverage } = await client.queryFeatures({
    view,
    bounds: [320, 280, 450, 400],
    limit: 20,
  });
  console.log(coverage, items);
  console.log(map.queryRenderedFeatures(map.project([370.5, 350.5])));
}
```

用 `queryFeatures()` 按视图范围查询已发布的落点。用 `queryRenderedFeatures()` 命中屏幕位置的可见要素，包括可交互覆盖层。支持 `transfers.v1` 时，通过 `(await client.getView(view)).transfers` 查询已发布转场，并用 `map.followTransfer(id)` 进入目标场景。游戏中的通行条件作为元数据提供。


API 1.4 的世界视图提供独立海洋纹理开关。先检查发布能力并进入世界视图，再修改图层。

```js
if (manifest.capabilities.includes('world-ocean.v1')) {
  await map.setView({ kind: 'world' });
  map.setLayerVisibility('terrain:ocean', false);
}
```

受控 iframe 停留在世界视图时，可以通过 `frame.request('setLayerVisibility', 'terrain:ocean', false)` 做同样的操作。每张地图与每个视图各自保存图层状态。

## 在宿主中控制 iframe

地图位于 iframe 中且宿主需要控制视图或接收选择事件时，可按下面的方式接入。父页面需要运行在安全浏览器上下文，例如 HTTPS 或 localhost。准备 iframe 元素，以及提供 `iframe.v1` 的可信部署。

```html
<iframe id="atlas-frame" title="Pokéco world atlas" style="width: 100%; height: 640px; border: 0"></iframe>
<p id="selection" role="status"></p>
```

```js
const deployment = new URL('https://garfieldzhu.github.io/Pokeco/');
const manifestUrl = new URL('api/v1/manifest.json', deployment);
const response = await fetch(manifestUrl);
if (!response.ok) throw new Error(`Pokéco discovery returned HTTP ${response.status}`);
const manifest = await response.json();
if (!manifest.capabilities.includes('iframe.v1')) {
  throw new Error('This Pokéco release does not provide the iframe bridge.');
}

const assetBase = new URL(manifest.assetBase, manifestUrl);
const { attachAtlasFrame } = await import(new URL(manifest.entry, assetBase).href);
const iframe = document.querySelector('#atlas-frame');
const frameUrl = new URL('#map', deployment);
frameUrl.searchParams.set('parentOrigin', window.location.origin);
iframe.src = frameUrl.href;

const frame = await attachAtlasFrame(iframe, { origin: frameUrl.origin });
const off = frame.on('selectionchange', ({ payload }) => {
  document.querySelector('#selection').textContent = payload.selection?.id ?? '';
});
await frame.request('setView', { kind: 'region', sheetId: 'emerald' });
```

移除嵌入时调用 `off()` 与 `frame.destroy()`。修改 iframe 地址后重新连接。两端都验证精确的源和原窗口。消息桥用可结构化克隆的数据传递请求，并开放部分控制器命令及事件。宿主导入 ESM 时遵循[同样的 CORS 规则](integration.md#子路径与跨域部署)。
