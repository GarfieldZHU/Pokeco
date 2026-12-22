# GPU 地形合成器（#143）

[English](../../docs/gpu-terrain.md) | 中文

## 架构与上线策略

现有 `SheetTexture` 统一负责请求调度、源矩形、回退裁剪、共享解码缓存（40 MiB）与 LOD。第一轮为其接入可选的 WebGL2 瓦片绘制端，同一 GPU 驻留周期只上传一次位图，按照原有调度器计算的设备像素矩形绘制。共享 CPU 缓存行为保持一致。使用原生 WebGL2，零额外运行时依赖，按需加载模块。

符合条件的地图帧采用三层合成。Canvas2D 底层绘制现有缓存海洋与矢量回退，WebGL2 中层绘制带透明度的烘焙地形，原 Canvas2D 交互层绘制线路、建筑、标注和宿主叠加层。保留底层能够在海洋上正确合成半透明海岸线和矢量回退，避免逐帧把整个视口位图上传至 WebGL。各层由浏览器合成，无逐帧跨画布读取或位图转换。两种绘制端共用带边缘填充的瓦片裁剪和父级回退规则。仅在区域底图边界互不重叠时采用分层渲染，已配准子地图与重叠底图使用原流程。

默认使用 Canvas2D。Demo 可使用 `?gpu=1#map`，API 可在 `mountAtlas` 中配置 `renderer: 'webgl2'`。原画布负责事件、键盘焦点与尺寸。WebGL2 不可用、上下文丢失、初始化或纹理分配失败、超出绘制缓冲区能力时回退到 Canvas2D。上下文恢复后重建资源，销毁实例时释放附加画布和纹理。GPU 纹理预算独立于解码缓存。首轮着色器保留烘焙颜色和透明度，遵守减少动效设置。可编程地形绘制端为后续基于数据的特效提供扩展点。

## 迭代与验收门槛

| 阶段 | 目标 | 验收 |
| --- | --- | --- |
| 1a | 可选原生 WebGL2 烘焙瓦片合成，沿用现有裁剪及 LOD | 默认及启用时首屏 ≤ 250 KiB gzip，额外模块 ≤ 8 KiB gzip；截图和瓦片接缝一致；上下文不可用/丢失回退；桌面、窄屏 DPR2 与嵌入 API；CPU 和帧耗时实测 |
| 1b | 集成 #125 光照参数、#141 水域遮罩与流动 | 独立控制，保留白天地貌颜色和标注，减少动效时静止；从数据建立遮罩；真机测试光照、水流和平移性能 |
| 2 | 若叶镇 64 × 64 格语义场试点 | 遵循[程序化地形架构](procedural-terrain-architecture.md)，实测相对于 WebP 的压缩体积（20% 为实验目标），地形边界和树冠确定性一致，语义场显存 ≤ 16 MiB，支持调色及烘焙回退 |
| 3 | 建筑和生态几何实例化 | 保证坐标、证据和点击判断一致，测试真实密集场景的 CPU、GPU、内存和视觉效果 |
| 4 | PMTiles 分发原型 | 保留不可变发布哈希，测试冷热缓存范围请求、实际托管的 HTTP 206/Content-Range、ETag 和 CORS |

在真机确认显著收益、画质一致及合理能耗前，GPU 路径保持可选。CI 软件渲染环境报告耗时，性能比较使用相同相机轨迹、视口、DPR 和缓存条件。浏览器测试覆盖像素差异、上下文回退与网络预算，既有全图和地形检查继续保障默认 Canvas2D。1a 不修改烘焙资源包及地理数据。

## 参考资料

- [MDN WebGL 上下文丢失](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/isContextLost)
- [MDN 像素存储模式](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/pixelStorei)
- [Protomaps PMTiles 概念](https://docs.protomaps.com/pmtiles/)
- [Protomaps 存储要求](https://docs.protomaps.com/pmtiles/cloud-storage)
