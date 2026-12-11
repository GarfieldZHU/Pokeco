# 图鉴改版与生态分布

[English](../../docs/pokedex-ecology.md) | 中文 · [项目路线图](issue-roadmap.md) · [遭遇数据 #6](https://github.com/GarfieldZHU/Pokeco/issues/6)

已发布分布自动取景和地图的简体中文、英语、日语切换。图鉴资料与招式页面使用中文。部分遭遇方式、条件及分区名称显示英文。[线上覆盖](https://github.com/GarfieldZHU/Pokeco/wiki/Atlas-Coverage#中文) · [翻译跟踪 #50](https://github.com/GarfieldZHU/Pokeco/issues/50)

设备视觉、窄屏阅读顺序及版本对照见[掌上图鉴体验设计](atlas-dex-experience.md#图鉴方向)。

## 交付排期

日期是开发检查点。发布以数据审核、CI 通过及默认分支部署为准。

| 目标日期 | 交付内容 | 验收 |
| --- | --- | --- |
| 2026 年 12 月 5–7 日 | 图鉴改版与共用生态浏览器，提供独立的线路规划 API。 | 资料、分布、招式可切换。图鉴能定位地点，地图能返回物种图鉴。两套索引逐条对齐快照，覆盖桌面、360 px、键盘和触屏。验证已核实路线、未满足条件和覆盖缺口。[#6](https://github.com/GarfieldZHU/Pokeco/issues/6) · [#35](https://github.com/GarfieldZHU/Pokeco/issues/35) |
| 12 月 8–11 日 | 核对数据缺口、补有资料的地点坐标，并按版本资料扩展路由。 | 按版本和地区报告缺口，逐个核实新增落点和路段。[#46](https://github.com/GarfieldZHU/Pokeco/issues/46) |
| 12 月 12–18 日 | 继续补绘地下、水下和异空间图层。 | 按版本验证楼层、入口、出口，以及共用坐标与传送行为。[#7](https://github.com/GarfieldZHU/Pokeco/issues/7) · [#39](https://github.com/GarfieldZHU/Pokeco/issues/39) · [#43](https://github.com/GarfieldZHU/Pokeco/issues/43) · [#44](https://github.com/GarfieldZHU/Pokeco/issues/44) |
| 12 月 19 日起 | 扩展 DLC、历史及独立作品覆盖，再核对总路线图。 | 按版本统计地图，验证可进入场景。各 Issue 在发布和验收通过后关闭。[#4](https://github.com/GarfieldZHU/Pokeco/issues/4) · [#5](https://github.com/GarfieldZHU/Pokeco/issues/5) · [#15](https://github.com/GarfieldZHU/Pokeco/issues/15) |

遭遇条件中的道具名称复用固定 PokéAPI 快照的道具表。星期、树果树和摇晃的垃圾桶使用已审校的中日文标签。语言覆盖报告记录仍待补充的回退项。

## 数据与交互

固定 PokéAPI 快照有 **117,585 条遭遇、847 个物种、627 个地点**，其中 439 个地点有已绘地图落点。每条记录保留游戏版本、品种、方式、等级、地点分区与条件 ID。地点与物种索引共用稳定 ID。地图落点使用已审核的映射或同地区完全相同的标识符。[快照来源与许可](../../data/pokeapi/manifest.json)

有记录但暂无坐标的地点仍可查阅。某物种、版本或地区缺少快照记录时显示资料未收录，例如目前快照没有帕底亚《朱／紫》的遭遇记录。界面显示已知的遭遇记录、方式和条件。

世界地图的「生态分布」开启后按需加载索引。总览把密集的结果按地区聚合，点击数字可放大，选择标记或列表中的地点可自动取景。图鉴「分布」共用标记和取景逻辑，并带入当前物种。标记在静止时始终可见，可见结果有一轮错峰光环，系统开启减少动态效果时保留静态标记。图鉴和地图之间的链接携带地点、已绘分区、物种、版本、方式与条件。资源在子路径下仍使用同一发布版本。

图例区分地点定位、已绘遭遇分区和所选线路。选择线路会显示已绘线段及周边，遭遇记录保留游戏版本和分区名称。已登记坐标的分区可以单独定位，丰缘 124 和 126 号水路的水下标记会打开已配准的海底场景。参考资料按[水面和水下](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_124)及[栖息地分区和版本](https://bulbapedia.bulbagarden.net/wiki/Safari_Zone_(Johto))区分遭遇。

同一构建在资源目录生成 `encounters/coverage.json`，报告每个版本的遭遇条数、物种、地点、已定位地点和方式计数，并列出全部 178 个当前无快照记录的物种。53 个版本中有 41 个有记录，12 个标记为 `no_source_data`，包括《朱／紫》和双方的两部 DLC。快照的 627 个有记录地点还剩 188 个待定位。16 个新增落点来自已绘海路、矿山、试炼地点和欧雷序章地点。

地图和资料页首次打开时延后读取遭遇和招式。选择物种或地点时只读相应文件，浏览器复用最近读取的数据。

本机发布构建中，遭遇索引经 gzip 压缩为 124.9 KiB，皮卡丘数据为 1.7 KiB。Node.js 24 预热后对每条标准测试线路执行 1,000 次内存查询，95 分位为 0.03–0.07 毫秒，耗时未计入网络请求及 JSON 解析。线路规划按需加载 ES 模块，批量 Wasm 留待有相应负载时再评估。
