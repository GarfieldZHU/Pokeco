# ![Pokéco](../docs/assets/pokeco-banner.jpg)

[English](../README.md) | 中文

[![CI](https://github.com/GarfieldZHU/Pokeco/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/GarfieldZHU/Pokeco/actions/workflows/ci.yml)
[![Rust 1.100+](https://img.shields.io/badge/Rust-1.100%2B-orange?logo=rust)](https://www.rust-lang.org/tools/install)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![pnpm 12.31.0](https://img.shields.io/badge/pnpm-12.31.0-F69220?logo=pnpm&logoColor=white)](https://pnpm.io/installation)

Pokéco 是一个可在浏览器访问、也可嵌入博客的宝可梦世界图集与图鉴。它提供九个核心地区的世界总览、城都与关都交界的格网详图，以及基于 PokéAPI 快照的物种、变种和形态检索。

**[打开世界地图](https://garfieldzhu.github.io/Pokeco/#map)** · **[浏览全国图鉴](https://garfieldzhu.github.io/Pokeco/#pokedex)**

| 连续景观视图 · 城都—关都边界 | 近景格网视图 · 若叶镇海岸 |
| :---: | :---: |
| ![城都—关都边界高清地形、白银山与跨区路网](../docs/assets/readme-landscape-zh.jpg) | ![若叶镇近景格网、城镇建筑与 27 号道路海岸冲浪航线](../docs/assets/readme-closeup-grid-zh.jpg) |
| *白银山雪顶、常磐森林、都城瀑布及已核实的跨区路网与浅海纹理* | *无缝放大至地区格网、空木研究所等城镇建筑与海岸冲浪水路* |

### 核心特性

| 能力模块 | 亮点说明 |
| --- | --- |
| **连续缩放世界图集** | 覆盖全部 **9 个核心地区**，支持从世界总览无缝放大至高清地形纹理、已核实地区路网，并可进入水下、地下与异空间等独立图层。 |
| **全国图鉴与生态联动** | 基于 SHA-256 校验的 PokéAPI 快照，收录 **1,025 个物种**、变种、形态、招式表与本地语音朗读，并支持跨版本遭遇分布与地图定位联动。 |
| **Rust / Wasm + 原生 ESM** | Rust 负责编译期地理拓扑与路网校验，并通过 WebAssembly 加速标签避让与线路命中；前端纯原生 ES Module + Canvas 2D，内置中/英/日三语切换与无障碍操作。 |
| **纯静态与轻量嵌入** | `dist/` 可直接部署于任意子路径，支持 `?embed=map` / `?embed=pokedex`（含亮/暗主题）极简 iframe 嵌入，并提供版本化浏览器 SDK 支持自定义图层与空间查询。 |

默认分支 CI 通过后会自动发布 Demo，也可手动运行默认分支的 `CI`。线上 `release.json` 记录发布提交和页面使用的资源目录。

## 本地运行

构建需要 Rust 1.100+、Node.js 24+ 和 pnpm 12.31.0。恢复或更新快照需要 `bsdtar`（libarchive）。macOS 自带该工具，Ubuntu 使用 `libarchive-tools` 软件包，Windows 使用系统自带的 `tar.exe`。

请使用已修复安全问题的 Node.js 版本（24.x 系列至少使用 24.24.0）。CI 使用 Node.js 24 和 Rust 1.101.0 构建。本地运行 `pnpm audit` 和 `cargo audit`。[依赖审计](../.github/workflows/dependency-audit.yml)会在依赖变更 PR 和每周一额外核对 pnpm 自身的 GitHub 安全公告。

```bash
rustup target add wasm32-unknown-unknown
node scripts/sync-pokeapi.ts --restore
node scripts/sync-pokeapi.ts --check
node scripts/sync-terrain.ts --restore
node scripts/sync-terrain.ts --check
pnpm install --frozen-lockfile
pnpm run dev
```

访问 <http://127.0.0.1:4173/>。单击地区或地点聚焦，继续放大可浏览九个核心地区的地形纹理、路网和格网。拖动平移，滚轮或双指捏合缩放。双击已绘入口可打开对应的局部详图。从[附加图层目录](docs/layered-atlas.md)可进入水下、地下与异世界。从附加图层按 Escape 返回上一视图。地区索引列出地点及来源，[扩建计划](docs/atlas-expansion-plan.md)记录已绘地表版本、局部详图和覆盖范围。

鼠标悬停可高亮地区轮廓。九区的城镇圆点共用同一段显示比例，进入近景时圆点淡出，地名仍可查看。缩放按钮下方可同时显示或隐藏指北针和比例尺。世界图使用图集单位，详图使用格数。

地图页可保留当前视图并切换简体中文、英语和日语，也可在地址后传入 `?lang=ja`。嵌入应用可设置默认语言和覆盖规则。[地图语言 API](docs/api.md#地图语言)

城都—关都边界详图采用原创 16 × 16 像素地形格，按照已核对的地理关系连接若叶镇、都城瀑布以及 27、26 号道路。

Node.js 24 直接运行 TypeScript 脚本和测试。构建去掉浏览器源码的类型，生成可由浏览器加载的 `.js` 模块。TypeScript 编译器用于开发和 CI 的类型检查。

`pnpm run build` 在 `dist/` 生成静态站点。可部署在子路径，也可嵌入现有页面。

仅嵌入地图画布可用 `?embed=map#map`，图鉴检索和详情可用 `?embed=pokedex#pokedex`。在井号前追加 `lang=en|zh|ja` 设置地图语言、`theme=light|dark` 设置嵌入界面主题。关闭按钮由宿主页面提供。

```html
<iframe src="https://example.com/pokeco/" title="Pokéco 宝可梦世界图集" loading="lazy" style="width:100%;height:720px;border:0"></iframe>
```

查看 [Web 与 Wasm 接入指南](docs/integration.md)、[地图自定义指南](docs/customization.md)或 [API 参考](docs/api.md)。构建后可打开 `atlas-example.html` 体验接入示例。

```bash
cargo test --locked --workspace
pnpm run typecheck
pnpm run test:map
pnpm run build
node scripts/check-render-geometry.ts
pnpm exec playwright install chromium
node scripts/check-atlas-browser.ts
```

Chromium 在三种视口宽度下检验构建后的 Demo。给脚本传入另一个构建的 `dist/` 路径，即可对比绘制与命中查询耗时。[渲染基准](docs/map-design.md#渲染基准)

## 项目结构

| 路径 | 内容 |
| --- | --- |
| `rust/world-core/` | 图集几何、数据校验、浏览器 WebAssembly 和原生 `build-atlas` 构建工具 |
| `typescript/` | 浏览器应用与地图渲染 |
| `web/` | 静态站点的 HTML 与 CSS |
| `scripts/` | PokéAPI 快照同步、图鉴索引生成、站点构建与本地预览 |

## 文档

- [GitHub Wiki](https://github.com/GarfieldZHU/Pokeco/wiki)
- [接入 Pokéco](docs/integration.md) · [自定义地图](docs/customization.md) · [API 参考](docs/api.md)
- [图集设计与交付计划](docs/design.md) · [地图数据与离线分析手册](docs/map-data.md)
- [地区与作品覆盖矩阵](docs/region-coverage.md)
- [世界地图布局与地理证据](docs/world-geography.md)
- [高细节地图扩建计划](docs/atlas-expansion-plan.md) · [地形资产管理与分发方案](docs/terrain-assets.md) · [矢量地图编辑器手册](docs/vector-editor-guide.md)
- [参与贡献](CONTRIBUTING.md)

## 数据更新

[`data/world/`](../data/world/) 保存世界排布、地区地形、地点和局部格网场景。[`data/pokeapi/`](../data/pokeapi/) 保存上游快照清单和许可。通过 `--restore` 下载本地 CSV 快照，并核对源提交、字节数和 SHA-256 校验和。

使用 `node scripts/sync-pokeapi.ts` 刷新 PokéAPI 快照，也可通过 `--source-commit <sha>` 锁定版本。CI 会校验快照和地图数据并构建站点。月更工作流在每月 1 日 16:23 中国标准时间运行，也支持手动触发。改动从 `automation/pokeapi-data` 分支提交审核。启用月更需要默认分支包含工作流，且 GitHub Actions 获准创建 PR。

## 致谢与许可

感谢 [PokéAPI](https://github.com/PokeAPI/pokeapi) 及其贡献者维护数据。Pokéco 是独立粉丝项目。Pokémon 名称及相关知识产权归各自权利人所有。

Pokéco 的原创代码、文档和图像使用 [MIT 许可](../LICENSE)。PokéAPI 快照沿用 [BSD 3-Clause 许可](../data/pokeapi/LICENSE.md)。独立注明来源的 [PKHeX 遭遇资料](../data/encounter-sources/pkhex-sv/manifest.json)及其衍生数据沿用其 [GNU GPL v3 许可](../data/encounter-sources/pkhex-sv/LICENSE)。图集使用原创绘图和格网布局。[App 图标](../docs/assets/pokeco-logo.png)和横幅以 [Pokéco 地形示意数据](../data/world/terrain.json)为参考，通过 OpenAI 图像生成绘制城都—关都与丰缘的简化剪影。
