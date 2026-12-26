# 地形资产管理与分发方案

[English](../../docs/terrain-assets.md) | 中文 · [地形纹理升级计划](terrain-texture-plan.md) · [低分场与实时程序化合成](procedural-terrain-architecture.md) · [跟踪 Issue #105](https://github.com/GarfieldZHU/Pokeco/issues/105)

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
| `sinnoh-base` | `data/terrain/platinum/` | [白金 L1–L8](terrain-texture-plan.md#神奥地表--白金)，CI 构建时生成，独立归档见 [#154](https://github.com/GarfieldZHU/Pokeco/issues/154) |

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
