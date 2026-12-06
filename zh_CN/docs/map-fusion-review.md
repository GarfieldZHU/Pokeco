# 详图与建筑外景配准

[English](../../docs/map-fusion-review.md) | 中文

版本底图统一提供已融合详图的几何。详图入口在版本底图中取景，登记独立场景里的每个稳定地点 ID，也可登记核对时涉及的相邻地点。构建现为 11 处取景范围投影 71 条地点记录。独立示意场景保留局部坐标，六处独立地表插图各有互不重叠的世界图位置。[发布门禁 #67](https://github.com/GarfieldZHU/Pokeco/issues/67)

| 位置 | 验收重点 | 议题 |
| --- | --- | --- |
| 若叶镇建筑 | 四栋外景、研究所锚点、接入道路和开关建筑前后的原地形 | [#68](https://github.com/GarfieldZHU/Pokeco/issues/68) |
| 吉花市建筑 | 三栋外景、接入步行支路和两侧的区域道路 | [#69](https://github.com/GarfieldZHU/Pokeco/issues/69) |
| 29、30、46 号道路 | 两座城镇、研究所及三条道路，包含 30 号道路北面的锚点 | [#70](https://github.com/GarfieldZHU/Pokeco/issues/70) |
| 城都—关都边界 | 若叶镇岸边、27 号道路、都城瀑布和 26 号道路共用格网 | [#71](https://github.com/GarfieldZHU/Pokeco/issues/71) |
| 自行车道 | 16–18 号道路、两侧关口和 17 号道路下方的海湾 | [#72](https://github.com/GarfieldZHU/Pokeco/issues/72) |
| 真新镇—双子岛 | 双子岛、洞内通路和 19–21 号道路的入水点 | [#73](https://github.com/GarfieldZHU/Pokeco/issues/73) |
| 狩猎地带海岸 | 湛蓝市、断崖洞窟、埋没之塔、海岸和 47／48 号道路交接 | [#74](https://github.com/GarfieldZHU/Pokeco/issues/74) |
| 心齐湖 | 《白金》的湖面、从湖畔入水的位置、双叶镇、真砂镇和 201 号道路 | [#75](https://github.com/GarfieldZHU/Pokeco/issues/75) |
| 天箭桥 | 飞云市、桥下水道、矢车森林与七宝市 | [#76](https://github.com/GarfieldZHU/Pokeco/issues/76) |
| 蔚蓝湾 | 娑罗市、比翼市、12 号道路入水点和海神之穴 | [#77](https://github.com/GarfieldZHU/Pokeco/issues/77) |
| 好奥乐市—利利小镇 | 美乐美乐岛的训练家学校、十克拉山丘和 1 号道路支线 | [#78](https://github.com/GarfieldZHU/Pokeco/issues/78) |
| 旷野地带南部 | 牙牙湖之眼在湖内，集汇空地和机擎市入口相接 | [#79](https://github.com/GarfieldZHU/Pokeco/issues/79) |
| 小匙镇—桌台市 | 海湾洞穴、小匙小径、平碟镇与南门 | [#80](https://github.com/GarfieldZHU/Pokeco/issues/80) |

地面、岸线和区域道路由 `regional-layouts/` 维护。每个详图在 `surface-details.json` 登记 `sheetId`、`bounds` 和 `sheetPlaces`。版本资料与独立场景的来源清单记录游戏中的连接，具体曲线和格网位置为图集的原创示意。[27 号道路](https://bulbapedia.bulbagarden.net/wiki/Kanto_Route_27) · [47 号道路](https://bulbapedia.bulbagarden.net/wiki/Johto_Route_47) · [天箭桥](https://bulbapedia.bulbagarden.net/wiki/Skyarrow_Bridge)

构建会拒绝版本或地点不匹配、锚点缺失、取景越界、旧式拉伸叠图和独立插图重叠。建筑校验按底图曲线检查完整屋顶和街道的占地，阻止穿水、重复描线和未接入区域路网的街道。Pages 打包依赖通过构建、目录校验以及 320、360、1366 CSS 像素的 Chromium 回归。地点议题在对应提交发布并复验后关闭。
