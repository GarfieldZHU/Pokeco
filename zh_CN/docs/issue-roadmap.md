# Pokeco 路线图

[English](../../docs/issue-roadmap.md) | 中文

[草丛与花田](vegetation.md) · 可选图层 `terrain:vegetation` · [#227](https://github.com/GarfieldZHU/Pokeco/issues/227)

[神奥校对](sinnoh-survey.md) · 瓦片、近景、洞窟楼层与建筑 · [#154](https://github.com/GarfieldZHU/Pokeco/issues/154) · [#155](https://github.com/GarfieldZHU/Pokeco/issues/155) · [#156](https://github.com/GarfieldZHU/Pokeco/issues/156) · [#157](https://github.com/GarfieldZHU/Pokeco/issues/157)

[v20 地形清单](terrain-assets.md) 共 10 包 1,178 个文件。

## 发布与验收进度

[合并基线 509f0f2](https://github.com/GarfieldZHU/Pokeco/commit/509f0f2) 使用 API 1.14 和 v18 地形，包含[神奥逐栋审核](sinnoh-survey.md)、GPU 混合屋顶批次、避开 HUD 的标签布局和日语词典加载期间的地区名称。基线有 109 个视图、257 次定向转场、80 处共 320 栋外景。[钢铁岛勘测](sinnoh-survey.md)另增 1 个视图和 3 次转场。对比数量前先核对 [Pages 提交](https://garfieldzhu.github.io/Pokeco/release.json)。

[跨层审核](layered-atlas.md)已关闭 #59、#62。未完成的逐栋普查、楼层与设备验证见 #39、#156、#157。[GPU 实测](gpu-terrain.md)说明语义瓦片的质量限制，保留 Canvas2D 和高清地形。

v20 配套版本已补齐 [#210](https://github.com/GarfieldZHU/Pokeco/issues/210) 和 [#211](https://github.com/GarfieldZHU/Pokeco/issues/211) 的七处城镇校正及 #172 的冬季湿地。见[城镇验收](town-buildings.md)和[合众调查](kalos-unova-survey.md)。保留发布后复验，#172 另需实体手机记录。

| 顺序 | 地区工作 | 追踪 |
| --- | --- | --- |
| 1 | 合众五桥、季节湿地和黑色市／白色森林 | [#172](https://github.com/GarfieldZHU/Pokeco/issues/172)、[#181](https://github.com/GarfieldZHU/Pokeco/issues/181) |
| 2–5 | 卡洛斯、阿罗拉、伽勒尔、帕底亚 | [#173](https://github.com/GarfieldZHU/Pokeco/issues/173)、[#174](https://github.com/GarfieldZHU/Pokeco/issues/174)、[#175](https://github.com/GarfieldZHU/Pokeco/issues/175)、[#176](https://github.com/GarfieldZHU/Pokeco/issues/176) |

## 里程碑索引

[图鉴与生态分布交付排期](pokedex-ecology.md)

| 优先级 | 进度入口 | 交付目标 |
| --- | --- | --- |
| P0 | [#8](https://github.com/GarfieldZHU/Pokeco/issues/8) | 首次快照推送和 GitHub Actions 验证 |
| P1 | [#162](https://github.com/GarfieldZHU/Pokeco/issues/162) | [河湖与桥梁复核](terrain-texture-plan.md) |
| P1 | [#160](https://github.com/GarfieldZHU/Pokeco/issues/160) | [全国道路系统](road-system.md) · 分级路宽、地区材质、建筑与洞口衔接及验收计划 |
| P1 | [#2](https://github.com/GarfieldZHU/Pokeco/issues/2) | [图集 API](api.md)与[地图实施计划](map-design.md)，覆盖宿主、Wasm 和高阶功能 |
| P2 | [#125](https://github.com/GarfieldZHU/Pokeco/issues/125) | [昼夜系统](day-night-lighting.md) · 本地 1.14 候选，待发布验收 |
| P2 | [#221](https://github.com/GarfieldZHU/Pokeco/issues/221) | [湿岸、窗灯倒影与建筑接地](day-night-lighting.md) · 本地候选，待发布验收 |
| P2 | [#143](https://github.com/GarfieldZHU/Pokeco/issues/143) | [GPU 地形合成器与渲染分期优化](gpu-terrain.md) |
| P2 | [#149](https://github.com/GarfieldZHU/Pokeco/issues/149) | [紧凑空间查询索引与基准](spatial-index.md) |
| P1 | [#31](https://github.com/GarfieldZHU/Pokeco/issues/31) | 版本化 ESM、Wasm 几何、地图控制器、覆盖层和事件 |
| P1 | [#33](https://github.com/GarfieldZHU/Pokeco/issues/33) | 地图图层、空间查询、可控 iframe 和丰缘换层 |
| P2 | [#35](https://github.com/GarfieldZHU/Pokeco/issues/35) | 分版本路线规划、来源和覆盖范围 |
| P1 | [#3](https://github.com/GarfieldZHU/Pokeco/issues/3) | 关都、城都与跨区通路样板 |
| P1 | [#15](https://github.com/GarfieldZHU/Pokeco/issues/15) | [高细节地图扩建](atlas-expansion-plan.md)，按版本覆盖地区地物与完整路网 |
| P1 | [#39](https://github.com/GarfieldZHU/Pokeco/issues/39) | [《心金／魂银》关都—城都详图和版本地理登记](hgss-inventory.md) |
| P1 | [#96](https://github.com/GarfieldZHU/Pokeco/issues/96) | [地形纹理升级](terrain-texture-plan.md)，从城都—关都试点推广至各地区 |
| P1 | [#16](https://github.com/GarfieldZHU/Pokeco/issues/16) | [世界布局复核与总览重绘](world-geography.md)，#15 的首项交付 |
| P1 | [#28](https://github.com/GarfieldZHU/Pokeco/issues/28) | [《绿宝石》丰缘水面地图](hoenn-surface-plan.md)，城镇、路网与水域地形 |
| P1 | [#7](https://github.com/GarfieldZHU/Pokeco/issues/7) | 丰缘水下和帕底亚第零区图层 |
| P2 | [#44](https://github.com/GarfieldZHU/Pokeco/issues/44) | 补齐洞窟楼层与共用坐标的地下入口 |
| P2 | [#43](https://github.com/GarfieldZHU/Pokeco/issues/43) | 按版本与剧情扩建异空间入口和出口 |
| P2 | [#5](https://github.com/GarfieldZHU/Pokeco/issues/5) | 核心地区及 DLC 的逐版本覆盖 |
| P2 | [#6](https://github.com/GarfieldZHU/Pokeco/issues/6) | 版本化遭遇索引 |
| P2 | [#46](https://github.com/GarfieldZHU/Pokeco/issues/46) | 核对版本覆盖、补遭遇来源与地图坐标 |
| P2 | [#145](https://github.com/GarfieldZHU/Pokeco/issues/145) | 继续补齐真实版本遭遇来源及物种缺口 |
| P2 | [#146](https://github.com/GarfieldZHU/Pokeco/issues/146) | 逐版本审核并补绘遭遇地点 |
| P3 | [#4](https://github.com/GarfieldZHU/Pokeco/issues/4) | 外传、动画和卡牌舞台索引 |
| P3 | [#55](https://github.com/GarfieldZHU/Pokeco/issues/55) | 地图平面编辑器原型 |
| P3 | [#56](https://github.com/GarfieldZHU/Pokeco/issues/56) | 版本化地图数据对比与来源质量报告 |

先验收神奥地下层，再按地区检查水系、道路、建筑入口与夜灯。 [合众 #172](https://github.com/GarfieldZHU/Pokeco/issues/172) → [卡洛斯 #173](https://github.com/GarfieldZHU/Pokeco/issues/173) → [阿罗拉 #174](https://github.com/GarfieldZHU/Pokeco/issues/174) → [伽勒尔 #175](https://github.com/GarfieldZHU/Pokeco/issues/175) → [帕底亚 #176](https://github.com/GarfieldZHU/Pokeco/issues/176)

## 发布状态 · 2026-12-07

[#66](https://github.com/GarfieldZHU/Pokeco/pull/66) 的接缝修复已上线，通过 Chromium 桌面与窄屏验证，覆盖 81 个视图、183 条单向转接、17 个连续详图和两处城镇外景。接缝总表 [#67](https://github.com/GarfieldZHU/Pokeco/issues/67) 与全部十三个地区议题已关闭。生态定位 [#58](https://github.com/GarfieldZHU/Pokeco/issues/58) 与移动图鉴读数 [#60](https://github.com/GarfieldZHU/Pokeco/issues/60) 也已在线上 Demo 验收。[CI 与 Pages](https://github.com/GarfieldZHU/Pokeco/actions/runs/47718389343)

线上 `56a680a` 已通过 83 个视图和 189 条转接的检查。可选编辑器、版本差异报告及图鉴版本研究均通过发布验收，#55、#56 和 #61 已关闭。[CI 与 Pages](https://github.com/GarfieldZHU/Pokeco/actions/runs/47838180914)

[地图与掌上图鉴体验审核](atlas-dex-experience.md)

| 优先级 | 开放事项 | 范围 |
| --- | --- | --- |
| P1 | [#63](https://github.com/GarfieldZHU/Pokeco/issues/63) | 地图索引、版本和缩放体验 |
| P1 | [#96](https://github.com/GarfieldZHU/Pokeco/issues/96) | HGSS 纹理接入、切片接缝和性能验收 |
| P2 | [#138](https://github.com/GarfieldZHU/Pokeco/issues/138) | [ORAS 丰缘地理校准](hoenn-surface-plan.md)，v16 线上及路线验收 |
| P2 | [#140](https://github.com/GarfieldZHU/Pokeco/issues/140) | [HGSS 海岸与地标](terrain-texture-plan.md#hgss-海岸与地标复核--140)，四岛、山崖与地标已在本地重烘，待发布及线上验收 |
| P2 | [#168](https://github.com/GarfieldZHU/Pokeco/issues/168) · [#170](https://github.com/GarfieldZHU/Pokeco/issues/170) | 合众五桥与水流号两港已本地修复，待发布复验 |
| P2 | [#141](https://github.com/GarfieldZHU/Pokeco/issues/141) | [瀑布材质](terrain-material-guide.md)，v16 线上验收 |
| P2 | [#142](https://github.com/GarfieldZHU/Pokeco/issues/142) | [连通水系](terrain-material-guide.md)，v16 线上验收 |
| P2 | [#5](https://github.com/GarfieldZHU/Pokeco/issues/5) | 逐版本地区及 DLC 覆盖 |
| P2 | [#15](https://github.com/GarfieldZHU/Pokeco/issues/15) | 地区制图扩建 |
| P2 | [#39](https://github.com/GarfieldZHU/Pokeco/issues/39) | 心金魂银外景、局部入口和实体设备核验 |
| P2 | [#46](https://github.com/GarfieldZHU/Pokeco/issues/46) | 遭遇资料与落点缺口 |
| P2 | [#50](https://github.com/GarfieldZHU/Pokeco/issues/50) | 生态术语和多语覆盖 |
| P2 | [#59](https://github.com/GarfieldZHU/Pokeco/issues/59) | 动态异空间入口 |

| P2 | [#62](https://github.com/GarfieldZHU/Pokeco/issues/62) | 剩余水下变体和深层房间 |
| P2 | [#108](https://github.com/GarfieldZHU/Pokeco/issues/108) | [模块化应用和构建架构](design.md#web-方案) |
