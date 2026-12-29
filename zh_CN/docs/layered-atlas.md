# 地图分层与入口

[English](../../docs/layered-atlas.md) | 中文 · [覆盖矩阵](region-coverage.md) · [地图 API](api.md)

九个核心地区均有可进入的代表性附加地图。地图采用原创示意绘制，入口、移动方式和连通关系有对应的游戏资料。覆盖按版本、楼层与剧情阶段记录。

- 有实体地表位置的水下、洞窟及巨坑地图共用世界坐标。每个场景在原版本图登记覆盖范围，复用地表投影。匹配的入口在切换图层时保持同一世界坐标。总览进入会放大到足以看清图层，当前倍率足够且相机中心在图层内时保留原视角。
- 异世界使用独立插图和相机。通关后经归途洞窟进入《白金》的毁坏的世界。《太阳／月亮》分别从对应的祭坛进入剧情中的究极空间。
- 可从世界地图目录、地区索引或入口标记进入附加图层。入口支持双击、双点和 Enter。选具名出口可到对应入口，按「返回上一视图」或 Escape 恢复前一张地图及相机。图例标明坐标类型，共用坐标的图层外侧保留压暗的地表作定位参照。

[场景几何](../../data/world/scenes.json) · [图层入口](../../data/world/layer-transfers.json) · [丰缘潜水路网](../../data/world/view-transfers.json)

## 连续地表详图

世界地图继续放大时，16 张已发布地表详图会显示在同一张地图上。地区索引中的详图按钮将相机缩放到对应区块，并保留世界视图。平移越过详图区块时，相邻地形和地区主路网仍可见，也可以沿原路径缩回总览。

| 世界图位置 | 地表详图 |
| --- | --- |
| 《心金／魂银》 | 城都—关都边界、29 号道路及沿线城镇、自行车道、红莲岛—双子岛、狩猎地带海岸 |
| 《白金》《黑／白》《X／Y》 | 心齐湖与 201 号道路、矢车森林与天箭桥、比翼市与蔚蓝湾 |
| 《太阳／月亮》《剑／盾》《朱／紫》 | 好奥乐市—利利小镇、南部旷野地带、小匙小径—桌台市 |
| 独立插图位 | 欧雷、生态巨蛋、洗翠、北上乡和《传说 Z-A》密阿雷 |

`data/world/surface-details.json` 将地区详图登记到对应版本底图，并分别记录用于横纵坐标对齐的城镇、路段或地标。渲染器按这些控制点配准，渐隐边缘以接合周围地形。五张独立地图使用有标识的插图位，保留自身地理布局。水下、地下、巨坑及异空间仍通过各自入口与图例浏览。

## 地区审核

| 地区与版本 | 可进入的附加地图 | 待补覆盖 |
| --- | --- | --- |
| 关都 ·《心金／魂银》 | 华蓝洞窟一层、二层西北、地下一层，对齐靠近 24 号道路的洞口。 | 其余二层支路、房间与单向跳台。[华蓝洞窟](https://bulbapedia.bulbagarden.net/wiki/Cerulean_Cave) |
| 城都 ·《心金／魂银》 | 呆呆兽之井地下一、二层，均对齐桧皮镇东侧井口。下到二层的入口记录冲浪与怪力条件。 | 其余洞窟与楼层连接。[呆呆兽之井](https://bulbapedia.bulbagarden.net/wiki/Slowpoke_Well) |
| 丰缘 ·《绿宝石》 | 124、126 至琉璃市、127、128、134 号水路海底共用地表坐标。108 号水路通往废弃船地下一层、进水通道与隐藏客舱。128 号水路进入海底洞窟水流区和最深处，134 号水路进入布告石室两室，记录《绿宝石》的吼鲸王首位、古空棘鱼末位。 | 零散潜水点、浅滩洞穴逐房细节、废弃船各舱室全图，以及海底洞窟逐房推石和水流解谜。[水下地点](https://bulbapedia.bulbagarden.net/wiki/Underwater#Locations) · [废弃船](https://bulbapedia.bulbagarden.net/wiki/Abandoned_Ship) · [海底洞窟](https://bulbapedia.bulbagarden.net/wiki/Seafloor_Cavern) · [《绿宝石》布告石室](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Emerald/Part_17) |
| 神奥 ·《白金》 | 百代市下方的探险套装入口样例。归途洞窟连接独立的毁坏的世界通关后场景。 | 地下通道六个区域、可变房间、枪之柱首次剧情及复刻版地下大洞窟。[探险套装](https://bulbapedia.bulbagarden.net/wiki/Explorer_Kit) · [地下通道](https://bulbapedia.bulbagarden.net/wiki/Underground) · [归途洞窟](https://bulbapedia.bulbagarden.net/wiki/Turnback_Cave) |
| 合众 ·《黑／白》 | 涟漪湾至海底遗迹第一层的一处代表性潜水入口。 | 其余潜水入口、上层、步数限制和水流送回规则。[海底遗迹](https://bulbapedia.bulbagarden.net/wiki/Abyssal_Ruins) |
| 卡洛斯 ·《X／Y》 | 18 号道路旁终点洞窟 B1F、B2F 与基格尔德石室。 | 独立小洞室与其余入口及《传说 Z-A》的异次元密阿雷。[终点洞窟](https://bulbapedia.bulbagarden.net/wiki/Terminus_Cave) |
| 阿罗拉 ·《太阳／月亮》 | 通过两版各自的祭坛进入独立的究极空间剧情插图。 | 镜像阿罗拉、究极版的其他异空间及事件变体。[究极空间](https://bulbapedia.bulbagarden.net/wiki/Ultra_Space) |
| 伽勒尔 ·《剑／盾》 | 伽勒尔矿山，3、4 号道路的两端都与地表入口对齐。 | 第二矿山与设施室内楼层。[伽勒尔矿山](https://bulbapedia.bulbagarden.net/wiki/Galar_Mine) |
| 帕底亚 ·《朱／紫》 | 露天部分与下段在第 3 观测站共用坐标。已绘路径通往零区研究所，经《蓝之圆盘》的电梯可到零之大空洞。观测站间的跨视图传送记录已访问目标的条件，第 1 观测站保留返回零区闸口的连接。 | 研究所逐房布局、同视图内的传送组合，以及大空洞的支路和逐道星晶屏障。[第零区](https://bulbapedia.bulbagarden.net/wiki/Area_Zero) · [零区研究所](https://bulbapedia.bulbagarden.net/wiki/Zero_Lab) · [零之大空洞](https://bulbapedia.bulbagarden.net/wiki/Area_Zero_Underdepths) |

核心区之外，现有目录还有 7 个地区插图、1 个历史时期、2 个传送条目、16 个独立舞台及 1 个已公布舞台。阿罗拉的究极空间目录已连到新增场景。其余条目继续按[覆盖矩阵](region-coverage.md)跟踪。后续按具体作品核实入口，资料无法确认地表对应位置的舞台使用独立坐标。

《超次元爆涌》任务 01、03、06、08、09 的调查入口依次为红色１号区、蓝色６号区屋顶、红色６号区、华丽大酒店和第９野生特区。任务 13、14 从黄色１１号区和第５野生特区进入。各场地独立绘制，返程回到命名入口。屋顶高度和战斗后落点未做逐格推定。[调查任务](https://www.dexerto.com/wikis/pokemon-legends-z-a/hyperspace-lumiose-survey-no-2-mega-dimension-dlc/)与[传说宝可梦资料](https://www.serebii.net/legendsz-a/legendary.shtml)逐条收录于版本证据表。

## 版本图层补绘

| 版本 | 新增范围 | 待补 |
| --- | --- | --- |
| 心金／魂银 | 华蓝洞窟二层西北通道及地下一层。主路经二层返回一层西北后下到 B1F。 | 其他二层支路及单向跳台。[版本攻略](https://bulbapedia.bulbagarden.net/wiki/Appendix:HeartGold_and_SoulSilver_walkthrough/Section_30) |
| 绿宝石 | 浅滩洞穴涨潮、退潮及冰室。涨潮可走冲浪水道，冰室记录退潮与怪力条件。 | 零散潜水点和逐房细节。[浅滩洞穴](https://bulbapedia.bulbagarden.net/wiki/Shoal_Cave) |
| 白金 | 枪之柱主线经独立异空间至送行之泉。两个单向转接各有剧情条件，归途洞窟通关支路单独保留。 | 浮岛逐层谜题与更多剧情点。[毁坏的世界](https://bulbapedia.bulbagarden.net/wiki/Distortion_World) · [隐泉之路](https://bulbapedia.bulbagarden.net/wiki/Spring_Path) |
| 白金：地下通道 | 百代市进入中央大区。雪峰市、对战区、双叶镇、滨海市南部和神和镇分别进入其余五区，使用探险套装，原处返回。 | 完整走廊、可变化的秘密基地与多人玩法。[地下通道](https://bulbapedia.bulbagarden.net/wiki/Underground) |
| 太阳／月亮 | 反转世界两张独立示意图，按版本显示对侧祭坛和湖泊。记录冠军、传说宝可梦随队与昼夜条件，原入口返程不要求上述条件。 | 究极版虫洞的入口条件另见下方审核。[反转世界](https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Sun_and_Moon/Part_31) |
| X／Y | 终点洞窟 B2F 与需进入名人堂才能抵达的基格尔德石室。 | 18 号道路的独立小洞室。[终点洞窟](https://bulbapedia.bulbagarden.net/wiki/Terminus_Cave) |
| 剑／盾 | 第二矿山在水舟镇与机擎市郊外之间的注册洞道。 | 区内细支路及道具点。[第二矿山](https://bulbapedia.bulbagarden.net/wiki/Galar_Mine_2) |
| 朱／紫：蓝之圆盘 | 两张原创建筑示意图分别绘制学园入口和生态巨蛋，电梯相连。 | 学园房间、细线路与生态数据。[官方 DLC 资料](https://press.pokemon.com/en/The-Hidden-Treasure-of-Area-Zero-Part-2-The-Indigo-Disk-DLC-for-Pokemo) |
| 宝可梦圆形竞技场 | 欧雷独立示意图，收录郊外车站、菲纳斯市、派莱特镇。 | 其余场景与《XD》的地理差异。[欧雷地理](https://bulbapedia.bulbagarden.net/wiki/Orre) |

异次元任务 11 从棱镜塔扭洞前往噩梦新月岛。副任务 EX3 完成前置任务并制作对应甜甜圈后，可从密阿雷南站前扭洞前往「迸发的奔雷」。两处都有独立示意坐标并返回各自的地表地点。特别扫描与四种彩色究极空间入口登记为动态，分别记录两个究极版本的独占遭遇、距离、光环、已捕获记录与队伍条件。[异次元密阿雷](https://bulbapedia.bulbagarden.net/wiki/Hyperspace_Lumiose) · [迸发的奔雷](https://www.serebii.net/legendsz-a/sidemissions/raginglightning.shtml) · [究极之洞](https://www.serebii.net/ultrasunultramoon/ultrawormholes.shtml)

## 覆盖审核

- 《绿宝石》常规潜水水路为 124、126、127、128、134。进入名人堂后，海之窟可按天气研究所情报出现在 105、125、127、129 号水路。四条候选已登记，入口随存档事件变化。107、130 号水路的潜水区和海紫堇属于复刻版资料。[水下版本差异](https://bulbapedia.bulbagarden.net/wiki/Underwater) · [海之窟](https://bulbapedia.bulbagarden.net/wiki/Marine_Cave)
- 零区研究所增加本篇时光机房间。《蓝之圆盘》将同一电梯改接零之大空洞，击败可选的星晶烈咬陆鲨后可进入隐秘洞室。新增场景沿用既有世界格网，分别记录返程。[零区研究所](https://bulbapedia.bulbagarden.net/wiki/Zero_Lab) · [零之大空洞](https://bulbapedia.bulbagarden.net/wiki/Area_Zero_Underdepths)
- 《究极之日》《究极之月》有各自的究极大都会剧情入口。《究极之日》独占究极丛林和森林，《究极之月》独占究极沙漠和峡谷，深海、发电厂和大厦共用场景，返程按进入版本指向波尼岛祭坛。异空间使用独立原创格坐标，已有阿罗拉地表作为两座祭坛的地理参考。[究极空间跳跃骑行](https://bulbapedia.bulbagarden.net/wiki/Ultra_Warp_Ride)
- 《超次元爆涌》中胡帕在库流水路打开首次扭曲。DLC 的独立场景和具名返程连接《传说 Z-A》城市插图。后续轮换扭曲继续按任务或出现条件登记。[DLC 官方介绍](https://legends.pokemon.com/en-us/news/december-09-mega-dimension-trailer) · [首次任务记录](https://bulbapedia.bulbagarden.net/wiki/Mega_Dimension)

[零之大空洞](https://www.serebii.net/scarletviolet/areazerounderdepths.shtml)区分晶光花、音波龙及朱紫悖谬宝可梦支路。游过积水到达结晶巨树，击败盐石巨灵后下行，烈咬陆鲨只控制隐藏洞。 [零区研究所](https://bulbapedia.bulbagarden.net/wiki/Zero_Lab)区分研究室、生活区与电梯的两种剧情状态。[《绿宝石》攻略](https://bulbapedia.bulbagarden.net/wiki/Walkthrough%3APok%C3%A9mon_Emerald/Part_15)对应废弃船 3 → 1 → 4 → 6 → 5 → 2 的钥匙顺序。海底洞窟可直达第４室或绕行２、３室，沿两条水路之一进入第７室和怪力谜题。海之窟八处候选点保持动态。复刻版八条潜水水路和海紫堇独立登记。

## API 接入

发布清单提供 `registered-layers.v1` 时，用 `client.getView({ kind: 'world' }).transfers` 发现入口，再用 `map.followTransfer(id)` 切换。登记图层的 `coordinates.kind` 为 `world`，相机、要素、边界、空间查询和覆盖层都使用世界坐标。已有的 `hoenn-route-126-seabed` 视图和转接 ID 继续使用局部格坐标。
