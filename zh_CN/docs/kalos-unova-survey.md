# 卡洛斯与合众地表校对

[English](../../docs/kalos-unova-survey.md) | 中文 · [建筑](town-buildings.md) · [资产暂存](terrain-assets.md)

## 地图表达范围

《X／Y》16 个聚落共登记 54 栋代表性外景。[建筑清单](../../data/world/town-buildings.json)逐栋关联地点资料。占地、门位、色彩、灯位、绿化和铺装由本项目设计，未打包游戏原图。v20 清单关联 #172、#173、#211。

- [《X／Y》密阿雷市](https://bulbapedia.bulbagarden.net/wiki/Lumiose_City)决定五门、四条大道、环道、设施和顺时针排列。车站位于东侧，顺时针经过 16 号门后可达，搭车仍需 TMV 车票。[中文名称参考](https://wiki.52poke.com/wiki/密阿雷市)。
- [《传说 Z-A》官方鸟瞰图](https://legends.pokemon.com/en-us/story-world/lumiose-city)用于估计中央广场留白、南侧两片绿地、滨水绿化和屋顶色调。[四季运河](https://bulbapedia.bulbagarden.net/wiki/Saison_Canal)从广场下方穿过，地表画出两段明渠和四座独立桥面。塔下暗渠不另设可通行入口。屋顶、野生特区、改建和剧情变化保留在独立版本中。
- 北侧与南侧大道围绕棱镜塔形成近圆形环路。《X／Y》的地图绘制、底图烘焙和道路拾取共用圆弧算法。五段直角折线提供路网坐标，圆弧经过五座城门，环路上的两座桥也沿同一曲线铺设。独立的 Z-A 城区图以中央广场为圆心绘制地面外缘，保留自己的街区坐标。《X／Y》环道半径 21 格、城区半径 31.5 格，Z-A 外缘半径 56 格，均为示意比例。
- [棱镜塔](https://bulbapedia.bulbagarden.net/wiki/Prism_Tower)保持《X／Y》道馆锚点 (448,264)。图面占地 4.8 × 6 格，正门在南侧三格与城市节点相接。外张塔冠、两面玻璃、交叉骨架、塔脚和三处灯位复用 32–1024 px 缓存。相对其他立面适当夸大塔高，缩小时简化格栅。美术馆、车站、酒店和研究所分别绘制屋顶。
- [百刻市](https://bulbapedia.bulbagarden.net/wiki/Anistar_City)以湖上干燥平台的圆角边界限制建筑和道路。[香薰市](https://bulbapedia.bulbagarden.net/wiki/Laverre_City)与[映雪市](https://bulbapedia.bulbagarden.net/wiki/Snowbelle_City)分别绘制树屋和冰晶道馆。[名水镇](https://bulbapedia.bulbagarden.net/wiki/Aquacorde_Town)使用回复店，不虚设宝可梦中心。
- 《黑／白》[雪花湿地](https://bulbapedia.bulbagarden.net/wiki/Moor_of_Icirrus)入口在 8 号道路北侧，分岔与地标同在第 305 列。浅水和树桩避开可走通道。冬季滑冰机制、室内和逐户普查仍待后续验证。

[8 号道路](https://bulbapedia.bulbagarden.net/wiki/Unova_Route_8)和雪花湿地的浅水冬季结冰。项目按示意比例绘制 13 组水洼，`typescript/icirrus.ts` 的深度函数同时供烘焙与可选的冬季图层使用。冰面首次启用时生成一张 288 × 216 的局部缓存，沿湿地轮廓裁切，位于道路下方。切换方法见 [API](api.md)。

## 密阿雷市沿街建筑

《X／Y》城区有 36 栋可交互外景。上轮新增试炼屋、密阿雷出版社、ID 抽奖中心、石头馆、果汁馆、包厢沙龙、鼎极餐馆和七家咖啡店。名称和街区参考[《X／Y》街道名录](https://bulbapedia.bulbagarden.net/wiki/Lumiose_City)、[中文城市索引](https://wiki.52poke.com/wiki/密阿雷市)及[日文商店清单](https://pente.koro-pokemon.com/xy/map-miare-city.shtml)。地块按环路比例压缩。《X／Y》车站保留在东侧，独立的 Z-A 场景仍使用南站。

棱镜塔周围预留半径 5.35 格的广场，门前路连接实时路网。屋顶、珐琅招牌和店面采用原创矢量立面，复用多级缓存。烘焙行道树和景观水池前检查建筑占地、道路曲线与运河净距。水池仅作装饰，不增加水路。关闭建筑图层时保留地面景观。

## 线上验收

```sh
base=https://garfieldzhu.github.io/Pokeco/
node scripts/check-town-approaches.ts "$base"
node scripts/check-unova-editions.ts --base="$base"
node scripts/check-unova-preview.ts --base="$base"
node scripts/check-unova-preview.ts --base="$base" --kalos
```

## 本地验证

先按[资产管理](terrain-assets.md)准备本地暂存目录。首次构建允许矢量回退，最终严格构建必须匹配贴图。集中发布前不改线上清单。

```sh
export POKECO_TERRAIN_STAGE=1
pnpm run build
node scripts/bake-hgss.ts --sheet black-white
node scripts/bake-hgss.ts --sheet x-y
CI=1 pnpm run build
node scripts/check-terrain-seams.ts
node scripts/check-town-approaches.ts
node scripts/check-unova-preview.ts
node scripts/check-unova-preview.ts --kalos
```

在 `target/kalos-review/` 和 `target/unova-review/` 复核两种渲染路径、三档宽度、灯光重置、广场不透明度、四座桥和棱镜塔入口。浏览器窄屏结果不代表实体手机性能。

### 密阿雷街区复核

《X／Y》再增谱通餐馆、宝可美容沙龙馆、帅哥侦探事务所和时髦、汪汪、回旋、英俊、牵绊、龙卷风六家咖啡馆，均有独立门前道路与三语名称。《Z-A》独立城区参考[官方城市介绍](https://legends.pokemon.com/en-us/story-world/lumiose-city)、[绿色区资料](https://bulbapedia.bulbagarden.net/wiki/Vert_District)和[Ｚ酒店资料](https://bulbapedia.bulbagarden.net/wiki/Hotel_Z)。南站与宝可梦中心隔街相望，Ｚ酒店位于支路，五色广场环绕棱镜塔。

城区绘制 8 栋地标或服务建筑和 36 栋示意街屋，仅原有场景锚点可选中。建筑尺寸、立面、花园、运河曲线和支路均为项目原创示意。调整时请同步修改 `typescript/lumiose-districts.ts` 的地块和 `data/world/scenes.json` 的关联锚点。场景路网保留有资料支持的行程，装饰街道不增加可通行关系。浏览器按每格每轴 8 个采样点栅格化实际道路，从中央广场逐栋验证门口连通性，并检查水面与道路侵占。入口圆头和塔下广场为预留区域。
