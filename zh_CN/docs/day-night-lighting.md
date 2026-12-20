# 昼夜光照、本地时钟与分时遭遇系统

[English](../../docs/day-night-lighting.md) | 中文 · [总体设计](design.md) · [图鉴生态数据](pokedex-ecology.md) · [跟踪 Issue #125](https://github.com/GarfieldZHU/Pokeco/issues/125)

## 1. 开关与时钟

每个地图实例拥有独立的可选光照系统。首次进入采用 `day`，且 `lightingEnabled: false`。Demo 可通过**图例 → 昼夜光照**设置，生态分布和图鉴分布页也提供相同控件。在 Demo 中选择时段会打开光照，取消勾选后仍保留时钟模式。生态分时筛选有独立开关，默认关闭。关闭光照或开启白天时段均保留原始画布像素。

| 时段 | 设备本地时间 | 视觉效果 |
| --- | --- | --- |
| `morning` | 04:00–09:59 | 清晨冷色空气和柔和暖色天光 |
| `day` | 10:00–16:59 | 原始配色 |
| `dusk` | 17:00–19:59 | 琥珀暮色和微弱窗光 |
| `night` | 20:00–03:59 | 靛蓝阴影与暖色窗光、地标灯光 |

`auto` 每 60 秒及页面重新可见时检查设备本地时间，仅当有效光照时段改变时重绘。手动模式没有定时器。切换即时完成，也适配减少动态效果的系统偏好。Demo 使用本地存储的 `pokeco-map-time` 保存 `{mode, enabled}`。`?time=night` 显式开启夜间光照，`?time=night&lighting=0` 则选择夜间时钟且关闭光照。SDK 实例各自持有状态，独立于 Demo 的偏好。

## 2. Canvas 渲染

```mermaid
flowchart LR
  A[现有地形、路网、建筑几何] --> B[可选环境光]
  B --> C[可选窗光及地标光晕]
  C --> D[现有标记、标签、选择与覆盖层]
```

`typescript/map-lighting.ts` 使用两次屏幕空间合成，无额外地形瓦片和地形请求。沿用现有的共享解码瓦片缓存与小地图底图缓存，小地图在绘制视野框之前应用相同色调。地下、水下、巨坑及异世界场景保留各自环境光。

| 时段 | Multiply 色彩 / 透明度 | Screen 渐变色彩 / 透明度 |
| --- | --- | --- |
| 清晨 | `#bfd5ea` / 0.25 | `#ffe1b7` / 0.11 |
| 白天 | 无 | 无 |
| 黄昏 | `#b18a9d` / 0.46 | `#f8b576` / 0.15 |
| 夜晚 | `#3f5291` / 0.83 | `#718cda` / 0.13 |

窗光使用实际绘制建筑的立面坐标，支持编辑器覆盖的建筑位置，继承建筑淡入和类别可见性。黄昏灯光强度为夜间的 56%。地区级城市、车站、灯塔及传送口的装饰光晕绑定现有要素 ID，随地区缩放淡入，放大到建筑细节时由窗光接替。灯塔采用延伸的柔光。夜间世界总览增加受现有海岸线裁剪的柔和水面月光，放大到近景地形前淡出。缓存的程序生成光晕尺寸为 64 × 64 像素。无需下载图片、修改地理几何和增加交互命中目标，也没有虚构地理光照数据。

## 3. 生态分时筛选

固定版本的 PokéAPI 快照提供遭遇记录和条件值。构建阶段在地点索引中生成按游戏版本归置的四位时段掩码，以及有独立黄昏条件的版本列表。原有记录 ID、顺序、种族和形态 ID 与条件均保留。

| 地图时段 | 匹配的来源条件 |
| --- | --- |
| 清晨 | `time-morning` |
| 白天 | `time-day` |
| 黄昏 | 该版本有独立黄昏条件时匹配 `time-dusk`，否则使用 `time-day` |
| 夜晚 | `time-night` |
| 全时段 | 来源未限定时段的记录，以及无法按整段时间判断的精细时刻记录 |

勾选**按地图时段筛选**可筛选地点、分布标记、版本对比及遭遇记录。筛选独立于光照开关。开启后，记录会标注指定时段、来源未限定时段或来源含精细时间条件。分钟或小时时间区间需要更精细的时钟模型，因此保留这些记录供查看。来源缺失仍使用独立的空状态。朝暮时段属于地图视觉表现，始终保留游戏的原始条件数据。

地图与图鉴分布链接保留游戏版本、形态、遭遇方式与条件，以及适用时的 `time`、`lighting`、`matchTime=1`。所有控件均支持中英日三种语言。

## 4. Browser SDK 与受控 iframe

API v1.11 对应能力 `time-of-day.v1`。使用前可检查发现清单。

```ts
type TimePeriod = 'morning' | 'day' | 'dusk' | 'night';
type TimeMode = 'auto' | TimePeriod;
type TimeState = { mode: TimeMode; resolved: TimePeriod; enabled: boolean };

const map = await mountAtlas(container, { client, timeOfDay: 'auto', lightingEnabled: false });
map.setLightingEnabled(true);
map.setTimeOfDay('dusk');
const state = map.getTimeOfDay();
map.setLightingEnabled(false);
```

三个时间状态字段之一发生变化时发送 `timechange` 事件，内容为 `{mode, resolved, enabled, previousResolved}`。受控 iframe 宿主可通过原有来源校验协议请求 `getTimeOfDay`、`setTimeOfDay`、`setLightingEnabled` 并订阅 `timechange`。切换时钟保持相机、选择、路网、要素坐标及图层可见性。销毁地图实例时同步清理自动时钟。

## 5. 回归测试

- `node --test tests/time-of-day.test.ts` 校验时间边界、定时状态、多实例隔离、数据掩码和 URL 上下文。
- `node scripts/check-atlas-controller.ts` 校验 SDK 与受控 iframe 方法、事件及隔离。
- `node scripts/check-day-night-lighting.ts` 在 1366 与 360 CSS px、DPR 2 的 Chromium 上验证白天及关闭时逐像素一致、四种时段、小地图同步、原相机与选择、零瓦片重新请求、键盘操作以及独立水下、地下、巨坑和异世界场景。记录移动端平移帧间隔及绘制 P95，并使用现有 HGSS 40 ms 帧间隔门槛。另验证心金 29 号道路的分时遭遇记录及中英日地图与图鉴链接。

以上检查均纳入 CI。本地与原主分支 `58f7940` 的渲染器对照，在 1366 和 360 CSS px、DPR 2 下，世界、地区、城镇与水下视图的主画布及小地图逐像素一致。本地 Chromium 在 360 CSS px、DPR 2 下测得关闭光照的 P95 帧间隔为 16.8–18.3 ms，夜间为 17.2–18.3 ms，两种模式的 P95 JavaScript 绘制耗时均为 0.3 ms。通过现有 40 ms 门槛，16.7 ms 仍为受硬件影响的性能目标。季节与基于物理的动态阴影属于独立扩展。
