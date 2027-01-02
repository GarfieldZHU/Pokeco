# 地形资产管理与分发方案

[English](../../docs/terrain-assets.md) | 中文 · [地形纹理升级计划](terrain-texture-plan.md) · [低分场与实时程序化合成](procedural-terrain-architecture.md) · [跟踪 Issue #105](https://github.com/GarfieldZHU/Pokeco/issues/105)

[合众与卡洛斯本地预览](kalos-unova-survey.md)

## v20

[v20](https://github.com/GarfieldZHU/Pokeco/releases/tag/terrain-assets-v20) 使用 2027 年 1 月 2 日授权的单次额外发布。神奥底图与近景、合众底图、卡洛斯底图共 709 个文件，另六包沿用原有下载地址。完整清单共 10 包、1,178 个文件。常规构建已包含《X／Y》。

## v19

[v19](https://github.com/GarfieldZHU/Pokeco/releases/tag/terrain-assets-v19) 于 2026 年 12 月 30 日获单次额外授权发布。城都关都基础、近景和合众基础共 431 个文件，复用六个包后合计九包 1,002 个文件。三个公开归档已逐个下载并核对大小和 SHA-256。常规额度不变。回滚时一并恢复 `1847e35` 的源码与清单。

## 本地累计资产 · #151 和 #155

`POKECO_TERRAIN_STAGE=1` 将地区底图的读写限定在 `target/terrain-stage/`。正式清单的恢复与哈希验证仍读取 `data/terrain/`。首次构建可能提示缺少或过期的地形并生成矢量底图，用来获取最新的 renderer.json。烘焙后再构建一次，确认没有回退提示。已有匹配的暂存瓦片时仅需导出环境变量，再构建与预览。这里的 `--publish` 只写本机近景文件。

```sh
export POKECO_TERRAIN_STAGE=1
pnpm run build
for sheet in hgss emerald platinum black-white x-y
do
  node scripts/bake-hgss.ts --sheet "$sheet" || exit 1
done
node scripts/bake-hgss-closeup.ts --publish
node scripts/bake-hgss-closeup.ts --publish --platinum
pnpm run build
node scripts/check-atlas-api.ts
node scripts/check-hgss.ts
node scripts/check-terrain-seams.ts
node scripts/check-hgss-closeup.ts target/review151
node scripts/check-terrain-effects.ts
node scripts/check-atlas-browser.ts
node scripts/check-atlas-view-coverage.ts
node scripts/check-platinum-review.ts
pnpm run preview
```

打开 `/?closeup=1#map` 测试近景，关闭参数可对照 L8。保留暂存目录备份，cargo clean 会删除 target。取消环境变量后重新构建可退出暂存流程。旧发布资产与新地形哈希不匹配时会回退为矢量。发布前仍须按下文流程打包、验证并更新清单，单独推送这批地形源码会导致 CI 的旧资源校验失败。

## 本地归档演练 · #154

[v18](https://github.com/GarfieldZHU/Pokeco/releases/tag/terrain-assets-v18) 为[内陆水域复核](terrain-texture-plan.md)替换了 v17 的五个地区包。维护者于 2026 年 12 月 28 日批准本次额外发布。常规检查器仍将 v17 和 v18 都计入本周总数。回滚至 v17 时，使用 `6ae294a` 的源码和清单，并按清单恢复对应瓦片。

v17 五个新归档与 v15 的三个独立场景合计 826 个文件。神奥基础包 176 个，近景包 181 个。两个工作流按清单缓存、恢复并校验地形，构建不再临时烘焙神奥。近景在客户端仍按需开启。v17 清单引用五个新归档和三个保留场景。

在独立的临时仓库副本中，将暂存的 hgss、emerald、platinum 三个目录复制到空的 data/terrain/，保留两个受版本控制的 JSON。以下命令改写副本的清单。将候选清单复制到第二个无瓦片的副本，取消暂存环境变量，按包指定本地归档路径恢复五个新包，再按原 URL 恢复其余场景。

```sh
for id in sinnoh-base sinnoh-closeup hgss-base hgss-closeup hoenn-base
do
  node scripts/sync-terrain.ts --pack "$ARCHIVES" --tag "$TAG" --package "$id" || exit 1
done
# In the clean copy with the candidate manifest
unset POKECO_TERRAIN_STAGE
for id in sinnoh-closeup sinnoh-base hgss-base hgss-closeup hoenn-base
do
  node scripts/sync-terrain.ts --restore --archive-dir "$ARCHIVES" --package "$id" || exit 1
done
node scripts/sync-terrain.ts --restore
node scripts/sync-terrain.ts --check
CI=1 pnpm run build
```

ARCHIVES 须为绝对路径，TAG 仅为候选标签。发布前重新检查配额及远端摘要。回滚时将源码、工作流与清单一同恢复到 `ea97c88`，重新恢复并校验 v16 的 469 个文件，沿用该版本神奥构建流程。

## 1. 区分构建资产与运行时分发

```mermaid
flowchart LR
  A[Git 主仓<br/>源码与 Manifest] --> B[CI 恢复与三层校验]
  C[GitHub Releases<br/>烘焙资产包] --> B
  B --> D[构建静态网站]
  D --> E[GitHub Pages]
  E --> F[用户浏览器按需加载瓦片]
```

- **构建期资产存储**：预烘焙的 WebP 地形瓦片移出 Git 主仓，作为不可变 `.tar.gz` 归档发布到 GitHub Releases（使用版本化 `terrain-assets-vN` Tag）。Git 主仓仅保留烘焙脚本、`data/terrain/assets-manifest.json` 和 `data/terrain/manifest.json`。
- **运行时分发**：静态构建将恢复的瓦片打包进 `dist/assets/<hash>/terrain/` 并由 GitHub Pages 提供服务，现阶段前端渲染器无需任何改造。
- **已知边界**：GitHub Pages 仍存在 **1 GB 站点总容量上限**，待多地区规模化逼近该上限时，再向独立对象存储与 PMTiles 演进（见第 4 节）。

## 2. 按地区与用途拆分资产包粒度

资产包按地区和用途独立拆分，某个地区重烘时只需发布和下载发生变化的单个包：

| 资产包 ID | 解包目录 | 内容 |
| --- | --- | --- |
| `hgss-base` | `data/terrain/hgss/`（不含 `closeup/`） | 城都—关都 L1–L8 连续金字塔与预览图 |
| `hgss-closeup` | `data/terrain/hgss/closeup/` | 局部 L16/L32 高清试区补丁 |
| `scene-johto-kanto-border` | `data/terrain/johto-kanto-border/` | 城都—关都边界独立场景试作 |
| `scene-hgss-safari-coast` | `data/terrain/hgss-safari-coast/` | 湛蓝市断崖海岸独立场景试作 |
| `scene-hgss-route-29-towns` | `data/terrain/hgss-route-29-towns/` | 29 号道路独立场景试作 |
| `hoenn-base` | `data/terrain/emerald/` | 丰缘《绿宝石》L1–L8 连续底图与预览图 |
| `sinnoh-base` | `data/terrain/platinum/` | 白金预览与 L1–L8，排除 closeup |
| `sinnoh-closeup` | `data/terrain/platinum/closeup/` | 白金稀疏 L16/L32，独立恢复 |

每个归档文件名包含 8 位 SHA-256 哈希前缀（如 `hgss-base-7b931f88.tar.gz`），确保内容不可变与可追溯。

### 不可变 Release 发布流程

更新资产包时按以下顺序操作，并保持正式 Release 与资产清单一致：
1. 本地重烘更新的瓦片（如 `node scripts/bake-hgss.ts`）。
2. 打包归档并生成 `data/terrain/assets-manifest.json`：
   ```bash
   node scripts/sync-terrain.ts --pack target/terrain-release --tag <release-tag>
   ```
3. 创建 **草稿（Draft）** GitHub Release 并上传 `.tar.gz` 归档。
4. 发布前立即运行 `node scripts/check-terrain-release-cadence.ts`。脚本读取公开 Release 清单，超出节奏时会拒绝发布。
5. 核对每个归档的 SHA-256 和字节数与 manifest 一致，再正式发布（`--draft=false`）。
6. 通过 PR 提交更新后的 `data/terrain/assets-manifest.json`，确认 CI 能从正式 Release 自动恢复并通过三层校验。

### 发布频率与保留策略

频率规则从保留的 `terrain-assets-v14` 之后首次发布的地形资产 Release 开始生效，按上海时区的自然周计算：
- 每周一至周日最多发布 **2 个地形资产 Release**。
- 周一至周四合计最多发布 **1 个**。
- 周五、周六、周日没有额外的每日上限，仍受每周 2 个总量限制。
- 每个携带一个或多个资产的已发布 `terrain-assets-vN` Release 计 1 次。草稿不计入。使用新版本 Tag 发布替代包仍计 1 次。
- 保留 `terrain-assets-v12`、`v13`、`v14` 作为回滚版本。已清理所有早于 `v12` 的 Release。清理后续版本前，应确认当前 manifest 和受支持的部署均不再引用该版本。

频率检查只读 GitHub Release 清单。上传草稿后、正式发布前立即运行一次。

**2026 年 12 月 22 日发布记录。** 周一发布 v15 后，维护者批准提前使用本周末发布额度，于周二发布 [v16](https://github.com/GarfieldZHU/Pokeco/releases/tag/terrain-assets-v16)。本周两次额度已用完，下一批从 12 月 28 日（中国标准时间）起可按规则发布。v16 清单引用三个更新包及三个保留的 v15 独立场景包，共校验 469 个文件。对应源码和清单合入并经 CI 部署后，Pages 才能使用新资产。

## 3. 三层校验体系与统一过期策略

`scripts/sync-terrain.ts` 提供三层独立校验：

1. **输入哈希（`inputHash`）**：综合覆盖地图几何、调色板、植被留白（`sourceHash`）以及生成脚本、图像格式、压缩质量、瓦片尺寸与留边（`bakeConfig`），用于识别是否需要重新烘焙。
2. **归档哈希（`archive.sha256` 与 `bytes`）**：下载 `.tar.gz` 后解包前校验完整字节数与 SHA-256。
3. **文件哈希（`files`）**：解包后逐文件校验字节数与 SHA-256，严格拦截缺失、损坏以及多余文件。

- **CI 缓存策略**：CI 按 `hashFiles('data/terrain/assets-manifest.json')` 缓存 `data/terrain/`，即便缓存命中也**必须执行** `node scripts/sync-terrain.ts --restore` 与 `--check`。
- **统一过期纹理策略**：在 `pnpm run build` 中，当本地纹理过期或缺失时，**CI 环境（`process.env.CI`）严格报错失败**，防止静默发布过时底图；**本地开发则仅打印警告并降级回退矢量渲染**，不影响离线调试。

## 4. 向 PMTiles 与独立对象存储的阶段演进

| 阶段 | 资产策略 | 演进触发条件 |
| --- | --- | --- |
| **当前（HGSS、绿宝石）** | GitHub Release（`.tar.gz`）构建恢复 + GitHub Pages 运行时分发 | #105 落地基线 |
| **丰缘、神奥扩展** | 按地区独立发布（`hoenn-base`、`sinnoh-base`）、增量 `--restore --package <id>` | 阶段 3 推广 |
| **多世代规模化** | 单文件 **PMTiles** + 独立对象存储（如 Cloudflare R2 / 静态 CDN） | 接近 GitHub Pages 1 GB 容量限制或零散小文件部署过慢 |

切换到 PMTiles 前需专项验证 HTTP `Range` 请求、CORS 跨域配置、Pokéco 自定义格网坐标到瓦片索引的映射，以及目标存储的免费/计费配额（如 Cloudflare R2 的存储量与 Class B 请求次数限制）。

### 丰缘路线调整

丰缘烘焙校验覆盖地形、轮廓参数及实际参与绘制的净空区。单独修改道路标签无需发布新瓦片。v15 也曾将冲浪线排除在烘焙校验之外。引入引导礁石以后，丰缘校验涵盖冲浪和渡轮几何、礁石布局、材质算法版本及路线圆角参数，以确保通航净空。v15 迁移时从原版图计算 `paintHash`，并绑定包内 manifest 的 SHA-256。调整 126 号水路后本地重烘，175 张 WebP 逐字节相同。下一次正常烘焙和打包将直接使用新哈希并移除迁移字段。请勿手改该字段跳过过期检查。
