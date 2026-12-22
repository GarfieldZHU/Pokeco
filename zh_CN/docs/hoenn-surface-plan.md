# 丰缘水面地图与地区扩建

[English](../../docs/hoenn-surface-plan.md) | 中文 · [地图扩建](atlas-expansion-plan.md) · [追踪 Issue #28](https://github.com/GarfieldZHU/Pokeco/issues/28)

世界总览原先只有 3 个丰缘地点，现有《绿宝石》清单已收录 16 个城镇与 101–134 号道路。首张水面地区图把这批数据接入 Demo，同时让世界总览保持易读。采用北向上的 896 × 576 格原创示意地形。海岸细节、水深边界、距离和道路长度均为示意尺度。

| 阶段 | 交付内容 | 验收 | 进度入口 |
| --- | --- | --- | --- |
| 1. 《绿宝石》水面 | 上线地区图和地点搜索，按通行方式和水域类别区分显示。 | 16/16 个城镇、34/34 条编号道路可浏览。核验 110 号道路的上下两条线、烟囱山的方向规则、五处海上道路潜水点，并检查地区缩放和地形分块缩放。 | [#28](https://github.com/GarfieldZHU/Pokeco/issues/28) |
| 2. 丰缘局部详图 | 绘制五处已核对海路的海底、琉璃市水下入口、废弃船、海底洞窟、布告石室与可查的水面支路。 | 校验独立室内坐标、下潜与浮出连接。自行车门禁、桥梁岔口、支路、潮汐、洋流和通行条件通过复核后再标记几何为已审核。 | [#7](https://github.com/GarfieldZHU/Pokeco/issues/7) · [#15](https://github.com/GarfieldZHU/Pokeco/issues/15) |
| 3. 其余核心地区 | 逐个版本核对城镇、地标和路网，继续完善城都—关都的支路和局部入口。 | 按版本和类型记录应有、已绘、待核数量。每个版本单独交付，验收地形、路网连续性和桌面与移动端导航。 | [#15](https://github.com/GarfieldZHU/Pokeco/issues/15) · [#5](https://github.com/GarfieldZHU/Pokeco/issues/5) |

## 第一阶段的地形与通行

| 要素 | 数据与展示 | 依据 |
| --- | --- | --- |
| 110 号道路 | 地面步道通往 103 号道路。架空的海滨自行车道以两座独立闸口为端点，骑行需要自行车。只在两端通过引道接入步行路网。 | [110 号道路](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_110) · [《绿宝石》攻略](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Emerald/Part_4#Route_110) |
| 烟囱山与 112 号道路 | 缆车连接南部山脚站和山顶。凹凸山道可徒步下行，上行需越野自行车。112 号道路的北段在 113 号道路附近接入 111 号道路。 | [烟囱山](https://bulbapedia.bulbagarden.net/wiki/Mt._Chimney) · [112 号道路](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_112) · [《绿宝石》攻略](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Emerald/Part_12#Jagged_Pass) |
| 近岸浅水与潜水深水区 | 近岸浅海与外海独立绘制，124、126、127、128、134 号道路的潜水点位于深色水域。水面保留标记，跨层连接保存在版本路网中。 | [各版本水下地点](https://bulbapedia.bulbagarden.net/wiki/Underwater#Locations) · [134 号道路](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_134) |
| 内陆及封闭水域 | 河道和水道用于表示地上水路。120 号道路湖泊可冲浪到达天旱洞窟。琉璃市的火山口海水从水下进入，采用单独类别。城都愤怒之湖使用内陆湖泊属性。 | [天旱洞窟](https://bulbapedia.bulbagarden.net/wiki/Scorched_Slab) · [琉璃市地理](https://bulbapedia.bulbagarden.net/wiki/Sootopolis_City#Geography) |
| 工程参考 | alohayo-world 将海底地形、水体连通性与通行拆开。Pokéco 先以按版本编排的多边形和独立路网表达。等后续版本确有需要，再评估连续水深和自动水盆分类。 | [alohayo-world GIS 设计](https://github.com/GarfieldZHU/alohayo-world/blob/bd1c8e1bcffdc98984e72db0e908a81dea2da44e/docs/GIS_FOUNDATIONS.md#bathymetry-and-waterbodies) |

[版本清单](../../data/world/editions/emerald.json)存放名称、来源、通行条件和边。[水面布局](../../data/world/regional-layouts/emerald.json)仅保存水面节点坐标、依序覆盖的地形块和已单独检查的路线转折点。Rust 编译水面图和 126 个地形分块。浏览器的概览轮廓与分块使用同一套配色。水面只绘制两端都在水面层的线段。颜色区分地形，具体可通行转换由路网定义。

复核时从世界总览打开丰缘，或在地区索引按 Enter。搜索 `110`、`凹凸山道` 和 `126号道路潜水入口`，确认结果能够聚焦位置。检查 110 号道路闸口以及 126 号道路水域在分块加载前后的显示，返回世界总览后再打开城都—关都地图。线上验收还需覆盖窄屏，并在 #28 和 #15 记录发布版本及剩余问题。

## ORAS 地理校准 · #138

[#138](https://github.com/GarfieldZHU/Pokeco/issues/138) 以《欧米伽红宝石／阿尔法蓝宝石》作为丰缘共用地表的地理参考。版图仍为原创示意尺度，沿用已注册的 `emerald` 地区标识及历史版本清单，保留现有场景转接语义。

| 地点 | 校准位置与通行方式 | 依据 |
| --- | --- | --- |
| 送神山 | 121 与 123 号道路之间的 122 号水道孤岛。沿岛屿西侧冲浪，从南岸登陆后沿折返山路登顶。南侧水面岔口也可继续前往 123 号道路。 | [ORAS 攻略](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pokémon_Omega_Ruby_and_Alpha_Sapphire/Part_12) |
| 天气研究所 | 移至 119 号道路河西岸 [431, 157]。路线经过两处桥梁，从研究所附近的北桥向东前往茵郁市。 | [119 号道路](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_119) |
| 沙漠遗迹、新紫堇 | 加宽 111 号道路沙漠，南端遗迹坐标 [394, 175]。新紫堇位于自行车道以东的小型离岸岛，从 110 号道路冲浪抵达。 | [111 号道路](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_111) · [新紫堇](https://bulbapedia.bulbagarden.net/wiki/New_Mauville) |
| 暮水镇 | 水下珊瑚礁群保留东西冲浪通道，木筏与房屋后续由建筑图层表达。 | [暮水镇](https://bulbapedia.bulbagarden.net/wiki/Pacifidlog_Town) |
| 琉璃市、126 号水路 | 收敛环形陨石坑山体。下潜点 [638, 361] 与注册海底入口位于潟湖西南侧，冲浪绕过环形山。 | [126 号水路](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_126) |
| 彩悠市 | 南北向花海高地，南端设置瀑布，攀瀑后经冠军之路通往北端联盟锚点。 | [ORAS 攻略](https://bulbapedia.bulbagarden.net/wiki/Appendix:Omega_Ruby_and_Alpha_Sapphire_walkthrough/Section_21) |
| 南方孤岛 | 大陆南侧示意岛屿，接入绿宝石无限船票渡轮。ORAS 的剧情飞行和凯那市乘船需由独立版本路线图表达。 | [南方孤岛](https://bulbapedia.bulbagarden.net/wiki/Southern_Island) |

现有版本与后续 ORAS 版本的地理对应关系。

| 绿宝石 | ORAS | 共用地表锚点 |
| --- | --- | --- |
| 废弃船 | [海紫堇](https://bulbapedia.bulbagarden.net/wiki/Sea_Mauville) | [292, 447]，108 号水路北侧 |
| 对战开拓区 | [对战度假地](https://bulbapedia.bulbagarden.net/wiki/Battle_Resort) | [819, 478]，丰缘南部外海 |

版本对应关系用于地理定位。ORAS 特有的室内、遭遇点、事件及路线仍需单独核对。地形更新已发布至 [terrain-assets-v16](https://github.com/GarfieldZHU/Pokeco/releases/tag/terrain-assets-v16)，对应代码及清单尚待 Pages 部署。

### ORAS 水路及送神山深化（v16）

- 送神山山体覆盖岛屿主体，南岸登陆、沿西侧冲浪、东侧礁石阻拦绕行。山路逐步上升至山顶石质平台，平台预留两座宝珠石座。南侧水面岔口独立连接 123 号道路。宝珠为地图装饰，不表示剧情状态。依据 [122 号水路](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_122) 与[送神山](https://bulbapedia.bulbagarden.net/wiki/Mt._Pyre)。
- [105](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_105)–[109](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_109) 号水路补西侧六座大小岛屿及经大型沙洲通往小岛洞穴的支线，108 号保留通行主水路及登船支线。校准岸上登陆点。
- [124](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_124)–[128](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_128) 号水路补东北双岛、浅滩和岛间水道，保留潜水区。124 号直接东西通行，126 号作为南向分支。浅滩洞穴从绿岭市北侧冲浪进入，并同步涨退潮场景配准。
- [129](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_129)–[134](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_134) 号水路采用间隔分布的沙洲和礁石群，天空之柱通过曲折水道接入。132–134 号保留向西的洋流通行，注册下潜点保持配准。

[礁石布局](../../scripts/hoenn-terrain.ts)使用原创地图坐标，允许在小范围内调整。烘焙检查礁石完整覆盖范围处于实际浅水，并避开原始路线及圆角后可见线路。v16 同时包含 #141 与 #142 的流星瀑布、114／119／104／122 号道路水系及彩悠市南端瀑布。关联 Issue 待 Pages 实际部署验收后关闭。
