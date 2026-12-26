# 地形纹理升级计划

[English](../../docs/terrain-texture-plan.md) | 中文

[P1 追踪议题 #96](https://github.com/GarfieldZHU/Pokeco/issues/96) · [程序化地形材质生成指南](terrain-material-guide.md)

## 最终地图

世界总览用岸线、山脉与地区名交代地理关系。地区图呈现成片林地、起伏和沿岸浅滩。近景能读出树冠、岩面和地表颗粒。各版本分别调校材质密度与色彩，给建筑、路网、标签与洞口留出足够的对比度。平移经过瓦片边界、缩放切换画质时，地形应自然连续。

现有底图用底色和 11 种可复用矢量纹样表现 30 种材质。笔刷缓存三档密度，支持独立开关。固定落点的重复纹样能提示地形类别。新版试作用统一光照、疏密变化的树丛与沿地形边界的渐变，让林地、山体和水岸形成连续过渡。地理形状沿用图集资料，晕渲、树木和水深色带属于示意绘制。[地形笔刷](../../typescript/terrain-appearance.ts) · [纹样源码](../../typescript/terrain-motifs.ts) · [材质和视图参数](../../data/world/terrain-style.json)

## 原版与试作对照

每组对应 [`d893831`](https://github.com/GarfieldZHU/Pokeco/commit/d893831689464f4f70feb644f014dcf30563bdd0) 的同一份场景。左图由现有场景渲染器关闭路线后生成，右图由可执行纹理 Demo 使用同一组地形多边形生成，画面按场景边界截取。表后另附叠加路线与地名的版本。

| 场景 | 原始纹理 | 新版 Demo |
| --- | --- | --- |
| 白银山与都城瀑布 | ![白银山原版地形](../../docs/assets/terrain-texture-demo/johto-kanto-border-before.jpg) | ![白银山新版晕渲与雪线](../../docs/assets/terrain-texture-demo/johto-kanto-border-after.jpg) |
| 湛蓝市与断崖海岸 | ![断崖海岸原版地形](../../docs/assets/terrain-texture-demo/hgss-safari-coast-before.jpg) | ![断崖海岸新版浅滩与浪线](../../docs/assets/terrain-texture-demo/hgss-safari-coast-after.jpg) |
| 若叶镇—吉花市 29 号道路 | ![29 号道路原版地形](../../docs/assets/terrain-texture-demo/hgss-route-29-towns-before.jpg) | ![29 号道路新版林缘与海岸](../../docs/assets/terrain-texture-demo/hgss-route-29-towns-after.jpg) |

[白银山带路线与地名版](../../docs/assets/terrain-texture-demo/johto-kanto-border-routes.jpg) · [场景数据](../../data/world/scenes.json) · [原始测量记录](../../docs/assets/terrain-texture-demo/measurements.json)

原型先按整场景生成纹理，再输出有效区 512 × 512 px、每边留 16 px 采样区域的 WebP 瓦片。三场景共 35 块，未压缩重组逐像素一致。以 0–255 色阶计算，有损 WebP 的 RGB 平均绝对误差在边缘带为 4.04–4.49，块内为 3.30–3.98。评审时同时检查误差与近景可见接缝。29 号道路用已有建筑占地做示意，逐栋外观和出入口继续由 [#39](https://github.com/GarfieldZHU/Pokeco/issues/39) 追踪。

| 独立原型，本机 Chromium | 1366 × 900，DPR 1 | 360 × 800，DPR 2 |
| --- | ---: | ---: |
| 预览首次绘制，三次导航中位数 | 21.8 ms | 14.6 ms |
| 可见高清资源就绪，三次导航中位数 | 102.6 ms | 57.0 ms |
| 首个高清视口的编码子资源总量 | 914 KiB | 526 KiB |
| 平移与缩放的帧间隔 P95，采样 120 帧 | 9.2 ms | 9.2 ms |
| 多场景切换时的解码图片缓存峰值估算 | 35.7 MiB | 35.7 MiB |

模拟共享带宽 4 Mbit/s、每请求增加 80 ms 延迟时，桌面预览约 420 ms 可见，可见高清瓦片约 2.24 秒就绪。某一块返回 404 时，预览仍可见。以上为独立原型结果，正式站点首包和真实设备性能另行验收。

## 分阶段实施

| 阶段 | 实施内容 | 完成条件 |
| --- | --- | --- |
| 1. ✅ 已完成 · 接入《心金／魂银》试点 | 通过现有静态构建发布选配的地形描述与切片，按发布版本解析。接入场景渲染器及纹理开关，先做边界、断崖海岸和 29 号道路。预览优先，可见高清块按需加载。关闭纹理或资产缺失时回退至现有矢量。 | 在 1366、360、320 CSS px 对照原版。核对相机、地名、27 号道路与都城瀑布、47 号道路洞口及 29 号道路水岸。验证切换、失败回退及构建版本或游戏版本切换中的请求。 |
| 2. ✅ 已完成 · 发布城都—关都连续底图 | 从整张 HGSS 版本底图生成共享地形，按现有变换配准详图。增加按投影像素选择分辨率的可见区切片。先定好配色、建筑接地及门口与道路的植被留白。 | 验证相邻块正序与逆序、四块交点、狭窄水道、缓存淘汰及缩放过渡。核对世界、地区和详图的共用坐标，检查重点入口与返程，达到完整应用的性能和无障碍门槛。 |
| 3. 扩展丰缘和神奥 | 丰缘从《绿宝石》126 号水路和琉璃市开始，区分海面、火山盆地和注册水下层。神奥用《白金》检验冷色林、雪线、冰湖与岸线材质。保留 L1–L8（及稀疏近景补丁）作为稳定基线，同时先在若叶镇 64 × 64 格试作[分块低分场与实时程序化合成架构](procedural-terrain-architecture.md)。 | 按区检查海面与水下、洞口、水路出口、地区与场景配准、多地区共享 40 MiB 解码池与防抖动红线、接缝及桌面移动端性能。记录发布提交和下一处。 |
| 4. 逐代推广 | 依次扩展合众、卡洛斯、阿罗拉、伽勒尔和帕底亚。待若叶镇试作证明画质、GPU/CPU 显存与帧率可行后，再将分块 Field Pack 程序化合成推广为默认近景方案。每个版本公布材质覆盖与回退范围后再默认启用。 | 在 #5、#15 对照全量视图和缺口，逐区确认线上版本符合共享显存、视觉及性能门槛。 |

## 实施进度 · 2026 年 12 月 22 日

阶段 1、2 已在[实现 PR #98](https://github.com/GarfieldZHU/Pokeco/pull/98)完成。阶段 3 已覆盖丰缘与神奥地表。阶段 4 待启动。

### 阶段 3 · 丰缘地表

[绿宝石版图](hoenn-surface-plan.md)的 896 × 576 格地表已接入连续纹理。实际地图截图可查看[全区与路线](../../docs/assets/terrain-texture-demo/hoenn-whole.jpg)、[烟囱山](../../docs/assets/terrain-texture-demo/hoenn-chimney.jpg)、[雨林](../../docs/assets/terrain-texture-demo/hoenn-rainforest.jpg)及[126 号水路与琉璃市](../../docs/assets/terrain-texture-demo/hoenn-sootopolis.jpg)。

本次覆盖预览与 L1、L2、L4、L8，沿用独立路线、建筑和潜水交互。检查五片深水区、潟湖、浅滩、步行与水路交界。下一步验收线上版本，单独绘制已配准的海底场景，检查下潜和浮出后的位置。丰缘未启用 L16/L32。

**ORAS 地理复核（#138，v16 资产批次）。** [丰缘校准](hoenn-surface-plan.md#oras-地理校准--138) 已修正送神山、天气研究所桥梁、126 号水路下潜点和彩悠市，补充沙漠遗迹、新紫堇、南方孤岛，完善暮水镇珊瑚礁并移除固定海面格线。后续深化送神山登山道与山顶平台，完善浅滩、礁石、岛屿和独立水路支线。上述改动已收录于 [terrain-assets-v16](https://github.com/GarfieldZHU/Pokeco/releases/tag/terrain-assets-v16)。上方 v15 截图保留上一批基线。v16 代码与清单合入并部署后进行 Pages 验收。

### HGSS 海岸与地标复核 · #140

2026 年 12 月 22 日复核 v16 的实际 L8 瓦片和 [HGSS 版图](../../data/world/regional-layouts/hgss.json)。[#140](https://github.com/GarfieldZHU/Pokeco/issues/140) 继续开放。

| 范围 | v16 状态 | 剩余工作 |
| --- | --- | --- |
| P1 · 枯叶湾与 12 号道路 | 资产及地图数据已实现。枯叶港 [616, 316] 紧贴新海湾，水流号近岸航点为 [616, 319]，12 号道路已有跨水桥面。 | v16 部署后复验桥头、港口接驳及渡轮通行。 |
| P1 · 漩涡列岛 | 未完成。L8 实图北侧有两座小岛，南侧仍与大片陆地及主岛相连，旧包围陆地多边形仍在。 | 移除包围多边形，必要时回收主岛近岸，检查四座独立岛、四个洞口锚点及冲浪／漩涡通道。 |
| P1 · 47–48 号道路及狩猎地带 | 部分完成。47 号道路双瀑已绘制，湛蓝岛北面仍有较宽水面断口，路口 [37, 245] 位于其间。 | 衔接通往狩猎地带关口 [40, 232] 的悬崖陆路，保留洞窟分层、瀑布入口及冲浪线路，细化湛蓝岛海岸。 |
| P2 · 局部海岸自然化 | 部分完成。已有轮廓平滑，子格侵蚀目前仅用于丰缘。 | 优化边界南岸及西岸峡湾，通过共享坐标侵蚀或地形多边形确保路线和锚点不受影响。 |
| P2 · 25 号道路与正辉小屋 | 未完成。[677, 113] 附近北岸仍较平直。 | 绘制自然凸出的华蓝海角，保留陆路及小屋锚点。 |
| P2 · 阿露福遗迹与自然公园 | 部分完成。自然公园已有小片树林，阿露福遗迹仍近似普通草地。 | 增加有辨识度的石质遗迹地表与公园林荫轮廓；建筑和适用的篱笆留给独立图层。 |

优先完成 P1 水陆拓扑，再处理 P2 地貌。改动集中至下一次允许的资产发布，检查基础及稀疏近景清单、受影响 L1–L8 档接缝、路线与洞口、纹理回退、桌面和移动浏览器、实际 Pages 发布版本。建筑补完继续由 #39 追踪。

### 瀑布与水系资产批次 · #141 / #142

[terrain-assets-v16](https://github.com/GarfieldZHU/Pokeco/releases/tag/terrain-assets-v16) 包含更新后的 HGSS 基础包、HGSS 近景包和丰缘基础包（431 个文件）。完整清单还引用三个未变更的 v15 独立场景包，共六包 469 个文件。候选版本包含九个瀑布地块、水系连通性校验、桥梁和入海口修正，参见[材质与水系规则](terrain-material-guide.md)。#138、#141、#142 待线上绘制和路线验收后再关闭。12 月 22 日检查时，Pages 仍为 `6a439e00`，v16 代码和资产清单尚待部署。[线上发布清单](https://garfieldzhu.github.io/Pokeco/release.json)

### 阶段 1、2 验收记录

| 阶段 | 状态 | 已交付与检查 |
| --- | --- | --- |
| 1. HGSS 试点 | 已完成 | 接入按版本加载的可选地形资源、渲染器、独立纹理开关及矢量回退。在 1366、360、320 CSS px 下检查边界、断崖海岸和 29 号道路；缺失资源回退通过。 |
| 2. 城都—关都连续底图 | 已完成 | 发布完整 HGSS 连续地形与水域多分辨率切片。检查世界地图水域覆盖、城都—关都配准、161 个共享锚点、可见瓦片加载、缓存淘汰、缩放过渡、切片顺序和四块交点。 |

类型检查、34 项地图测试、28 项 `pokeco-world` Rust 测试，以及图集 API、控制器、渲染几何、覆盖率和完整浏览器检查均通过。在 360 × 800 CSS px、DPR 2 下，测得地形资源约 **247.7 KiB**、解码缓存峰值 **38.9 MiB**、预热后平移缩放帧间隔 P95 约 **9.3 ms**，符合当前 250 KiB、48 MiB、33 ms 门槛。

## 近景分辨率试作（#96）

**优先试作 29 号道路两端的原生 16、32 像素/格切片。** 先用同一相机比较林缘、门前草地和岸线，再决定哪些区域值得增加 64 档。沿用现有地区推广顺序。

### 首轮素材试作

若叶镇试区覆盖版本图格坐标 `[288, 352) × [288, 352)`。生成器按 16 和 32 像素/格重新绘制地形轮廓，从原来的 8 档采样光照和水深，再以目标分辨率绘制树冠等矢量细节。树的位置和植被留白沿用原始底图。建筑和路线继续分层。

| 分辨率 | 瓦片数 | 编码体积 | 最差边缘／四角误差 |
| --- | ---: | ---: | ---: |
| 16 像素/格 | 4 | 145.7 KiB | 1.95／1.71 |
| 32 像素/格 | 16 | 355.4 KiB | 2.19／2.56 |

误差按共享留边内预乘 RGB 的平均绝对差计算，色阶为 0–255。试作还以两个不同原点重绘了同一块 32 档岸线，比较编码前的像素。在 40 输出像素/格的固定视角下，32 档改善了现行 8 档的树冠和岸线清晰度，水面的原有分色仍然可见。[查看同视角对照](../../docs/assets/terrain-texture-demo/new-bark-closeup.webp)。

执行 `pnpm run build` 后运行 `node scripts/bake-hgss-closeup.ts`，可在 `target/terrain-closeup/` 得到对照图、WebP 瓦片及源数据哈希。此命令复现 #111 的首轮离线对照。表中体积是单个试区的全部瓦片总和。

### 第二轮 · 连续地图的可选高清渲染（2026 年 12 月 17 日）

若叶镇、吉花市最初两个试区分别覆盖 HGSS 版本图的 `[288,352) × [288,352)` 和 `[224,288) × [320,384)`。首版共 8 块 16 档、32 块 32 档 WebP，编码体积约 973.7 KiB。红莲岛和双子岛新增相邻试区 `[448,512) × [384,448)` 和 `[512,576) × [384,448)`，月见山新增 96 格试区 `[480,576) × [128,224)`，总计 25 块 16 档、100 块 32 档瓦片。连续火山地形及西南登陆区采用[材质生成指南](terrain-material-guide.md)的设计。构建校验源哈希和对齐覆盖范围，构建后可通过 `node scripts/bake-hgss-closeup.ts --publish` 重绘各试区，再构建发布。

预览使用 `/?lang=zh&terrain=hgss&closeup=1#map`，放大至覆盖城镇或红莲岛。只有主画布进入近景且与覆盖范围相交时才请求高清清单。16 档在 9／7.5 像素/格升降档，32 档在 18／15 像素/格升降档。可见父块和子块共享并发 4、缓存 40 MiB 的限制，工作集超过 30 块时降档。每个裁剪区仅绘制一次，缺图时按 32→16→8→基础图回退。处理超时及移出覆盖区时的请求取消。普通模式继续使用基础瓦片金字塔。

| 本地 Chromium 视口 | 最大缩放 D（设备 px/格） | 32 档的 D/L | 固定 D=40 时的 D/L |
| --- | ---: | ---: | ---: |
| 1366 CSS px / DPR 1 | 138.8 | 4.34 | 1.25 |
| 360 CSS px / DPR 2 | 94.1 | 2.94 | 1.25 |
| 320 CSS px / DPR 2 | 82.8 | 2.59 | 1.25 |

世界地图使用最小配准格子的比例计算最大镜头缩放，所以实测需求超过之前局部镜头的推算。浏览器记录了 Canvas 实际绘制的瓦片档位。D=40 时 32 档改善林缘，最深缩放仍然需要放大采样。为避免全图铺开时存储呈平方级膨胀（全图 L16/L32 约 525 MiB、L64 约 1.5 GiB），运行时已落地全地区共享 40 MiB 解码池、视口中心优先调度、直达 32 档跳过 16 档请求（缺图自动回退）及源矩形 `drawImage` 无 `ctx.clip()` 绘制；后续所有地区的 L16/L32 及潜在 L64 扩展均遵循[低分场与实时程序化地形合成架构](procedural-terrain-architecture.md)。

| 当前 8 档 | 可选 32 档 |
| --- | --- |
| ![8 档林缘](../../docs/assets/terrain-texture-demo/runtime-forest-8.webp) | ![32 档林缘](../../docs/assets/terrain-texture-demo/runtime-forest-32.webp) |

本地浏览器覆盖两处城镇、覆盖外沿、8/16/32 选档、建筑隐藏与恢复且无地形重请求、清单和高清缺图、部分瓦片失败及移出范围取消。16／32 档公共镇区边界及四角误差均低于现行阈值。普通首屏和试区外无高清请求。360 CSS px / DPR 2 的平移缩放 P95 约 16.7–16.8 ms，版本图驻留缓存低于 40 MiB。整页首包的估算约 264.6 KiB，仍高于 250 KiB 目标，高清总传输量依赖实际移动路径。真机耗时、地形总解码和瞬时内存、独立 29 号道路场景及线上预览待验，暂不默认启用。

### 世界总览清晰度

1366 CSS px / DPR 2 的视口下，HGSS 入场宽度约 537 个设备像素，世界镜头缩放 2.05 时约 1100 像素。原实现始终放大 240 × 160 预览，并通过总览缓存画布再次采样。现在总览主画布直接按设备分辨率绘制纹理。小屏沿用预览，超过 0.40 设备像素/格时请求现有 768 × 512 父图；放大总览超过 1.05 像素/格时可选可见的 2 档瓦片。注册详图背景和小地图继续使用轻量预览。无须新增地形素材或高清档位。Retina 父图额外传输 62.6 KiB，原定首包 250 KiB 仍是待优化的实测约束。

| 原版 | 自适应直接绘制 |
| --- | --- |
| ![原版 Retina 总览](../../docs/assets/terrain-texture-demo/overview-retina-before.webp) | ![新版 Retina 总览](../../docs/assets/terrain-texture-demo/overview-retina-after.webp) |

### 为什么放大后会模糊

[连续 HGSS 底图资产包](../../data/terrain/assets-manifest.json)提供 1、2、4、8 像素/格（通过 `node scripts/sync-terrain.ts --restore` 恢复，详见[地形资产管理与分发方案](terrain-assets.md)）。[独立试作图](../../typescript/scene-texture.ts)的高清资源为 16 像素/格，使用场景自己的坐标。请分别测量[连续地图](https://garfieldzhu.github.io/Pokeco/?lang=zh&terrain=hgss#map)和[29 号道路试作图](https://garfieldzhu.github.io/Pokeco/?lang=zh&terrain=hgss-route-29-towns#map)。两者的格子可能覆盖不同地理范围。

按画布变换测得每格实际需要的设备像素 D，再除以当前实际绘制的档位 L。D/L 大于 1 表示放大采样。记录当前瓦片、回退父级和请求中的目标档，区分加载时的短暂模糊和高清到齐后仍缺像素的情况。[选档代码](../../typescript/sheet-texture.ts)会在可见块超过 30 时降档。[画布](../../typescript/map.ts)将 DPR 限制为 3。

例如[局部视图上限](../../typescript/map-gestures.ts)按 16 × 12 格计算。地图画布宽 320 CSS px、高度至少 240 CSS px、DPR 2 时，每格需要 40 个设备像素。下表是按尺寸推算的单轴放大倍数，实际以地图画布和相机为准。

| 原生像素/格 | 8 | 16 | 32 | 64 |
| --- | ---: | ---: | ---: | ---: |
| D = 40 时的 D/L | 5× | 2.5× | 1.25× | 0.625× |
| 768 × 512 格整版该档的 512 px 瓦片数 | 96 | 384 | 1,536 | 6,144 |

8 档实有 3,836,762 字节。32 档若整版生成，单张 RGBA 画布即需 1.5 GiB，另需地形遮罩和距离场。先做局部分块。以对齐瓦片边界的 64 × 64 格试区为例，16 和 32 档合计只需 20 块。编码体积与耗时由试作实测。放大既有 WebP 或调高压缩质量无法补回缺失的树冠、岩面和水纹。新纹理提高绘制精度，地理精度仍由原始几何和证据决定。

### 拟实施顺序与验收

1. **记录基线。** 在若叶镇、吉花市、白银山和双子岛水道固定相机，保存默认、最大缩放、拖动停止后及资源到齐后的原尺寸截图。记录 D/L、请求数、传输字节、高清就绪时间与降档原因。若主要问题是父级长期未替换或 30 块限制，先修复调度。
2. **按原始几何生成。** 将[生成器](../../scripts/hgss-art.ts)的固定采样率改为参数。树心、光照、噪声与植被留白使用统一版本图坐标和稳定种子，随档位增加细节。树冠位置、岸线和阴影范围在格坐标中固定。按最大滤波、树冠和截断距离半径计算构建留边，另留 16 px 输出采样边。比较整块与分块核心像素、四角及跨档边界。建筑、标签、路线和洞口继续独立绘制，隐藏建筑时检查地面。[分层约定](../data/terrain/README.md)
3. **按可见区域加载。** 在[构建器](../../scripts/build-atlas-api.ts)和读取端保留 v1，新增可选的按版本、视图、档位、行列标记覆盖范围的独立清单。进入近景后才加载。连续图先提供 16 档父块，再补 32 档。独立试作图以自己的 16 档作父级，增加分级缓存和淘汰。仅请求清单内的可见块，按 D 选档并设置不同的升降档阈值。缺块、超时、离开覆盖区或内存不足时逐级回退，取消过期请求。透明岸线每像素只合成一次。
4. **决定扩展或回退。** 建议在试区稳定近景 D/L ≤ 1.5，超过时先核对降档原因。仅在 32 档仍不足且对照有可见收益时试作局部 64 档。比较相同视口与网络下的冷启动、连续拖动、反复缩放、乱序加载和 404。在 1366、360、320 CSS px 及 DPR 1/2/3 下复测，并在真机上验证。普通首屏新增高清请求为 0，首包 ≤250 KiB，版本图缓存 ≤40 MiB，地形解码总缓存 ≤48 MiB，并发 ≤4，360 × 800、DPR 2 的帧间隔 P95 ≤33 ms。另记瞬时解码和画布内存。验收通过再扩展至白银山、双子岛及后续地区。超预算时停用可选清单，回到既有资源。

参考 [MDN 设备像素比](https://developer.mozilla.org/en-US/docs/Web/API/Window/devicePixelRatio) · [MapLibre 栅格源与最大缩放](https://maplibre.org/maplibre-style-spec/sources/#raster) · [OpenSeadragon 分级切片与重叠边](https://openseadragon.github.io/examples/tilesource-dzi/)

## 构建与运行时约定

- **数据与落点。** 使用版本图或场景原生坐标，从现有地形多边形编译共享边界。共用底面的视图从同一版本图取样，独立场景使用自己的坐标。保留路线图、稳定 ID 和图层转接锚点的来源。先利用已知地形求岸线再裁切，邻区资料缺失时保留低精度底图。
- **生成与拼接。** 以版本图或视图 ID、全局位置和样式修订号确定取样。树丛、阴影和岸线在各层级共享坐标。大图分块构建时，先限制距离场与滤波半径，再按最大半径确定计算留边。输出采样留边从原型的 16 px 起步，逐分辨率验证。两种留边分别保障构建邻域与绘制采样。
- **静态交付。** 描述文件与切片位于同一发布资产目录，缓存键包含发布版本、视图、图层、分辨率和行列。初次进入先画轻量矢量总览。活跃视图优先加载预览，只请求可见高清块。限制并发、去重，丢弃失效请求结果，按解码字节控制最近最少使用缓存。缺块继续显示预览。路线、地名、建筑、洞口与遭遇仍由各自图层绘制。
- **发布验收。** 执行 `pnpm run build`、`node scripts/check-atlas-api.ts`、`node scripts/check-atlas-browser.ts`、`node scripts/check-atlas-view-coverage.ts`，加上接缝与回退用例。在相同设备与负载比较父版本，记录首张可用图、请求数、压缩字节、解码缓存峰值和预热后帧间隔 P95。沿用既有预算，初始应用、Wasm 及地图合计 **250 KiB**，解码地形缓存 **48 MiB**，**360 × 800 CSS px、DPR 2** 平移缩放帧间隔 **P95 33 ms**。线上复验前比对 Pages 的 `release.json` 提交。

## 相关文档

- [证据驱动的地形与制图](evidence-led-cartography.md) · [地图设计与加载预算](map-design.md) · [图集 API](api.md) · [地图数据手册](map-data.md)
- [地表配准与接缝检查](map-fusion-review.md) · [地图扩建计划](atlas-expansion-plan.md) · [地区覆盖矩阵](region-coverage.md) · [地图图层与入口](layered-atlas.md)
- [HGSS 清单](hgss-inventory.md) · [HGSS 版本登记](hgss-register.md) · [丰缘地表方案](hoenn-surface-plan.md) · [城镇建筑计划](town-buildings.md)
- [Tom Patterson 多尺度地形晕渲](https://www.shadedrelief.com/web_relief/) · [Mapbox 瓦片缓冲](https://docs.mapbox.com/help/troubleshooting/working-with-large-geojson-data/#adjusting-the-buffer) · [MDN Canvas 优化](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas)

## 神奥地表 · 白金

世界与地区视图共享 896 × 576 格底图。预览图为 280 × 180。一次生成 7,168 × 4,608 全图后缩放到 L1/L2/L4/L8。L2 起使用 512 像素瓦片，每侧外延 16 像素。线路、地名、转场和建筑独立绘制。关闭纹理后按同一组轮廓绘制矢量地形。

| 游戏地理依据 | 本项目的表现方式 |
| --- | --- |
| [天冠山](https://bulbapedia.bulbagarden.net/wiki/Mount_Coronet)、[216 号道路](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_216)、[217 号道路](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_217) | 南北主脊和支脉向枪之柱抬升，高处常年覆雪。北部港口近海地势放缓，雪原上绘制雪堆和覆雪针叶树，睿智湖沿岸采用冷色浅水。 |
| [花苑花田](https://bulbapedia.bulbagarden.net/wiki/Floaroma_Meadow)、[大湿地](https://bulbapedia.bulbagarden.net/wiki/Great_Marsh)、[212 号道路](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_212) | 百代森林西侧绘制成片花带，湿原市附近绘制浅洼、泥地与芦苇。湿地色差仅作装饰。 |
| [严酷山](https://bulbapedia.bulbagarden.net/wiki/Stark_Mountain)、[228 号道路](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_228)、[223 号水路](https://bulbapedia.bulbagarden.net/wiki/Sinnoh_Route_223) | 东北火山采用火山灰色坡面与暗色环缘，228 号道路绘制风沙纹理，通往冠军之路的瀑布两侧补上岩壁。 |

地貌范围和路线转折在 `data/world/regional-layouts/platinum.json` 调整。版本连接与来源见 `data/world/editions/platinum.json`。高度、湖水色阶所暗示的深度、岸线、进港路径与植被位置均为项目示意，材质算法在 `scripts/hgss-art.ts`。烘焙时在侵蚀后的地表同时验证折线和圆角路线，交接处保留最多五格余量，渡船全程检查水面。立志湖、睿智湖与送行之泉的步行标记落在岸边。地下与反转世界继续通过原有地点 ID 转场。

恢复标准数据并安装 Playwright Chromium 后运行 `POKECO_BAKE_SINNOH=1 pnpm run build`。两个 CI 工作流直接使用当次构建输入。若需本机复用，构建后执行 `node scripts/bake-hgss.ts --sheet platinum`，再常规构建。用 `node scripts/check-atlas-api.ts`、`node scripts/check-terrain-seams.ts` 与 `node scripts/check-hgss.ts` 检查地形锚点、瓦片交界、雪峰、预览传输及共享 40 MiB 缓存。后续追踪[独立归档 #154](https://github.com/GarfieldZHU/Pokeco/issues/154) 与[近景及转场 #155](https://github.com/GarfieldZHU/Pokeco/issues/155)。
