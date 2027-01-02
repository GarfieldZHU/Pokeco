# 草丛和花田

[English](../../docs/vegetation.md) | 中文

[追踪事项 #227](https://github.com/GarfieldZHU/Pokeco/issues/227) · [地图 API](api.md)

在图层面板打开「草丛与花田」，或先用 `map.listLayers()` 确认当前视图支持，再调用 `map.setLayerVisibility('terrain:vegetation', true)`。传入 `false` 恢复底图。各视图默认关闭，隐藏地形会一并隐藏植被。关闭纹理保留简化色块。远景不画零散草丛。

## 数据依据和精度

[草丛机制](https://bulbapedia.bulbagarden.net/wiki/Tall_grass)随版本变化。通过固定版本的 PokéAPI 地点分区、遭遇记录、版本和槽位表逐项核对遭遇方式。步行（1）也用于洞穴，必须另查道路资料。深色草丛（8）与普通草丛分开。摇动（9）是普通草丛的临时现象。黄、紫、红（14、15、16）指花田。观赏灌木不产生遭遇数据。

[vegetation.json](../../data/world/vegetation.json) 统一记录道路、图幅、分区、版本、资料链接和斑块。每个斑块按顺序指定图样、遭遇方式（装饰用 null）、中心坐标、横纵半径，单位为图幅格。植被和路网共用投影，在不规则轮廓内绘制原创矢量叶片。范围、尺寸、密度均为示意，不能据此推断物种的精确位置。无需游戏贴图或重新发布地形包。

## 审核和扩展

在多个比例下检查道路两侧、水岸和城镇。首批覆盖关都 1、城都 29、丰缘 119、神奥 201 和 210 南段、合众 3、卡洛斯 4 和 7 号道路。新增前先核实对应版本的游戏资料和快照，再添加记录并运行地图测试。资料不足的道路留空。后续按版本补充季节、临时现象与不同布局。

## 如何添加斑块

使用 `[图样, 遭遇方式, x, y, 横半径, 纵半径]`，格心位于 (x + 0.5, y + 0.5)。例如 `["dark", 8, 643, 343, 5, 4]` 表示[合众 3 号道路](https://bulbapedia.bulbagarden.net/wiki/Unova_Route_3)的一处示意深色草丛。

| 图样 | 遭遇方式 | 参考地点 |
| --- | --- | --- |
| grass 普通草 | 1 | [神奥 201 号道路](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_201) |
| long 长草 | 1 | [丰缘 119 号道路](https://bulbapedia.bulbagarden.net/wiki/Hoenn_Route_119) |
| dark 深色草 | 8 | [合众 3 号道路](https://bulbapedia.bulbagarden.net/wiki/Unova_Route_3) |
| yellow 黄花、red 红花 | 14、16 | [卡洛斯 4 号道路](https://bulbapedia.bulbagarden.net/wiki/Kalos_Route_4) |
| purple 紫花 | 15 | [卡洛斯 7 号道路](https://bulbapedia.bulbagarden.net/wiki/Kalos_Route_7) |
| shrub 灌木 | null | 卡洛斯 4 号道路树篱迷宫 |

构建后用 `node scripts/check-encounters.ts` 检查版本、遭遇方式和道路避让，用 `node scripts/check-atlas-api.ts` 检查陆地范围和视图支持，用 `node scripts/check-vegetation.ts` 验证浏览器渲染。矢量陆地格上也可能有画好的树冠，因此还需对照实绘底图。

首次启用才加载模块。每张图幅缓存稳定的矢量路径，只在视口内绘制，路面和建筑显示在植被上方。每格达到 2 至 5 个 CSS 像素时轮廓渐显，4 至 9 像素时叶片渐显。关闭后停止绘制，保留缓存。
