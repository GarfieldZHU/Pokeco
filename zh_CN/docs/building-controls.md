# 建筑图层 API 设计

[English](../../docs/building-controls.md) | 中文 · [API 参考](api.md) · [建筑补完计划](town-buildings.md)

## 已支持的整层开关

先检查当前视图。下例反转开关，传入 `false` 隐藏，传入 `true` 显示。

```js
const layer = map.listLayers().find(item => item.id === 'buildings');
if (layer) map.setLayerVisibility('buildings', !layer.visible);
```

每个地图实例按视图保存开关。用 `map.on('layerchange', …)` 同步界面。受控 iframe 可调用 `frame.request('setLayerVisibility', 'buildings', false)`。缺少该层时禁用控件。开启后仍受缩放级别限制。

## 能力 building-controls.v1

宿主在调用以下接口前可检查 `manifest.capabilities.includes('building-controls.v1')`。旧版 `town-buildings.v1` 表示支持城镇外景。以下方法已接入地图控制器及受控 iframe 同名命令。

```ts
type BuildingKey = { sheetId: string; ref: FeatureRef };
type ExteriorStyle = { assetId?: string; roofColor?: string };
type Exterior = BuildingKey & {
  category: string; names: AtlasNames; center: Point; size: Point;
  entrances: readonly Point[]; style?: ExteriorStyle; visible?: boolean;
};
type BuildingChange =
  | { op: 'patch'; key: BuildingKey; changes: Partial<Omit<Exterior, keyof BuildingKey>> }
  | { op: 'add'; building: Exterior }
  | { op: 'remove' | 'reset'; key: BuildingKey };

interface BuildingControls {
  listBuildingCategories(): readonly { id: string; names: AtlasNames; visible: boolean }[];
  setBuildingCategoryVisibility(id: string, visible: boolean): void;
  listBuildings(sheetId: string): readonly Exterior[];
  updateBuildings(changes: readonly BuildingChange[]): void;
}
```

### 分类与显示

按用途登记分类，单独选择外观资源。喇叭芽之塔即使暂用研究所外观，也归入 `tower`。界面按 `listBuildingCategories()` 返回的本地化名称生成复选框，使用稳定 ID 存储偏好。

| 分类 ID | 用途 |
| --- | --- |
| `house`、`lab`、`center`、`shop`、`gym` | 民居、研究所、宝可梦中心、商店、道馆 |
| `department-store`、`tower`、`cemetery` | 百货公司、塔楼（含烧毁的塔）、墓地 |
| `gate`、`station`、`cave-entrance`、`other` | 关卡、车站、洞口外观、其他或待核实 |

每栋建筑有一个主分类。分类开关按当前视图保存，默认全部开启。总开关关闭时保留分类偏好。总开关、分类、单栋可见性和缩放条件须同时满足。隐藏建筑时同步隐藏其阴影、专属标签和点击区域。独立地点、道路、洞穴通行关系仍有效。选中项失去所有可见落点时清空选择。

月见山广场使用已注册的 `cave-entrance` 外景素材。小商店和两个洞口可独立按分类显示、查询和修改，洞口阈值与其他外景一致。

### 自定义与恢复

`listBuildings(sheetId)` 返回合并覆盖后的登记记录，包括隐藏项。`visible` 默认为真，仅代表单栋偏好。用版本图 ID 和要素引用定位建筑。内置记录使用 `pokeco`，新增记录使用宿主独立命名空间。未配准的示意屋顶只支持整层开关。

- `patch` 按字段合并，样式逐项合并，数组整体替换。中心和尺寸用版本图绝对格坐标与格数，入口为相对中心的格偏移，向右、向下为正。移动时同步更新入口、阴影、标签和命中范围。外观引用已登记的资源 ID，屋顶颜色使用 `#RRGGBB`。
- `add` 新增完整记录，`remove` 仅删除宿主新增项。隐藏内置建筑用 `visible: false`，`reset` 清除指定内置建筑的全部覆盖。覆盖仅存于当前地图实例，由世界图、版本图和已配准详图共享。宿主负责保存与重放。
- 整批先校验再应用。重复键、未知目标或分类、无效资源、越界占地或非法尺寸均抛出 `AtlasError('INVALID_ARGUMENT')`，全批保持原状。成功后刷新可见要素查询和键盘导航。分类或记录变化每次有效调用发出一次 `buildingchange`，宿主重新读取状态。原始图集查询和路线图保持不变。

```js
if (manifest.capabilities.includes('building-controls.v1')) {
  await map.setView({ kind: 'region', sheetId: 'hgss' });
  map.setLayerVisibility('buildings', true);
  map.setBuildingCategoryVisibility('house', false);
  const key = { sheetId: 'hgss', ref: { namespace: 'pokeco', id: 'johto/elm-lab' } };
  map.updateBuildings([{ op: 'patch', key, changes: { style: { roofColor: '#3276A8' } } }]);
  // 用户选择“恢复默认”时执行以下两行
  map.updateBuildings([{ op: 'reset', key }]);
  map.setBuildingCategoryVisibility('house', true);
}
```

## 验收

分别在世界图、版本图和详图检查总开关与分类偏好。隐藏民居后关闭再开启总层，民居仍应隐藏。验证移动、删除、重置、非法批次回滚及两个地图实例隔离。检查预览、高清与矢量回退无建筑残影，切换分类或换色不重新请求地形。移动超出原植被留白时检查遮挡。

## 专属外观

内置建筑的 `style.assetId` 可直接使用已登记的专属 ID，如 `johto/bell-tower`、`johto/slowpoke-well` 和 `kanto/celadon-department-store`。早期关都墓塔另用 `kanto/pokemon-tower`。外观、功能分类和占地独立，变化外观不会移动入口。
