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
