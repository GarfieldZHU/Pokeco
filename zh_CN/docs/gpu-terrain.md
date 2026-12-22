# GPU 地形合成器（#143）

[English](../../docs/gpu-terrain.md) | 中文

## 架构与上线策略

现有 `SheetTexture` 统一负责请求调度、源矩形、回退裁剪、共享解码缓存（40 MiB）与 LOD。第一轮为其接入可选的 WebGL2 瓦片绘制端，同一 GPU 驻留周期只上传一次位图，按照原有调度器计算的设备像素矩形绘制。共享 CPU 缓存行为保持一致。使用原生 WebGL2，零额外运行时依赖，按需加载模块。

符合条件的地图帧采用三层合成。Canvas2D 底层绘制现有缓存海洋与矢量回退，WebGL2 中层绘制带透明度的烘焙地形，原 Canvas2D 交互层绘制线路、建筑、标注和宿主叠加层。保留底层能够在海洋上正确合成半透明海岸线和矢量回退，避免逐帧把整个视口位图上传至 WebGL。各层由浏览器合成，无逐帧跨画布读取或位图转换。两种绘制端共用带边缘填充的瓦片裁剪和父级回退规则。仅在区域底图边界互不重叠时采用分层渲染，已配准子地图与重叠底图使用原流程。

默认使用 Canvas2D。Demo 可使用 `?gpu=1#map`，API 可在 `mountAtlas` 中配置 `renderer: 'webgl2'`。原画布负责事件、键盘焦点与尺寸。WebGL2 不可用、上下文丢失、初始化或纹理分配失败、超出绘制缓冲区能力时回退到 Canvas2D。上下文恢复后重建资源，销毁实例时释放附加画布和纹理。同一文档中的实例共享独立的 24 MiB GPU 纹理预算；每个合成器绘制缓冲区限制为 8,388,608 像素，并校验实际分配尺寸。相机、可见地形配置、设备尺寸和瓦片版本相同时，前景刷新可复用已合成的地形帧。瓦片到达、相机或图层改变、上下文恢复及文档重新可见均使复用失效。首轮着色器保留烘焙颜色和透明度，遵守减少动效设置。可编程地形绘制端为后续基于数据的特效提供扩展点。

## 迭代与验收门槛

| 阶段 | 目标 | 验收 |
| --- | --- | --- |
| 1a | 可选原生 WebGL2 烘焙瓦片合成，沿用现有裁剪及 LOD | 默认及启用时首屏 ≤ 250 KiB gzip，额外模块 ≤ 8 KiB gzip；截图和瓦片接缝一致；上下文不可用/丢失回退；桌面、窄屏 DPR2 与嵌入 API；CPU 和帧耗时实测 |
| 1b | 集成 #125 光照参数、#141 水域遮罩与流动 | 独立控制，保留白天地貌颜色和标注，减少动效时静止；从数据建立遮罩；真机测试光照、水流和平移性能 |
| 2 | 若叶镇 64 × 64 格语义场试点 | 遵循[程序化地形架构](procedural-terrain-architecture.md)，实测相对于 WebP 的压缩体积（20% 为实验目标），地形边界和树冠确定性一致，语义场显存 ≤ 16 MiB，支持调色及烘焙回退 |
| 3 | 建筑和生态几何实例化 | 保证坐标、证据和点击判断一致，测试真实密集场景的 CPU、GPU、内存和视觉效果 |
| 4 | PMTiles 分发原型 | 保留不可变发布哈希，测试冷热缓存范围请求、实际托管的 HTTP 206/Content-Range、ETag 和 CORS |

在真机确认显著收益、画质一致及合理能耗前，GPU 路径保持可选。CI 软件渲染环境报告耗时，性能比较使用相同相机轨迹、视口、DPR 和缓存条件。浏览器测试覆盖像素差异、上下文回退与网络预算，既有全图和地形检查继续保障默认 Canvas2D。1a 不修改烘焙资源包及地理数据。

## 后续实现契约

- **水流与光照。** 地形遮罩遵循原始地区多边形及绘制顺序，包括 v16 地形发布中新增的 `waterfall`。以对齐的地块坐标输出水域覆盖及流向，边缘向内部羽化，避免跨越海岸、桥梁或相邻陆地。材质类别保持无损。使用时间 uniform 控制水体着色器，减少动效时静止，光照（#125）独立可配置。光照参数沿用现有控制，流向以核实的地理数据为准。地形动效推进时需使复用键失效，静止标注和交互仍可复用底层静态几何。
- **语义场试点。** 每块 `64 × 64` 格，每格 4 个采样，分别编码材质类别、岸距、地形起伏和植被或水体遮罩。类别采用最近邻采样，连续场用插值采样。对比若叶镇同一区块的无损场编码体积、解码显存与现有烘焙瓦片，保持填充边界坐标及确定性锚点一致。20% 体积目标由实测和视觉验收决定。
- **实例化。** 保留稳定要素 ID、已核实位置、CPU 点击判断和图层次序。按几何体、材质和混合顺序分组可见实例，在位置或样式变化时更新实例缓冲，移动相机时只更新相机及动画参数。启用每类批次前验证地理要素、选中状态一致，实测绘制次数。
- **范围分发。** 每个地区采用平面 PMTiles 归档，层级 `L` 映射为 `z = ceil(log2(max(sheet width, sheet height) / tile size)) + log2(L)`，最小为零；瓦片 x/y 沿用原列号、行号。总览和低密度回退可继续单独读取。保持 WebP 边缘填充、不可变发布元数据和原始文件 SHA-256，测试归档目录、缺失瓦片回退。较小归档可在 Pages 托管，外部存储需提供跨域 Range 及可读响应头。

2026-12-22，对提交 `3d22249` 的已发布 HGSS 预览请求 `Range: bytes=0-63`，Pages 返回 HTTP 206、`Content-Range: bytes 0-63/8816`、`Content-Length: 64`、`Accept-Ranges: bytes` 和 `ETag`。加 `Origin` 后同样返回 `Access-Control-Allow-Origin: *`，但未通过 `Access-Control-Expose-Headers` 暴露 ETag 与 Content-Range。已证实同源 Demo 或 iframe 的范围传输能力，跨源 SDK 还需确保浏览器可读取必要响应头，或选用适配的范围客户端。归档格式与延迟实验仍单独验收。[已发布资源](https://garfieldzhu.github.io/Pokeco/assets/d1881fac8d1a07b69c71c5bf/terrain/hgss/preview.webp)

## 可重复验证

```sh
node scripts/check-gpu-terrain.ts --baseline
node scripts/check-gpu-terrain.ts
node scripts/check-gpu-terrain.ts --metal # macOS，Chromium ANGLE Metal
node scripts/check-gpu-terrain.ts --browser=firefox
node scripts/check-gpu-terrain.ts --browser=webkit
```

浏览器测试覆盖 DPR2 桌面和窄屏下的世界总览、HGSS、丰缘，以及 HGSS 稀疏近景。比较合成截图，测量各 60 帧的连续平移缩放及静止前景刷新，检查已上传纹理复用、图层切换、已配准海底子地图、上下文不可用与丢失恢复、日语 SDK 挂载及 iframe 键盘焦点。截图门槛为每像素 RGB 最大通道差均值 &lt; 2.5/255，差值超过 20/255 的像素不足 2.5%。调度器单元测试要求填充瓦片源矩形与设备像素目标矩形完全一致，覆盖总览低密度缩放。CI 执行 Chromium 对比。报告首屏含 PNG 原始字节与文本/Wasm gzip 大小、绘制提交耗时及 rAF 间隔。

## 试点实测（2026-12-22）

本机 Apple M4 Pro、v16 地形及 API 1.11 候选版本、桌面 1280 × 900 / DPR2。每行对比同一发布、相机轨迹及暖缓存条件，60 帧绘制提交，分位数排除前 10 帧。CPU 数据为主线程绘制提交耗时，帧间隔为包含浏览器调度的 rAF 时间。单位毫秒，P95（Canvas2D → WebGL2）。

| 引擎 | 平移缩放 CPU | 平移缩放帧间隔 | 静止刷新 CPU | 静止刷新帧间隔 | GPU 首屏 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chromium SwiftShader | 0.4 → 0.6 | 28.2 → 30.5 | 0.3 → 0.3 | 27.7 → 18.1 | 244.0 KiB |
| Chromium ANGLE Metal | 1.1 → 1.2 | 18.3 → 18.2 | 1.4 → 1.0 | 18.5 → 18.5 | 246.2 KiB |
| Firefox | 23 → 21 | 24 → 24 | 24 → 5 | 25 → 23 | 246.2 KiB |
| WebKit | 1 → 1 | 13 → 14 | 2 → 1 | 13 → 13 | 244.0 KiB |

Firefox 静止刷新绘制中位数 23 → 3 ms（7.7 倍），Metal Chromium 静止刷新 P95 1.4 → 1.0 ms（降低 29%）。GPU 模块和配套路径首屏增量为 3,199 压缩字节。各引擎的桌面与 360 CSS px / DPR2 验证均通过。测试截图中最大平均通道差为 0.69/255，差值超过 20/255 的像素不足 0.015%，神奥纯矢量回退像素完全一致。还校验窗口缩放后的底层与交互层对齐，以及预览/瓦片缺失时沿用现有调度回退。

初次实测完整版 Chromium 超出 250 KiB 门槛，WebKit 重复读取渲染数据与 Wasm（默认首屏 365,281 压缩字节）。Demo 现直接与图集客户端共享提前请求的响应，并使用由既有图标缩放得到的 32 px 浏览器页签图标。WebKit 默认首屏降至 246,684 字节（降低 32.5%），启用 GPU 后为 249,883 字节。两项启动数据均有唯一传输断言。连续平移缩放的 GPU 收益因引擎而异，试点继续可选启用。1b 与后续阶段需独立基准及验收。

## 参考资料

- [MDN WebGL 上下文丢失](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/isContextLost)
- [MDN 像素存储模式](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/pixelStorei)
- [Protomaps PMTiles 概念](https://docs.protomaps.com/pmtiles/)
- [Protomaps 存储要求](https://docs.protomaps.com/pmtiles/cloud-storage)
