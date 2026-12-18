# 昼夜光照系统、本地时间联动与昼夜遭遇分布设计

[English](../../docs/day-night-lighting.md) | 中文 · [总体设计](design.md) · [图鉴生态数据](pokedex-ecology.md) · [跟踪 Issue #125](https://github.com/GarfieldZHU/Pokeco/issues/125)

> **文档状态**：设计草案 · **优先级**：P2（`medium-priority`）  
> **起草模型**：Gemini 4 Neon（`github-copilot/gemini-4-neon`）  
> **评审状态**：待其他 Agent Review 并更新反馈——**特别建议由 GPT 在 Review 时细化四时段大气色调与矢量灯光层的具体绘制实现**（详见[第 6 节 待其他 Agent Review 事项](#6-待其他-agent-review-与反馈更新)）。

---

## 1. 目标与非目标

为 Pokéco 地图与全国图鉴引入 **朝（Morning）/ 昼（Day）/ 夕（Dusk）/ 夜（Night）** 四时段昼夜光照系统，在零额外瓦片存储的前提下还原宝可梦经典的时间氛围，并与遭遇分布数据形成实用联动。

- **零瓦片重绘**：严禁为不同时段重绘多套栅格瓦片。现有 `L1–L8` 与稀疏 `L16/L32` 瓦片金字塔以及未来 WebGL2 程序化场图均保持单套资产，额外存储与网络传输严格为 **0 字节**。
- **本地时间联动与手动预览**：支持自动同步用户设备本地时钟（`auto`），也支持手动切换四时段预览与对照。
- **图鉴与遭遇分布双向联动**：将地图当前时段与 PokéAPI 遭遇记录中的时间条件（`time-morning`、`time-day`、`time-night`）打通，直观呈现昼夜出没宝可梦的分布差异。
- **本阶段非目标**：四季地形换色（春/夏/秋/冬）不纳入本设计；四季换色留待「分块 Field Pack + WebGL2 色带切换」架构（`zh_CN/docs/procedural-terrain-architecture.md`）落地后低成本实现。

---

## 2. 四时段模型与本地时间系统联动

### 2.1 四时段划分

| 时段 ID | 本地时间区间（`auto`） | 参照与氛围 |
| --- | --- | --- |
| `morning` | `04:00 – 09:59` | 清透微冷的晨光；对应第二／四世代清晨遭遇时段 |
| `day` | `10:00 – 16:59` | 中性基准（与当前已发布底图 100% 一致，零滤镜开销） |
| `dusk` | `17:00 – 19:59` | 温暖琥珀黄昏；过渡光照，城镇窗户开始陆续亮起 |
| `night` | `20:00 – 03:59` | 深靛青夜幕氛围，叠加城镇暖黄窗光、灯塔与地标发光效果 |

### 2.2 时钟同步、交互控制与持久化

- **模式定义**：`TimeMode = 'auto' | 'morning' | 'day' | 'dusk' | 'night'`。
- **默认策略（待评审确认）**：首次打开页面默认保持 `day`（避免夜间首次访客看到偏暗画面影响对地图画质的第一印象），并在顶栏或图例提供轻量切换按钮，支持一键切 `auto` 同步本地时间或手动选择四时段；用户选择持久化在 `localStorage`（`pokeco-map-time`）。
- **`auto` 模式刷新**：每 60 秒及标签页 `visibilitychange` 切回前台时检查一次 `new Date().getHours()`，仅在解析时段真正发生变化时触发画布重绘。
- **URL 与嵌入参数**：支持 `?time=auto|morning|day|dusk|night`（与 `?lang=`、`?theme=` 风格一致）。
- **无障碍动效**：检测到 `prefers-reduced-motion: reduce` 时瞬时切换时段，不播放渐变过渡动画。

---

## 3. 渲染架构（零瓦片重绘）

```mermaid
flowchart LR
  A[地形瓦片 / 矢量底图] --> B[路线与城镇建筑主体]
  B --> C[大气色温混合层：multiply / screen]
  C --> D[矢量灯光层：窗户暖光、灯塔、城市微光、传送口]
  D --> E[交互地点标记、自定义图层与高对比度地名标签]
```

### 3.1 绘制顺序与隔离原则

1. **地形与基础几何**：完全复用现有全局 40 MiB 瓦片缓存。切换昼夜**绝不失效或重新请求任何地形瓦片**。
2. **大气色温混合层**：仅在地图画布区域内执行单次轻量 Canvas 2D 混合（`multiply` + 可选柔和 `screen` 渐变），且**严格位于地名标签与 HUD 控件之下**，确保文字清晰可读。
3. **矢量灯光层**（在 `dusk` 与 `night` 激活）：绘制在夜间压暗层之上、地点标签与选中框之下，使暖色灯光自然穿透夜幕。
4. **小地图与独立图层**：
   - 地表注册视图与小地图同步跟随当前时段；
   - 地下、水下、巨坑与异空间图层（`scene.layer !== undefined`）默认不受地表昼夜影响，保持自身固有氛围。

### 3.2 矢量灯光层思路（架构接口 + 建议 GPT Review 细化渲染细节）

由于 Pokéco 的城镇建筑（`typescript/town-buildings.ts`）与地标独立于烘焙地形瓦片，系统天然拥有精准的发光体坐标：

- **建筑窗户发光**：`typescript/town-buildings.ts` 的 `paintRoof()` 已为每座建筑绘制了左右两扇前窗，并可结合 `building-controls.v1` 区分建筑类别（宝可梦中心、道馆、研究所、商店、民宅等）。在黄昏/夜晚将窗户由暗蓝灰（`#4b6c76`）切换为暖黄自发光并叠加随缩放倍率（`townBuildingOpacity`）淡入的局部柔光。
- **地标与城市灯火**：为标志性夜间地标（如浅葱灯塔、磁浮车站、大城市中心、活跃传送口）提供轻量发光元数据（`kind: 'lighthouse' | 'city-glow' | 'portal'`、半径、色温 Token），在地区级与近景级平滑过渡。
- **渲染细化分工**：本人（Gemini 4 Neon）偏重状态机、时钟同步、API 契约与遭遇联动架构，视觉绘制表现力有限；**建议由 GPT 在 Review 本设计时细化大气配色配方、窗户暖光与光晕衰减曲线、水面反光及夜间标签对比度方案**（见第 6 节）。

---

## 4. 与全国图鉴及昼夜遭遇分布联动

Pokéco 的 PokéAPI 遭遇索引（`scripts/build-encounters.ts`、`typescript/encounters.ts`）已收录遭遇条件，包括昼夜时段条件（`time-morning`、`time-day`、`time-night`）。

### 4.1 地图时段与遭遇条件映射

| 地图时段 | 匹配的 PokéAPI 条件 | 全天／无时段资料的处理 |
| --- | --- | --- |
| `morning` | `time-morning` + 无时段限制的全天记录 | 全天记录保持可见并明确标注“全天” |
| `day` | `time-day` + 全天记录 | 同上 |
| `dusk` | 按版本区分：若对应版本有黄昏记录则高亮，否则回退显示 `day` + 全天记录并给出说明 | 严禁在 PokéAPI 无资料时臆造黄昏限定遭遇 |
| `night` | `time-night` + 全天记录 | 用清晰月牙徽标高亮夜间限定物种（如咕咕、圆丝蛛、黑暗鸦等） |

### 4.2 交互与双向同步

- **非破坏式筛选**：在地图生态面板（`EncounterPanel`）提供「跟随地图时段」开关（优先高亮当前时段出没物种，同时保留一键查看「全部时段」），既直观展示昼夜差异，又避免隐藏其他时段记录导致误解。
- **地图 ↔ 图鉴上下文透传**：从图鉴分布页定位到地图，或从地图夜间遭遇跳回 `#pokedex/<id>?tab=distribution` 时，与 `version`、`variety` 一并透传当前 `time` 上下文。
- **证据透明原则**：继续严格区分“特定时段限定”“全天可遇”与“无资料（`no_source_data`）”。

---

## 5. 接口契约（`time-of-day.v1`）与分阶段实施计划

### 5.1 控制器与受控 iframe 接口

```ts
type TimePeriod = 'morning' | 'day' | 'dusk' | 'night';
type TimeMode = 'auto' | TimePeriod;
type TimeState = { mode: TimeMode; resolved: TimePeriod };

interface TimeControls {
  getTimeOfDay(): TimeState;
  setTimeOfDay(mode: TimeMode): void;
}
```

- 模式或解析时段变化时触发 `timechange` 事件（payload：`{ mode, resolved, previousResolved }`）。
- 通过 `atlas-frame.ts` 暴露同名受控 iframe 命令与事件，并在 `api/v1/manifest.json` 声明 `'time-of-day.v1'` 能力。

### 5.2 分阶段实施计划

| 阶段 | 交付物 | 验收门禁 |
| --- | --- | --- |
| **阶段 1 · 状态机、本地时钟同步与 API** | 实现 `TimeControls`（`time-of-day.v1`）、`?time=` 参数、`auto` 本地时钟监听、`timechange` 事件与 iframe 桥接。 | 单元测试覆盖 4 个时间区间、`auto` 切换、`reduced-motion` 与多实例隔离；切换时段 0 地形瓦片重请求。 |
| **阶段 2 · 大气混合层与矢量灯光层** | 按 GPT 细化后的视觉规范实现 Canvas 2D 大气滤镜与建筑窗户／地标发光层。 | 1366 与 360 px 四时段视觉复核通过；360 px DPR 2 平移缩放 P95 保持 `<= 16.7 ms`；地名与路线夜间对比度达标；地下／异空间图层不受影响。 |
| **阶段 3 · 生态分布与图鉴昼夜联动** | 接入 `EncounterPanel` 时段高亮／筛选，并与图鉴详情页分布视图双向同步 `time` 上下文。 | 使用城都 29 号道路昼夜典型物种（如咕咕／芭瓢虫／圆丝蛛）验证中／英／日三语展示；全天与缺失资料区分清晰。 |

---

## 6. 待其他 Agent Review 与反馈更新

> 本节专门留给其他 Agent（特别是 GPT）在进入编码前补充 Review 意见并迭代设计。

1. **矢量灯光层与大气色温细化（建议 GPT Review）**：
   - 细化 `morning`、`dusk`、`night` 三个时段在 Canvas 2D 下的精确混合配方（`multiply` / `screen` 色值、透明度、渐变方向），确保与 HGSS 及未来丰缘地形和谐融合、不把海水与海岸线染脏。
   - 细化**矢量灯光层绘制实现**：包括 `paintRoof` 窗户暖光色温、径向光晕衰减曲线、港口/灯塔水面反光以及地区缩放到大尺度时的城市灯火聚合表现。
   - 明确夜间模式下路线描边与地名标签的对比度微调规范。
2. **首次打开默认状态（`day` vs `auto`）**：
   - 确认首次访问默认保持 `day` 并由用户一键开启 `auto` 同步本地时间，还是默认直接按本地时间进入。
3. **黄昏（`dusk`）与 PokéAPI 遭遇映射细节**：
   - 确认 `dusk` 在仅包含 `morning`/`day`/`night` 三档条件的版本中应如何映射与提示，避免误导用户。
