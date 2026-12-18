# 《心金／魂银》地区清单

[English](../../docs/hgss-inventory.md) | 中文 · [扩建计划](atlas-expansion-plan.md) · [地理登记表](hgss-register.md) · [#39](https://github.com/GarfieldZHU/Pokeco/issues/39)

首个地区地图以《心金／魂银》共有的地理为基线，对应 PokéAPI 版本组 10、版本 15 和 16。[版本清单](../../data/world/editions/hgss.json)记录地点、通路关系与来源。现有[边界详图](../../data/world/scenes.json)以独立的 160 × 96 格绘制了其中一部分。

| 已核对范围 | 城都 | 关都 |
| --- | --- | --- |
| 城镇 | 10／10 已入库 | 10／10 已入库 |
| 编号道路和水道 | 20／20 已入库，29 至 48 号 | 27／27 已入库，1 至 28 号中排除 23 号 |
| 其他要素 | 部分地标、地形通道与换乘设施 | 部分地标、地形通道与换乘设施 |
| 地形与细部入口 | 海岸、地形高差、城镇街道、细支路及设施入口仍待绘制与核对 | 与城都相同 |

现有地图含 161 个命名要素，其中包括全部 20 个城镇及 47 条独立编号道路。166 个节点、183 个分段在忽略方向和通行条件时组成连通图。逐项来源、接入方式及例外见[地图数据登记表](hgss-register.md)。另有 17 个洞窟内部、场馆分区或活动区域已登记。次要入口、街道、建筑室内和逐楼层路网仍需核实与绘制。

## 版本处理

| 要素 | 处理方式和依据 |
| --- | --- |
| 27 号道路与都城瀑布 | 从若叶镇冲浪到西入口。洞内通路连接东西入口，记录冲浪与攀瀑要求。东段通往 26 号道路和宝可梦联盟接待大门。总览上已有的两个标记对应版本清单中的同一条道路。[城都官方指南](https://www.pokemon.jp/special/moyadoga/guide/world2.html) · [都城瀑布](https://bulbapedia.bulbagarden.net/wiki/Tohjo_Falls) · [27 号道路](https://www.serebii.net/pokearth/kanto/route27.shtml) |
| 23 号道路与石英高原 | 重制版将高原前的短路段并入石英高原。接待大门经冠军之路通往高原，另有 28 号道路前往白银山。[23 号道路](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_23) · [接待大门](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9mon_League_Reception_Gate) |
| 关都地下及海路 | 5、6 号道路之间有地下通路，7、8 号道路之间的通路关闭。双子岛把 20 号水道分成两段，两侧水路各有入口，由洞内段相连。[命名通路索引](https://bulbapedia.bulbagarden.net/wiki/List_of_routes#Named_routes) · [20 号道路第四世代资料](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_20#Generation_IV) |
| 47 号道路与狩猎地带 | 断崖洞窟连通 47 号道路的三层。上层通往 48 号道路和狩猎地带关口，下层通往埋没之塔一侧。[47 号道路](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_47) · [狩猎地带关口](https://bulbapedia.bulbagarden.net/wiki/Safari_Zone_Gate) |
| 铁路与渡船 | 磁浮列车连接满金市与金黄市车站，需恢复发电厂供电并取得车票。水流号连接浅葱港与枯叶港，需通过城都联盟并取得船票，首航之后按船期运行。32 号道路上方经过的轨道与道路之间无换乘节点。[磁浮列车](https://bulbapedia.bulbagarden.net/wiki/Magnet_Train) · [水流号](https://bulbapedia.bulbagarden.net/wiki/S.S._Aqua) |

《金／银／水晶版》共享大体布局，通道和设施的版本差异需要单独核对。初代、《火红／叶绿》和《Let's Go!》的关都可达范围各异。计步器路线及神都遗迹等事件场景独立登记。[重制版差异](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9mon_HeartGold_and_SoulSilver_Versions) · [版本与插图参考](region-coverage.md)

关都南岸采用同一版本格网。21 号水路从真新镇南岸通往红莲岛，20 号道路在本图集使用红莲岛火山口至双子岛东南洞口的地下连接、双子岛东南至西北的洞内通路、出洞后通往东岸的直线砂道以及东侧冲浪段，东南洞口另有往返人字岛的冲浪与步行支线，19 号水路在浅红市南边入海。步行接驳与冲浪以绘制的岸边格为界。红莲岛的火山地貌、水深带及水流号的外海走向属于本图集的示意表达，版本路网保留两个港口节点及船票条件。[《心金／魂银》关都南岸攻略](https://bulbapedia.bulbagarden.net/wiki/Appendix%3AHeartGold_and_SoulSilver_walkthrough/Section_27) · [水流号](https://bulbapedia.bulbagarden.net/wiki/S.S._Aqua)

## 数据契约

| 记录 | 字段及校验 |
| --- | --- |
| 版本 | 稳定 ID、覆盖地区、一个上游版本组和相应的发行版本 ID。 |
| 地点 | 稳定的 `region/id`、中英文名、类别及来源键。使用 `overview` 和 `overview_aliases` 对应现有总览 ID。 |
| 图节点 | 为入口、车站、港口或交叉口分配稳定 ID。同一地点可以有多个入口。共享节点 ID 表示连通。 |
| 通路与路径 | 每条通路关联命名道路、连接通道或交通服务。有序路径声明通行方式、方向状态和已核对的前置条件。相邻节点组成分段。`unreviewed` 表示方向待核查。节点及路径拐点的格网坐标由后续几何数据独立赋值。 |
| 排除项 | 记录本版本排除要素的双语理由和证据。同一 ID 只能在清单或排除项中出现。 |

Rust 在静态构建前校验记录标识、来源、分段端点、换乘方式及现有总览引用。测试核对《心金／魂银》城镇和道路数量、都城瀑布穿行，以及立体交叉处铁路与道路的独立性。

## 地区与局部地图

768 × 512 格的[地区布局](../../data/world/regional-layouts/hgss.json)独立定义原创地形轮廓、节点位置和路径拐点。构建器将布局与核对过的通路拓扑结合，输出 `dist/regions/hgss.json`。道路在共享节点衔接，拐点仅用于绘制。试点绘制全部编号道路及已核对的部分连接，海岸、山势和道路形状均为示意。

在世界总览双击城都或关都可进入地区地图。侧栏可以搜索地点、查看来源。双击都城瀑布等收录在边界详图中的地点，可以进入局部格网。缩到最小后继续缩小或按 Escape 可返回世界总览。地区地图按需加载，画布尺寸随视窗调整。

## 版本核查补充

| 要素 | 实现与依据 |
| --- | --- |
| 桔梗市及 31、32 号道路 | 31 号道路由东侧经过黑暗穴入口接近桔梗市。32 号道路从南侧出城，在剧情关卡前向西分出阿露福遗迹支路。继续前往互连洞需要飞翼徽章与波克比的蛋。近景采用版本地表与原有的塔和道馆坐标，为四座有出处的建筑绘制原创屋顶。 [心金魂银攻略第 3 章](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_3) · [32 号道路门槛](https://mobile.psypokes.com/hgss/walkthrough.php?part=1) |
| 桧皮镇、33 号道路和栎树林 | 33 号道路连接互连洞与桧皮镇。穿越栎树林需获得昆虫徽章，并找回大葱鸭后使用居合斩。近景在钢铁的家和桧皮道馆原有锚点增加原创屋顶，沿用城镇通路、地形边界和呆呆兽之井入口。街巷与建筑室内仍待勘查。 [心金魂银攻略第 4 章](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_4) · [第 5 章](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_5) |
| 35—36 号道路、自然公园和全能竞技赛会场 | 公园和会场共用 35 号道路的关口。捷径另连 36 号道路，须用居合斩。树才怪所在路口和遗迹入口分别记录。 [35 号道路](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_35) · [流程第 7 段](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_7) |
| 45—46 号道路 | 45 号道路的主下坡只能南行。46 号道路下段记录落差方向，并保留黑暗穴的独立入口。 [45 号道路](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_45) · [46 号道路](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_46) |
| 16—18 号道路 | 关口之间要求自行车，城镇侧的外部路段可步行。17 号道路以跨海自行车道绘制。 [流程第 22 段](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_22) |
| 41、47—48 号道路 | 四座漩涡列岛各有入口，注明冲浪与潮旋。47 号道路线保留阶地、断崖洞窟与埋没之塔的冲浪和攀岩段。 [41 号道路](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_41) · [流程第 31 段](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_31) |
| 关都设施版本 | 石英高原保留冠军之路北口到联盟的步道；浅红市绘制伙伴公园；红莲道馆的有效入口位于双子岛。 [23 号道路](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_23) · [伙伴公园](https://bulbapedia.bulbagarden.net/wiki/Pal_Park) · [流程第 27 段](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_HeartGold_and_SoulSilver/Part_27) |

## 游戏视野尺度

详图以 16 像素为逻辑格宽，缩放上限以约 16 × 12 格框定。宽屏或竖屏额外空间保留更多可见格。它是以 Nintendo DS 上屏分辨率为参考的图集尺度，三维视角和地形均采用 Pokéco 自己的呈现方式。[Nintendo DS 硬件资料](https://www.sec.gov/Archives/edgar/vprr/0404/04045161.pdf#page=3)

从地区图双击 29 号道路、17 号道路、双子岛或 47 号道路，可以进入原创局部格网。城都—关都边界详图仍可从都城瀑布进入。大比例查看地区图时显示「局部详图施工中」。暂无地区图的其他核心地区放大后也显示同样的提示。

目前的详细场景覆盖若叶镇至吉花市、自行车道、红莲岛与双子岛水路、湛蓝市至狩猎地带，以及既有边界图。完整的城镇街道、建筑室内、洞穴分层、瀑布和次要支线仍由 [#39](https://github.com/GarfieldZHU/Pokeco/issues/39) 追踪；其他地区按 [#15](https://github.com/GarfieldZHU/Pokeco/issues/15) 逐一展开。

## 视窗地形

构建先按顺序把地形多边形绘入全局格网，再生成 96 个 64 × 64 格分块。各块按行记录同类地形的连续长度。缩放至每格 4 个 CSS 像素时，浏览器按视窗加载分块，最多同时请求 4 个，移出视窗时取消未完成请求。缓存最多保留 36 张小型栅格。道路始终在地形上统一绘制，分块加载时道路拓扑与端点仍可见。资源加载中或失败时保留地区轮廓。

应用、世界地图和 Wasm 经 gzip 压缩后合计约 37 KiB。按需加载的地区清单约 9.3 KiB，全部 96 个压缩地形块合计约 11.9 KiB。36 张 64 × 64 格缓存的解码 RGBA 像素合计 576 KiB，浏览器额外开销另计。测试覆盖分块接缝与请求取消。桌面和手机实机帧耗时和地形细节仍待复核。
