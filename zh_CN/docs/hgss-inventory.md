# 《心金／魂银》地区清单

[English](../../docs/hgss-inventory.md) | 中文 · [扩建计划](atlas-expansion-plan.md) · [Issue #3](https://github.com/GarfieldZHU/Pokeco/issues/3)

首个地区地图以《心金／魂银》共有的地理为基线，对应 PokéAPI 版本组 10、版本 15 和 16。[版本清单](../../data/world/editions/hgss.json)记录地点、通路关系与来源。现有[边界详图](../../data/world/scenes.json)以独立的 160 × 96 格绘制了其中一部分。

| 已核对范围 | 城都 | 关都 |
| --- | --- | --- |
| 城镇 | 10／10 已入库 | 10／10 已入库 |
| 编号道路和水道 | 20／20 已入库，29 至 48 号 | 27／27 已入库，1 至 28 号中排除 23 号 |
| 其他要素 | 部分地标、地形通道与换乘设施 | 部分地标、地形通道与换乘设施 |
| 地形与细部入口 | 海岸、地形高差、城镇街道、细支路及设施入口仍待绘制与核对 | 与城都相同 |

清单含 107 个命名要素，其中 47 条为编号道路。忽略方向和解锁条件检查连通性时，87 个节点和 103 个分段构成一张连通图。节点包括用于地区级表达的代表点及已核对的部分连接。建筑、门楼、路线支路、单向坡道和解锁细节仍待逐项核对。[城都官方指南](https://www.pokemon.jp/special/moyadoga/guide/world2.html) · [关都官方指南](https://www.pokemon.jp/special/moyadoga/guide/world1.html) · [城都地点索引](https://bulbapedia.bulbagarden.net/wiki/Johto#Locations) · [关都地点索引](https://bulbapedia.bulbagarden.net/wiki/Kanto#Locations) · [道路索引](https://bulbapedia.bulbagarden.net/wiki/List_of_routes)

## 版本处理

| 要素 | 处理方式和依据 |
| --- | --- |
| 27 号道路与都城瀑布 | 从若叶镇冲浪到西入口。洞内通路连接东西入口，记录冲浪与攀瀑要求。东段通往 26 号道路和宝可梦联盟接待大门。总览上已有的两个标记对应版本清单中的同一条道路。[城都官方指南](https://www.pokemon.jp/special/moyadoga/guide/world2.html) · [都城瀑布](https://bulbapedia.bulbagarden.net/wiki/Tohjo_Falls) · [27 号道路](https://www.serebii.net/pokearth/kanto/route27.shtml) |
| 23 号道路与石英高原 | 重制版将高原前的短路段并入石英高原。接待大门经冠军之路通往高原，另有 28 号道路前往白银山。[23 号道路](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_23) · [接待大门](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9mon_League_Reception_Gate) |
| 关都地下及海路 | 5、6 号道路之间有地下通路，7、8 号道路之间的通路关闭。双子岛把 20 号水道分成两段，两侧水路各有入口，由洞内段相连。[命名通路索引](https://bulbapedia.bulbagarden.net/wiki/List_of_routes#Named_routes) · [20 号道路第四世代资料](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_20#Generation_IV) |
| 47 号道路与狩猎地带 | 断崖洞窟连通 47 号道路的三层。上层通往 48 号道路和狩猎地带关口，下层通往埋没之塔一侧。[47 号道路](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_47) · [狩猎地带关口](https://bulbapedia.bulbagarden.net/wiki/Safari_Zone_Gate) |
| 铁路与渡船 | 磁浮列车连接满金市与金黄市车站，需恢复发电厂供电并取得车票。水流号连接浅葱港与枯叶港，需通过城都联盟并取得船票，首航之后按船期运行。32 号道路上方经过的轨道与道路之间无换乘节点。[磁浮列车](https://bulbapedia.bulbagarden.net/wiki/Magnet_Train) · [水流号](https://bulbapedia.bulbagarden.net/wiki/S.S._Aqua) |

《金／银／水晶版》共享大体布局，通道和设施的版本差异需要单独核对。初代、《火红／叶绿》和《Let's Go!》的关都可达范围各异。计步器路线及神都遗迹等事件场景独立登记。[重制版差异](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9mon_HeartGold_and_SoulSilver_Versions) · [版本与插图参考](region-coverage.md)

## 数据契约

| 记录 | 字段及校验 |
| --- | --- |
| 版本 | 稳定 ID、覆盖地区、一个上游版本组和相应的发行版本 ID。 |
| 地点 | 稳定的 `region/id`、中英文名、类别及来源键。使用 `overview` 和 `overview_aliases` 对应现有总览 ID。 |
| 图节点 | 为入口、车站、港口或交叉口分配稳定 ID。同一地点可以有多个入口。共享节点 ID 表示连通。 |
| 通路与路径 | 每条通路关联命名道路、连接通道或交通服务。有序路径声明通行方式、方向状态和已核对的前置条件。相邻节点组成分段。`unreviewed` 表示方向待核查。节点及路径拐点的格网坐标由后续几何数据独立赋值。 |
| 排除项 | 记录本版本排除要素的双语理由和证据。同一 ID 只能在清单或排除项中出现。 |

Rust 在静态构建前校验记录标识、来源、分段端点、换乘方式及现有总览引用。测试核对《心金／魂银》城镇和道路数量、都城瀑布穿行，以及立体交叉处铁路与道路的独立性。

## 地区地图试点

768 × 512 格的[地区布局](../../data/world/regional-layouts/hgss.json)独立定义原创地形轮廓、节点位置和路径拐点。构建器将布局与核对过的通路拓扑结合，输出 `dist/regions/hgss.json`。道路在共享节点衔接，拐点仅用于绘制。试点绘制全部编号道路及已核对的部分连接，海岸、山势和道路形状均为示意。

在世界总览双击城都或关都可进入地区地图。侧栏可以搜索地点、查看来源。双击都城瀑布等收录在边界详图中的地点，可以进入局部格网。缩到最小后继续缩小或按 Escape 可返回世界总览。地区地图按需加载，画布尺寸随视窗调整。

## 视窗地形

构建先按顺序把地形多边形绘入全局格网，再生成 96 个 64 × 64 格分块。各块按行记录同类地形的连续长度。缩放至每格 4 个 CSS 像素时，浏览器按视窗加载分块，最多同时请求 4 个，移出视窗时取消未完成请求。缓存最多保留 36 张小型栅格。道路始终在地形上统一绘制，分块加载时道路拓扑与端点仍可见。资源加载中或失败时保留地区轮廓。

应用、世界地图和 Wasm 经 gzip 压缩后合计约 37 KiB。按需加载的地区清单约 6 KiB，全部 96 个压缩地形块合计约 11 KiB。36 张 64 × 64 格缓存的解码 RGBA 像素合计 576 KiB，浏览器额外开销另计。测试覆盖分块接缝与请求取消。桌面和手机实机帧耗时和地形细节仍待复核。
