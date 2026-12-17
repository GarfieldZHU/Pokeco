# 低分场与实时程序化地形合成架构

[English](../../docs/procedural-terrain-architecture.md) | 中文 · [地形纹理升级计划](terrain-texture-plan.md) · [总体设计](design.md)

## 为什么全图铺开 L16/L32/L64 栅格瓦片不可持续

HGSS 试作（`768 × 512` 格）已证明预烘焙 WebP 金字塔在 **L1–L8** 非常高效（`5.4 MiB`，126 块），但高密度栅格体积随分辨率呈平方级膨胀：

| 覆盖范围 | L1–L8（1–8 px/格） | L16 + L32（16–32 px/格） | L64（64 px/格，全图） |
| --- | ---: | ---: | ---: |
| 仅 HGSS（`768 × 512` 格） | ~5.4 MiB（126 块） | ~50.4 MiB（~1,920 块） | ~140+ MiB（~6,144 块） |
| 全部 8 张地区图（约 10.4× HGSS） | ~55 MiB（~1,300 块） | ~525 MiB（~20,000 块） | ~1.5+ GiB（~64,000 块） |

与此同时，纯传统矢量瓦片（MVT + Canvas 2D）也无法替代当前画质：`scripts/hgss-art.ts` 的手绘地形质感依赖 7 张连续距离场（`coast`、`woods`、`relief`、`upland`、`peak`、`shoal`、`frost`）、分形山脊法线光照以及确定性树冠与岩石散布。

但 `scripts/hgss-art.ts` 本身已经揭示了破局关键：**L16 和 L32 并没有引入任何新的地理数据**——它们只是对 **L8 低分标量场** 做双线性插值（`fieldAt`），叠加几十 KiB 的源矢量轮廓（`makeMask`），再运行确定性噪点与装饰绘制（`decorate`）实时算出来的。

## 目标架构：L1–L8 栅格金字塔 + L16–L64+ 实时程序化合成

```mermaid
flowchart LR
  A[源矢量轮廓 + 城镇植被留白] --> B[Rust / Node 编译器]
  B --> C[L1–L8 栅格金字塔 / PMTiles]
  B --> D[Field Pack v1：L4/L8 打包 RGBA 标量场 + 轮廓 + 配色]
  C --> E[世界总览与地区缩放：零算力瞬开]
  D --> F{近景缩放 >= 9 px/格}
  F -->|主路径| G[WebGL2 片元着色器：实时 L16/L32/L64+，单帧 < 1 ms]
  F -->|降级路径| H[Rust/Wasm Web Worker：按需生成 512px 块 -> 共享 40 MiB LRU]
  I[可选稀疏 L64 栅格补丁] -. 仅限核心地标覆盖 .-> F
```

### 1. 分层职责与交付契约

| 缩放层级 | 交付机制 | 单地区存储 | 运行时开销与降级 |
| --- | --- | --- | --- |
| **世界总览** | 单张世界总览合成底图（规划）+ 现有 `preview.webp` / L1 | 合计 ~60–90 KiB | 支持 `<head>` 预加载，消除首屏瀑布流 |
| **L1–L8（地区级）** | 预烘焙 WebP 金字塔（后续迁至仓外单文件 `.pmtiles`，[#105](https://github.com/GarfieldZHU/Pokeco/issues/105)） | ~5–7 MiB / 图 | 全地区共享 40 MiB 解码池、视口中心优先调度、源矩形 `drawImage` 无 `ctx.clip` |
| **L16–L32+（近景级）** | **Field Pack v1 + 实时程序化合成**（WebGL2 主路径，Rust/Wasm Worker 降级） | **~300–600 KiB / 图**（节省约 90%） | 原生支持 64/128 px/格无损放大；缩放近景零瓦片网络等待 |
| **可选稀疏 L64** | 仅允许极少数核心城镇/地标按需覆盖（见下文 L64 规范） | 按补丁严格封顶 | 严禁全图铺开；缺图自动回退到程序化合成或 L8 |

### 2. Field Pack v1 数据契约

每个启用近景合成的地区版本图均发布一份版本化、内容寻址的 **Field Pack v1**（`terrain/<sheetId>/fields-v1.json` + 紧凑场纹理）：

1. **打包标量场纹理**（采样自 `4` 或 `8` px/格，无损压缩）：
   - **Field A（RGBA，8-bit/通道）**：
     - `R`：归一化 `coast` 海岸距离场（驱动浅海渐变、浪花与岸边）
     - `G`：归一化山脊 `height` 高度场（着色器内实时求梯度 `dx/dy` 算光照）
     - `B`：归一化 `woods` 林地距离场（驱动林缘阴影与树冠密度）
     - `A`：归一化 `relief` / `upland` 起伏混合权重
   - **Field B（RGBA，8-bit/通道，按地区生态可选）**：
     - `R`：`peak` 山峰距离、`G`：`shoal` 浅滩距离、`B`：`frost` 雪线距离、`A`：植被留白掩码（`clear`，编码步行道与建筑门前净空）。
2. **矢量轮廓与装饰输入**：
   - 直接复用已编译的地区 `layers` 多边形、`terrainStyle` 配色色带与确定性随机种子（`seed = hash(sheetId, styleRevision)`）；
   - 不重复存储几何；建筑留白调整仅需重算极小的 `clear` 通道。

### 3. 双引擎实时合成路径

- **引擎 1 · WebGL2 片元着色器（主路径）**：
  - 上传 Field A/B 纹理 + 当前视口裁剪的清晰地形分类掩码纹理；
  - 在 GPU 上实时计算与 `hgss-art.ts` 一致的色带映射、值噪声、山脊法线光照、海浪泡沫与岸线，**单帧耗时 < 1 ms**；
  - 确定性树冠与岩石通过实例化精灵（instanced quads）或独立缓存叠加层绘制，保证跨缩放倍率位置严格锚定；
  - 天然支持 **L16、L32、L64 及任意 DPR 屏幕**，零额外存储、零缩放弹窗/模糊闪烁。
- **引擎 2 · Rust/Wasm Web Worker（降级路径）**：
  - 将 `scripts/hgss-art.ts` 的逐像素合成内核移植为无依赖 Rust/Wasm 模块运行在 Web Worker 中；
  - 在无 WebGL2 环境下按需生成 `512 × 512` `ImageBitmap`（支持 16/32/64 任意密度）并写入现有的 **全局共享 40 MiB `SheetTexture` LRU 缓存池**，无缝兼容 Canvas 2D。

---

## 未来潜在 L64（64 px/格）栅格瓦片红线规范

**严禁对任何完整地区图铺开 L64 预烘焙栅格。** 若未来极少数旗舰城镇或地标（如若叶镇、琉璃市火山口、密阿雷中心广场）确需离线精烘 L64 栅格作为补充，必须同时满足以下 5 条红线：

1. **仅限稀疏补丁白名单**：仅允许对齐的 `32 × 32` 或 `64 × 64` 格补丁覆盖核心城镇/地标，严禁覆盖外海与大块均质草地。
2. **输出留边裁剪至 `2 px`（`pad = 2`）**：离线烘焙时保留足够大的计算晕边（`>= 16 px`），但切片落盘前裁剪到 `512 + 4 = 516 px`（每边 2 px），消除双线性接缝的同时立省 ~11% 存储与显存。
3. **专业离线编码与去 Alpha**：改用离线 AVIF（WebP `-m 6` 降级）替代浏览器 `canvas.toDataURL`；纯陆地不透明瓦片剥离 Alpha 通道。
4. **仓外 PMTiles / 外部存储分发**：L64 产物必须移出 Git 主仓，通过 manifest hash + SHA-256 校验恢复（[#105](https://github.com/GarfieldZHU/Pokeco/issues/105)）。
5. **共享显存与跳层加载**：纳入全局 40 MiB 共享解码池，直达 L64 时跳过中间 L16/L32 请求，仅在 404 时按需回退。

---

## 分阶段实施路线图（Step by Step）

| 阶段 | 具体交付物 | 退出与验收门禁 |
| --- | --- | --- |
| **Stage A · 运行时 10× 基线（已完成）** | 跨地区共享 40 MiB 解码池；视口中心优先调度；直达 L32 跳过 L16 请求（404 自动回退）；9 参数源矩形 `drawImage` 消除每帧 `ctx.clip()`。 | `tests/sheet-texture.test.ts`、`check-terrain-seams.ts`、`check-hgss.ts`、`check-hgss-closeup.ts` 在 1366/360/320 px 全过；多区总缓存 `<= 40 MiB`。 |
| **Stage B · 资产解耦与首屏拆分** | 将 L1–L8 预烘焙金字塔移出 Git 改用仓外 PMTiles + manifest SHA-256 校验（[#105](https://github.com/GarfieldZHU/Pokeco/issues/105)）；合成单张可预加载的世界总览图；将 `renderer.json` 拆为世界壳（`< 30 KiB`）+ 按地区懒加载分片；移除 `hgss` 硬编码（[#106](https://github.com/GarfieldZHU/Pokeco/issues/106)）。 | 首屏冷启动可交互时间提速 >= 3×；首包压缩体积严格 `< 250 KiB`；二次访问通过不可变内容寻址 URL 实现 0 地形网络请求。 |
| **Stage C · Field Pack v1 编译器与 HGSS 对齐** | 从 `scripts/hgss-art.ts` 抽离通用标量场编译器，为 HGSS 输出 Field Pack v1（`fields-v1.json` + 打包场纹理）。 | 全图 HGSS Field Pack 体积 `< 600 KiB`；重复构建哈希 100% 确定一致。 |
| **Stage D · Wasm Worker + WebGL2 合成试作（HGSS）** | 在 `?synth=1` 开关下实现 Rust/Wasm Worker 瓦片合成器（L16/L32/L64）与 WebGL2 片元着色器渲染器，在若叶镇与吉花市与现有烘焙 L32 对照。 | 相对烘焙 L32 的 RGB MAE `< 4.0`（0–255 色阶）；任意原点零接缝；WebGL2 单帧 `< 2 ms`，Worker 生成 512px 块 `< 40 ms`；360 px DPR 2 平移缩放 P95 `<= 16.7 ms`。 |
| **Stage E · 全世代推广（丰缘 → 帕底亚）** | 为 HGSS 默认开启 Field Pack v1 近景合成，随后按绿宝石（丰缘）→ 白金（神奥）→ 黑白（合众）→ XY（卡洛斯）→ 日月（阿罗拉）→ 剑盾（伽勒尔）→ 朱紫（帕底亚）顺序推广，仅配置各版本生态色带。 | 每地区仅发布仓外 L1–L8 PMTiles + Field Pack v1（`< 1 MiB`）；零全图 L16/L32/L64 栅格入 Git；全部 9 区通过共享显存、接缝与 360 px 帧率门禁。 |

## 后续地区施工强制规范 Checklist（从丰缘 Stage 3 起执行）

自 **丰缘（绿宝石）** 起，所有新地区施工必须遵守以下 4 条约束：

1. **禁止硬编码地区 ID**：瓦片金字塔、生态色带与 Field Pack 描述全部由编译期 manifest 声明，禁止在 `map.ts` 或 `sheet-texture.ts` 中新增 `if (id === 'emerald')` 等特判。
2. **全图预烘焙严格止步于 L8**：禁止向 Git 主仓提交全图 L16/L32/L64 WebP。`>= 16 px/格` 的近景清晰度统一由 Field Pack v1 程序化合成提供（极少数核心地标如需 L64 栅格，必须遵守上文 5 条红线）。
3. **生态色带数据驱动化**：丰缘火山灰与潜水区、神奥针叶林与雪原、阿罗拉珊瑚礁、帕底亚台地等视觉差异均抽象为配色色带与着色器参数，共用同一套合成内核。
4. **多区联合内存与性能验收**：新增任一地区纹理后，必须在单会话内连续切换并平移 `>= 3` 个已启用纹理的地区，验证全局解码显存总和严格 `<= 40 MiB` 且 360 px DPR 2 平移缩放 P95 `<= 16.7 ms`。
