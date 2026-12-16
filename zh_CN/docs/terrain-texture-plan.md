# 地形纹理升级计划

[English](../../docs/terrain-texture-plan.md) | 中文

[P1 追踪议题 #96](https://github.com/GarfieldZHU/Pokeco/issues/96)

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
| 3. 扩展丰缘和神奥 | 丰缘从《绿宝石》126 号水路和琉璃市开始，区分海面、火山盆地和注册水下层。神奥用《白金》检验冷色林、雪线、冰湖与岸线材质。 | 按区检查海面与水下、洞口、水路出口、地区与场景配准、接缝及桌面移动端性能。记录发布提交和下一处。 |
| 4. 逐代推广 | 依次扩展合众、卡洛斯、阿罗拉、伽勒尔和帕底亚。为各版本分别审核色板、地表、DLC 和独立场景。每个版本公布材质覆盖与回退范围后再默认启用。 | 在 #5、#15 对照全量视图和缺口，逐区确认线上版本符合视觉及性能门槛。 |

## 实施进度 · 2026 年 12 月 16 日

阶段 1、2 已在[实现 PR #98](https://github.com/GarfieldZHU/Pokeco/pull/98)完成。阶段 3、4 尚未开始，后续按上方顺序推进。

| 阶段 | 状态 | 已交付与检查 |
| --- | --- | --- |
| 1. HGSS 试点 | 已完成 | 接入按版本加载的可选地形资源、渲染器、独立纹理开关及矢量回退。在 1366、360、320 CSS px 下检查边界、断崖海岸和 29 号道路；缺失资源回退通过。 |
| 2. 城都—关都连续底图 | 已完成 | 发布完整 HGSS 连续地形与水域多分辨率切片。检查世界地图水域覆盖、城都—关都配准、161 个共享锚点、可见瓦片加载、缓存淘汰、缩放过渡、切片顺序和四块交点。 |

类型检查、34 项地图测试、28 项 `pokeco-world` Rust 测试，以及图集 API、控制器、渲染几何、覆盖率和完整浏览器检查均通过。在 360 × 800 CSS px、DPR 2 下，测得地形资源约 **247.7 KiB**、解码缓存峰值 **38.9 MiB**、预热后平移缩放帧间隔 P95 约 **9.3 ms**，符合当前 250 KiB、48 MiB、33 ms 门槛。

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
