# 图鉴改版与生态分布

[English](../../docs/pokedex-ecology.md) | 中文 · [项目路线图](issue-roadmap.md) · [遭遇数据 #6](https://github.com/GarfieldZHU/Pokeco/issues/6)

## 遭遇术语与来源

固定快照的 66 种方式、363 条条件和 53 个版本均有中日文标签。构建时按语言优先采用上游原文。`data/world/encounter-terminology.json` 以条件标识符关联固定快照的英文说明及项目译文。三条缺少英文说明的传说鸟捕获条件按标识符补译。翻译需保留任选、同时在队和事件先后之别。

1,541 条分区中，有 2 条使用数据源或已对齐的中日文地点名，1,040 条使用项目译名规则，499 条仍需回退。道路编号必须与父地点的路线编号相符。路段方向复用同地区的地点名，朋友狩猎区的属性复用固定快照的属性表。楼层、潮汐和洞窟石柱保留独立标签。未知分区继续回退。巢穴字母和楼层编号分别保留。这些标签不会增加地图落点。构建后查阅 `encounters/locale-coverage.json`，执行 `node scripts/check-encounters.ts` 核对双索引。[分区剩余工作](https://github.com/GarfieldZHU/Pokeco/issues/50)。

[帕底亚巨坑](https://bulbapedia.bulbagarden.net/wiki/Great_Crater_of_Paldea)的烈空坐记录在两版 DLC 均使用现有的地表地标。标记表示具名地点，悬崖上的精确坐标尚未核实。第零区与零之大空洞分别保留独立的入口。

本地 1.14 支持[按时段查询](day-night-lighting.md)。地图与分布页通过 `time`、`lighting`、`matchTime` 传递时段、光照和筛选状态。

已发布分布自动取景和地图的简体中文、英语、日语切换。图鉴资料与招式页面使用中文。尚未翻译的分区名称可能显示英文。[线上覆盖](https://github.com/GarfieldZHU/Pokeco/wiki/Atlas-Coverage#中文) · [翻译跟踪 #50](https://github.com/GarfieldZHU/Pokeco/issues/50)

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

固定 PokéAPI 快照的 **117,585 条遭遇、847 个物种、627 个地点**完整保留。独立注明许可的 [PKHeX 26.12.02 快照](../../data/encounter-sources/pkhex-sv/README.md) 补充 11,393 条来源记录，另有 2 条[独立核实的活动主机版本记录](../../data/encounter-sources/reviewed-events/manifest.json)，合并索引达到 **128,980 条、955 个物种、693 个有记录地点**。原有记录及 ID 保持一致。每条记录保留来源、游戏版本或版本组、品种、等级、方式、分区和条件。

PKHeX 野外合法性表覆盖帕底亚、北上乡及生态巨蛋。该来源使用朱／紫共用的版本组，所以版本筛选加入三个明确标注共用证据的选项（本项目 ID `90001`、`90002`、`90003`，独立于 PokéAPI 版本 ID）。野外记录显示原有地点、允许的时段和天气掩码，以及适用的形态、性别条件。这一级证据仅支持版本组层面的合法遭遇资料，具体版本限定、生成坐标及概率仍待独立来源确认。

已核实的固定记录补充明确版本，包括初始伙伴、故勒顿／密勒顿、DLC 剧情、赠蛋与点心大叔任务相关传说宝可梦。交叉映射只使用已绘地图要素。北上乡地点归属北上乡，生态区通过连续生态巨蛋详图区显示，太乐巴戈斯进入独立零之大空洞场景。关都初代及三代冠军之路使用世界级同地点落点，原资料中误归为神奥的究极日月训练家学校按来源更正到阿罗拉。无已绘坐标的记录仍保留在列表。

世界地图的「生态分布」开启后按需加载索引。总览把密集的结果按地区聚合，点击数字可放大，选择标记或列表中的地点可自动取景。图鉴「分布」共用标记和取景逻辑，并带入当前物种。标记在静止时始终可见，可见结果有一轮错峰光环，系统开启减少动态效果时保留静态标记。图鉴和地图之间的链接携带地点、已绘分区、物种、版本、方式与条件。资源在子路径下仍使用同一发布版本。

图例区分地点定位、已绘遭遇分区和所选线路。选择线路会显示已绘线段及周边，遭遇记录保留游戏版本和分区名称。已登记坐标的分区可以单独定位，丰缘 124 和 126 号水路的水下标记会打开已配准的海底场景。参考资料按[水面和水下](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_124)及[栖息地分区和版本](https://bulbapedia.bulbagarden.net/wiki/Safari_Zone_(Johto))区分遭遇。

同一构建在资源目录生成 `encounters/coverage.json`，按版本及来源统计遭遇记录、物种、地点、落点和方式。53 个真实版本 ID 中，现在有 47 个存在至少一条来源记录，晶灿钻石、明亮珍珠、传说 阿尔宙斯、传说 Z-A、超次元爆涌及 Champions 六个版本保持 `no_source_data`。三个版本组证据选项通过 `scope` 和 `versionIds` 单独标明。报告列出 70 个仍无遭遇索引的物种，其中 60 个具有来源中的进化前身。波荡水、铁斑叶各有独立核实的五星限时团体战主机版本记录，保留待绘地点状态。进化关系和幻兽、传说标记属于来源元数据，实际取得方式仍需相应遭遇证据。待绘落点清单逐地点列出缺坐标的版本 ID。有些地点只绘制了部分版本，因此逐版本核对时还要计入这些地点。后续资料与地图缺口由 [#145](https://github.com/GarfieldZHU/Pokeco/issues/145)、[#146](https://github.com/GarfieldZHU/Pokeco/issues/146) 追踪。

| 有记录地点 | 至少一个版本有落点 | 完全未绘 | 存在版本缺口的地点 | 缺失的地点与版本组合 |
| --- | --- | --- | --- | --- |
| 693 | 510 | 183 | 184 | 391 |

[关都冠军之路](https://bulbapedia.bulbagarden.net/wiki/Victory_Road_(Kanto))的《金／银／水晶》和两版 Let’s Go 仅使用世界地图位置，地区详图限定《心金／魂银》。[遗迹迷隧道](https://bulbapedia.bulbagarden.net/wiki/Maniac_Tunnel)与施工前的洞窟共享入口。《钻石／珍珠》只标世界地图入口，《白金》同时提供地区入口。分区 115–117 按已捕获未知图腾的种类数保留三个阶段。

《黑／白》的 51 处合众遭遇地点都有地表定位。[Ｎ的城堡](https://bulbapedia.bulbagarden.net/wiki/N%27s_Castle)、[试练之室](https://bulbapedia.bulbagarden.net/wiki/Trial_Chamber)和[引导之室](https://bulbapedia.bulbagarden.net/wiki/Guidance_Chamber)分别借用联盟、冠军之路和吹寄洞穴的入口。《黑２／白２》仅在世界图定位[引导之室](https://bulbapedia.bulbagarden.net/wiki/Mistralton_Cave)和[飞云下水道](https://bulbapedia.bulbagarden.net/wiki/Castelia_Sewers)。《Ｘ／Ｙ》的[闪焰队秘密基地](https://bulbapedia.bulbagarden.net/wiki/Team_Flare_Secret_HQ)和[无名洞窟](https://bulbapedia.bulbagarden.net/wiki/Unknown_Dungeon_\(Kalos\))分别借用石香镇和宝可梦村。地点 675 的两条合众游走记录保留原始版本，按物种筛选时不借用卡洛斯入口。


`encounters/index.json` 提供补充来源的记录 ID 范围、固定版本、许可文件与清单相对路径。原 PokéAPI 记录沿用 BSD 许可，PKHeX 衍生记录独立沿用 GNU GPL v3。来源清单、许可副本、交叉映射及审核报告随版本发布。原创活动事实标注采用 MIT，地图和图鉴的相关遭遇记录中展示来源链接。[补充资料包](../../data/encounter-sources/pkhex-sv/README.md) 说明可复核导入、数据校验及精度限制。

地图和资料页首次打开时延后读取遭遇和招式。选择物种或地点时只读相应文件，浏览器复用最近读取的数据。

本机发布构建中，遭遇索引经 gzip 压缩为 139.9 KiB，皮卡丘数据为 2.1 KiB。Node.js 24 预热后对每条标准测试线路执行 1,000 次内存查询，95 分位为 0.03–0.07 毫秒，耗时未计入网络请求及 JSON 解析。线路规划按需加载 ES 模块，批量 Wasm 留待有相应负载时再评估。
