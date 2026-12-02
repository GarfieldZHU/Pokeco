# Pokéco

[English](../README.md) | 中文

[![CI](https://github.com/GarfieldZHU/Pokeco/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/GarfieldZHU/Pokeco/actions/workflows/ci.yml)
[![Rust 1.100+](https://img.shields.io/badge/Rust-1.100%2B-orange?logo=rust)](https://www.rust-lang.org/tools/install)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Python 3.9+](https://img.shields.io/badge/Python-3.9%2B-3776AB?logo=python&logoColor=white)](https://www.python.org/downloads/)
[![pnpm 12.3.4](https://img.shields.io/badge/pnpm-12.3.4-F69220?logo=pnpm&logoColor=white)](https://pnpm.io/installation)

Pokéco 是一个可在浏览器访问、也可嵌入博客的宝可梦世界图集与图鉴。它提供九个核心地区的世界总览、城都与关都交界的格网详图，以及基于 PokéAPI 快照的物种、变种和形态检索。

## 本地运行

构建需要 Rust 1.100+、Node.js 24+ 和 pnpm 12.3.4。PokéAPI 快照的恢复、验证和更新需要 Python 3.9+，CI 使用 Python 3.12。

```bash
rustup target add wasm32-unknown-unknown
python3 scripts/python/sync-pokeapi.py --restore
python3 scripts/python/sync-pokeapi.py --check
pnpm install --frozen-lockfile
pnpm run dev
```

访问 <http://127.0.0.1:4173/>。在地区索引、城都或关都的条目中打开「城都—关都边界详图」。放大后可查看单个 16 × 16 像素地形格。详图为 160 × 96 格，采用原创地形，按照已核对的地理关系连接若叶镇、都城瀑布以及 27、26 号道路。

`pnpm run build` 在 `dist/` 生成静态站点。可部署在子路径，也可嵌入现有页面。

```html
<iframe src="https://example.com/pokeco/" title="Pokéco 宝可梦世界图集" loading="lazy" style="width:100%;height:720px;border:0"></iframe>
```

```bash
cargo test --locked --workspace
```

## 项目结构

| 路径 | 内容 |
| --- | --- |
| `rust/cli/` 和 `rust/world-core/` | CLI 入口、图集几何、数据校验和 WebAssembly，共用根目录的 `Cargo.toml` 和 `Cargo.lock` |
| `typescript/` | 浏览器应用与地图渲染 |
| `web/` | 静态站点的 HTML 与 CSS |
| `scripts/node/` | 图鉴索引生成、站点构建与本地预览 |
| `scripts/python/` | PokéAPI 快照下载、归档解包与校验 |

## 文档

- [图集设计与交付计划](docs/design.md)
- [地区与作品覆盖矩阵](docs/region-coverage.md)
- [参与贡献](CONTRIBUTING.md)

## 数据更新

[`data/world/`](../data/world/) 保存世界排布、地区地形、地点和局部格网场景。[`data/pokeapi/`](../data/pokeapi/) 保存上游快照清单和许可。通过 `--restore` 下载本地 CSV 快照，并核对源提交、字节数和 SHA-256 校验和。

使用 `python3 scripts/python/sync-pokeapi.py` 刷新 PokéAPI 快照，也可通过 `--source-commit <sha>` 锁定版本。CI 会校验快照和地图数据并构建站点。月更工作流在每月 1 日 16:23 中国标准时间运行，也支持手动触发。改动从 `automation/pokeapi-data` 分支提交审核。启用月更需要默认分支包含工作流，且 GitHub Actions 获准创建 PR。

## 致谢与许可

感谢 [PokéAPI](https://github.com/PokeAPI/pokeapi) 及其贡献者维护数据。Pokéco 是独立粉丝项目。Pokémon 名称及相关知识产权归各自权利人所有。

Pokéco 原创代码与文档使用 [MIT 许可](../LICENSE)。上游数据沿用 [BSD 3-Clause 许可](../data/pokeapi/LICENSE.md)。图集使用原创绘图和格网布局。
