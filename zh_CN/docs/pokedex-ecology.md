# 图鉴改版与生态分布

[English](../../docs/pokedex-ecology.md) | 中文 · [项目路线图](issue-roadmap.md) · [遭遇数据 #6](https://github.com/GarfieldZHU/Pokeco/issues/6)

## 交付排期

日期是开发检查点。发布以数据审核、CI 通过及默认分支部署为准。

| 目标日期 | 交付内容 | 验收 |
| --- | --- | --- |
| 2026 年 12 月 5–7 日 | 图鉴改版与共用生态浏览器，提供独立的线路规划 API。 | 资料、分布、招式可切换。图鉴能定位地点，地图能返回物种图鉴。两套索引逐条对齐快照，覆盖桌面、360 px、键盘和触屏。验证已核实路线、未满足条件和覆盖缺口。[#6](https://github.com/GarfieldZHU/Pokeco/issues/6) · [#35](https://github.com/GarfieldZHU/Pokeco/issues/35) |
| 12 月 8–11 日 | 核对数据缺口、补有资料的地点坐标，并按版本资料扩展路由。 | 按版本和地区报告缺口，逐个核实新增落点和路段。[#46](https://github.com/GarfieldZHU/Pokeco/issues/46) |
| 12 月 12–18 日 | 继续补绘地下、水下和异空间图层。 | 按版本验证楼层、入口、出口，以及共用坐标与传送行为。[#7](https://github.com/GarfieldZHU/Pokeco/issues/7) · [#39](https://github.com/GarfieldZHU/Pokeco/issues/39) · [#43](https://github.com/GarfieldZHU/Pokeco/issues/43) · [#44](https://github.com/GarfieldZHU/Pokeco/issues/44) |
| 12 月 19 日起 | 扩展 DLC、历史及独立作品覆盖，再核对总路线图。 | 按版本统计地图，验证可进入场景。各 Issue 在发布和验收通过后关闭。[#4](https://github.com/GarfieldZHU/Pokeco/issues/4) · [#5](https://github.com/GarfieldZHU/Pokeco/issues/5) · [#15](https://github.com/GarfieldZHU/Pokeco/issues/15) |

## 数据与交互

固定 PokéAPI 快照有 **117,585 条遭遇、847 个物种、627 个地点**，其中 439 个地点有已绘地图落点。每条记录保留游戏版本、品种、方式、等级、地点分区与条件 ID。地点与物种索引共用稳定 ID。地图落点使用已审核的映射或同地区完全相同的标识符。[快照来源与许可](../../data/pokeapi/manifest.json)

有记录但暂无坐标的地点仍可查阅。某物种、版本或地区缺少快照记录时显示资料未收录，例如目前快照没有帕底亚《朱／紫》的遭遇记录。界面显示已知的遭遇记录、方式和条件。

世界地图的「生态分布」开启后按需加载索引。总览将可定位地点按地区聚合，放大后可选地点。图鉴的「分布」标签复用地图渲染器，可将当前物种直接带到大地图。图鉴和地图的跳转携带地点、已绘分区、物种、版本、方式与条件。快照中带有独立水下遭遇分区的 124、126 号水路已在海底地图绘制相应的独立标记。资源在子路径下仍使用同一发布版本。

同一构建在资源目录生成 `encounters/coverage.json`，报告每个版本的遭遇条数、物种、地点、已定位地点和方式计数，并列出全部 178 个当前无快照记录的物种。53 个版本中有 41 个有记录，12 个标记为 `no_source_data`，包括《朱／紫》和双方的两部 DLC。快照的 627 个有记录地点还剩 188 个待定位。16 个新增落点来自已绘海路、矿山、试炼地点和欧雷序章地点。

地图和资料页首次打开时延后读取遭遇和招式。选择物种或地点时只读相应文件，浏览器复用最近读取的数据。

本机发布构建中，遭遇索引经 gzip 压缩为 65.6 KiB，皮卡丘数据为 1.6 KiB。Node.js 24 预热后对每条标准测试线路执行 1,000 次内存查询，95 分位为 0.03–0.07 毫秒，耗时未计入网络请求及 JSON 解析。线路规划按需加载 ES 模块，批量 Wasm 留待有相应负载时再评估。
