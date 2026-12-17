[English](../../../data/terrain/README.md) | **中文**

# 详图地形试点

[第 96 号议题](https://github.com/GarfieldZHU/Pokeco/issues/96)的原创程序绘制素材，采用[项目 MIT 许可](../../../LICENSE)。素材来自 Pokéco 地形 Demo，按 d893831 的有序地形多边形与轮廓参数生成，未嵌入游戏截图。路线和地名保留交互。29 号道路历史 Demo 的六栋示意房屋曾写入贴图。现已用原始多边形重绘纯地表，旧对照图只作历史记录。

## 建筑图层约定

- `-towns` 只标识场景范围。生成预览、高清块和采样留边之前，先排除所有 `roof` 多边形。地表覆盖完整占地，禁止把屋顶、墙面、门窗、接地阴影或选中效果写进底图。地形校验值只计算地表输入。连续版本图另保留植被留白校验。
- 旧详图的 `roof` 仅作示意占地，由 `buildings` 控制。用 `map.setLayerVisibility('buildings', false)` 隐藏当前视图的建筑。纹理、路线与地名各自独立。正式建筑沿用城镇登记数据，示意占地不创建虚构地点。
- **后续自定义设计**（尚无逐栋编辑 API）按版本和稳定建筑 ID 覆盖外观、可见性与位置。新增建筑使用独立 ID。移动时同步更新门口、阴影、标签和点击范围，隐藏时禁用建筑命中。清除覆盖后恢复原记录。场景与正式登记配准后只绘制一次。外观变化复用地形缓存，移动超出留白时需重新核对植被遮挡。
- 验收时分别检查预览、高清、缺图回退和关闭纹理。隐藏后检查屋顶与阴影残留，再打开须逐像素恢复。切换建筑时不得重新请求地形。

运行 `pnpm run build` 和 `pnpm run preview`，打开 `/?lang=zh&terrain=johto-kanto-border#map`。可换用 manifest.json 中的其他场景 ID。世界地图的常规导航保持原样。安装 Playwright Chromium 后，运行 `node scripts/check-terrain-pilot.ts [输出目录]` 进行桌面和手机对照检查。

构建时先校验游戏版本、尺寸、图层和轮廓半径，再为各场景发布带版本号的纹理描述。素材过期时可先移除对应清单项。静态构建使用预生成的贴图，不会重新绘制素材。每格 16 像素，preview.webp 的长宽各缩到四分之一。x-y.webp 以原图像素起点命名，有效区边长最多 512 像素，四边各留 16 像素。高清块缺失时保留预览，预览缺失时使用矢量渲染。

## 阶段 2 · 城都与关都连续底图和世界水域

打开 `/?lang=zh&terrain=hgss#map` 可直接定位世界地图。世界图、地区图和五处地表详图共用 HGSS 坐标和同一套分辨率切片。阶段 1 的三个专用链接保留独立试作图。其他地区陆地保持原样。世界水域采用蓝色远洋渐变、青绿浅滩、深色潜水区以及独立的湖泊和潟湖配色。水深与光照均为示意。

[原创生成器](../../../scripts/hgss-art.ts)在 768 × 512 格的完整平面上按每格 8 像素计算地形遮罩、距离、山体明暗、固定种子的树丛和岸线，再缩小分级。步行道路两侧各 3 格内禁止生成树心。已登记建筑外扩 3 格，门口一侧再多留 1 格。屋顶配色、接地阴影与街巷沿用[城镇外观层](../../../typescript/town-buildings.ts)。路线、地名和建筑独立交互。外海边缘逐渐透明，露出世界海洋。

先运行 `pnpm run build`，安装 Playwright Chromium 后执行 `node scripts/bake-hgss.ts`，再构建一次发布。校验值覆盖地形、轮廓参数、游戏版本、路线、地点格和城镇留白。素材过期时回退到矢量。更改生成算法也需重新生成。每个版本含 240 × 160 总览、768 × 512 底图和每格 2、4、8 像素的 126 块切片。每块有效边长 512 像素，四周各留 16 像素。并发上限为 4，版本图解码缓存上限为 40 MiB。缺块时复用已缓存的父级或底图。

执行 `node scripts/check-terrain-seams.ts` 与 `node scripts/check-hgss.ts [输出目录] [上版dist目录]`。后者在浏览器模拟视口，可对比上版截图、逐响应 gzip 估算、120 个帧间隔和常驻版本图位图缓存。缓存统计不含临时解码、画布与显存。发布性能仍需手机实测和 Pages 复验。

## 可选近景试作

构建后运行 `node scripts/bake-hgss-closeup.ts --publish`，在 `hgss/closeup/` 生成两个稀疏试区，再重新构建。清单记录相同源哈希、32 格对齐的试区范围及 16／32 档的 512 像素核心和 16 像素留边。构建器仅复制源哈希匹配的声明瓦片。Demo 使用 `?terrain=hgss&closeup=1#map` 在近景启用，覆盖区外沿用 v1。运行 `node scripts/check-terrain-seams.ts` 和 `node scripts/check-hgss-closeup.ts` 验证接缝与回退。[底图计划与实测](../../docs/terrain-texture-plan.md)。

## 资产同步与不可变 Release 发布流程

预烘焙 WebP 瓦片**不再提交进 Git 主仓**。仓库仅追踪 `data/terrain/assets-manifest.json`、`data/terrain/manifest.json` 与本说明文档。

- **本地或 CI 恢复与校验**：执行 `node scripts/sync-terrain.ts --restore` 从 GitHub Releases 下载校验后的 `.tar.gz` 资产包并原子安装；执行 `node scripts/sync-terrain.ts --check` 完成三层校验（输入哈希、归档 SHA-256、解包后逐文件字节数与 SHA-256 且无多余文件）。
- **重烘后发布新资产**：运行烘焙脚本（`bake-hgss.ts`、`bake-hgss-closeup.ts --publish` 或后续地区生成器）后，执行 `node scripts/sync-terrain.ts --pack target/terrain-release --tag <release-tag>` 打包并更新 `data/terrain/assets-manifest.json`，再按 **创建草稿 Release → 上传归档 → 核对 SHA-256 → 正式发布（`--draft=false`）→ 提交更新后的 `assets-manifest.json`** 顺序发布。详见[地形资产管理与分发方案](../../docs/terrain-assets.md)。
