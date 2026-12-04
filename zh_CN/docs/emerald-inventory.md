# 《绿宝石》丰缘海面与潜水清单

[English](../../docs/emerald-inventory.md) | 中文 · [扩建计划](atlas-expansion-plan.md) · [Issue #7](https://github.com/GarfieldZHU/Pokeco/issues/7)

[《绿宝石》版本清单](../../data/world/editions/emerald.json)收录全部 16 个城镇、101 至 134 号的 34 条编号道路，以及部分地标、洞内通路和港口。路网现有 91 个命名要素、108 个分段。[水面地图](hoenn-surface-plan.md)展示 82 个地点和 98 个水面线段。PokéAPI 对应版本组 6、版本 9。城镇与道路按《绿宝石》独立记录，保留和《红宝石／蓝宝石》及后续重制版的分界。[丰缘地点索引](https://bulbapedia.bulbagarden.net/wiki/Hoenn#Locations) · [道路索引](https://bulbapedia.bulbagarden.net/wiki/List_of_routes#Hoenn) · [《绿宝石》版本](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9mon_Emerald_Version)

| 示例 | 拓扑与版本处理 |
| --- | --- |
| 124、126、127、128 号道路 | 每处已核对的潜水区域分别记录水面和水下入口。两端使用独立节点。水面标注潜水入口，水下图层保留自己的地点记录。不同水道之间的海底连接仍要逐处核查。[水下区域版本表](https://bulbapedia.bulbagarden.net/wiki/Underwater#Locations) |
| 琉璃市与海底洞窟 | 126 号道路可经水下通路进入琉璃市，再浮到市内水面。128 号道路的水下入口通往海底洞窟。[琉璃市](https://bulbapedia.bulbagarden.net/wiki/Sootopolis_City) · [海底洞窟](https://bulbapedia.bulbagarden.net/wiki/Seafloor_Cavern) |
| 134 号道路与废弃船 | 西向洋流上的潜水点通往布告石室。废弃船内有单独的进水通道，入口在船内。[134 号道路](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_134) · [废弃船](https://bulbapedia.bulbagarden.net/wiki/Abandoned_Ship) |
| 海之洞窟与重制版变体 | 海之洞窟作为会在多条水道出现的事件地点保留索引。107 和 130 号道路水下区域属于重制版。[海之洞窟](https://bulbapedia.bulbagarden.net/wiki/Marine_Cave) · [水下区域版本表](https://bulbapedia.bulbagarden.net/wiki/Underwater#Locations) |
| 渡船 | 哈奇老人的船从 104 号道路码头前往武斗镇，送信后可去凯那市。破浪号记录凯那市、水静市与对战开拓区的持票航线。[哈奇老人](https://bulbapedia.bulbagarden.net/wiki/Mr._Briney) · [破浪号](https://bulbapedia.bulbagarden.net/wiki/S.S._Tidal) |

路网区分 `surface`、`underwater` 和 `interior` 节点。潜水边从水下进入或离开，水下移动只在水下层内进行，冲浪保持在水面。测试检查潜水入口两端为独立节点，以及东侧港口可沿 126 号道路的潜水连接到达琉璃市。未测绘的入口、相邻深水区、细支路和解锁条件继续登记为待核查。现有世界总览上的地点 ID 保持稳定。

水面已绘制潜水标记。下一步绘制可单独浏览的水下格网及返回点。先用 124 号道路、琉璃市入口、128 和 134 号道路验证跨层导航。#7 的第零区部分随后单独核对《朱／紫》的巨坑入口、观测站和研究所，将 DLC 零之大空洞归入对应版本。[第零区资料](https://bulbapedia.bulbagarden.net/wiki/Area_Zero) · [覆盖矩阵](region-coverage.md)
