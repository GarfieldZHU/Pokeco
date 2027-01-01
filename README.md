# ![Pokéco](docs/assets/pokeco-banner.jpg)

English | [中文](zh_CN/README.md)

[![CI](https://github.com/GarfieldZHU/Pokeco/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/GarfieldZHU/Pokeco/actions/workflows/ci.yml)
[![Rust 1.100+](https://img.shields.io/badge/Rust-1.100%2B-orange?logo=rust)](https://www.rust-lang.org/tools/install)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![pnpm 12.31.0](https://img.shields.io/badge/pnpm-12.31.0-F69220?logo=pnpm&logoColor=white)](https://pnpm.io/installation)

Pokéco is a fan-made Pokémon atlas and Pokédex for browsers and blog embeds. It includes a world overview of the nine core regions, a tile-by-tile detail map of the Johto–Kanto border, and a searchable PokéAPI snapshot of species, varieties, and forms.

**[Open the atlas](https://garfieldzhu.github.io/Pokeco/#map)** · **[Browse the Pokédex](https://garfieldzhu.github.io/Pokeco/#pokedex)**

| Continuous landscape · Johto–Kanto border | Close-up cell grid · New Bark Town |
| :---: | :---: |
| ![Johto–Kanto border shaded terrain, Mt. Silver, and cross-region routes](docs/assets/readme-landscape.jpg) | ![New Bark Town close-up cell grid, town buildings, and Route 27 surf shoreline](docs/assets/readme-closeup-grid.jpg) |
| *Mt. Silver snowline, Viridian Forest, Tohjo Falls, and verified cross-region routes* | *Continuous zoom into the regional cell grid, town exteriors, and coastal surf routes* |

### Highlights

| Capability | What Pokéco delivers |
| --- | --- |
| **Continuous World Atlas** | Seamless zoom across all **9 core regions**—from world silhouettes down to high-resolution shaded terrain, verified regional routes, and linked underwater, underground, and otherworld layers. |
| **Field Pokédex & Ecology** | Offline-verified PokéAPI snapshot covering **1,025 species**, varieties, forms, learnsets, local speech narration, and edition-aware encounter overlays linked directly to map locations. |
| **Rust / Wasm + Native ESM** | Rust validates geography, routes, and edition topology at build time and accelerates label layout & route hit testing in WebAssembly. Zero-bundler native ES modules + Canvas 2D in `zh`, `en`, and `ja`. |
| **Static & Embeddable** | Self-contained `dist/` works at any subpath, supports `?embed=map` / `?embed=pokedex` with light & dark themes, and ships a versioned browser SDK for custom overlays and queries. |

The `CI` workflow publishes successful default-branch builds to the Demo. It can also be run manually for the default branch. The deployed `release.json` records the commit and the asset directory used by the page.

## Run locally

The build uses Rust 1.100+, Node.js 24+, and pnpm 12.31.0. Snapshot restore and refresh use `bsdtar` (libarchive). It ships with macOS and is available as `libarchive-tools` on Ubuntu. On Windows the script uses the built-in `tar.exe`.

Use a patched Node.js release (24.24.0 or later on the 24.x line). CI builds with Node.js 24 and Rust 1.101.0. Run `pnpm audit` and `cargo audit` locally. The [dependency audit](.github/workflows/dependency-audit.yml) also checks the pnpm executable against GitHub advisories on dependency PRs and every Monday.

```bash
rustup target add wasm32-unknown-unknown
node scripts/sync-pokeapi.ts --restore
node scripts/sync-pokeapi.ts --check
node scripts/sync-terrain.ts --restore
node scripts/sync-terrain.ts --check
pnpm install --frozen-lockfile
pnpm run dev
```

Open <http://127.0.0.1:4173/>. Click a region or place to focus it. Keep zooming to reveal terrain textures, roads, and the cell grid across all nine core regions. Drag to pan, and use the wheel or a two-finger pinch to zoom. Double-click or double-tap a mapped entrance to open its available local scene. Use the [layer directory](docs/layered-atlas.md) to enter linked depths and otherworlds. Escape from a layer restores the previous view. The region index lists places and sources. The [expansion plan](docs/atlas-expansion-plan.md) lists the surface editions, local scenes, and coverage gaps.

Hover over a region to highlight its outline. Town dots share one regional zoom range across all nine regions. Town labels remain available as the dots fade at close range. The button below the zoom controls toggles the north arrow and reference scale. The scale uses atlas units in the world view and cells in detail views.

Use the language menu to switch among Simplified Chinese, English, and Japanese while keeping the current map view, or open the page with `?lang=ja`. Embeds can set their own defaults and overrides. [Map language API](docs/api.md#map-language)

The Johto–Kanto border scene uses original 16 × 16 pixel tiles and follows the documented connection between New Bark Town, Tohjo Falls, and Routes 27 and 26.

Node.js 24 runs the TypeScript scripts and tests directly. The web build removes types from browser source and emits native `.js` modules. The TypeScript compiler checks types in development and CI.

Run `pnpm run build` to generate the static site in `dist/`. You can deploy it under a subpath or embed it in an existing page.

For a canvas-only map use `?embed=map#map`. For search and species details use `?embed=pokedex#pokedex`. Set `lang=en|zh|ja` for map labels and `theme=light|dark` for the embedded interface before the hash. The host provides the close control.

```html
<iframe src="https://example.com/pokeco/" title="Pokéco world atlas" loading="lazy" style="width:100%;height:720px;border:0"></iframe>
```

Read the [Web and Wasm integration guide](docs/integration.md), [customization guide](docs/customization.md), or [API reference](docs/api.md). Open `atlas-example.html` after building to try an integration.

```bash
cargo test --locked --workspace
pnpm run typecheck
pnpm run test:map
pnpm run build
node scripts/check-render-geometry.ts
pnpm exec playwright install chromium
node scripts/check-atlas-browser.ts
```

The Chromium run checks the built Demo at three viewport widths. Pass a second build's `dist/` path to compare map drawing and hit-query timings. [Renderer benchmarks](docs/map-design.md#renderer-benchmarks)

## Project layout

| Path | Contents |
| --- | --- |
| `rust/world-core/` | Atlas geometry, validation, browser WebAssembly, and the native `build-atlas` tool. |
| `typescript/` | Browser application and map renderer |
| `web/` | HTML and CSS for the static site |
| `scripts/` | PokéAPI snapshot sync, Pokédex index generation, site build, and local preview |

## Documentation

- [GitHub Wiki](https://github.com/GarfieldZHU/Pokeco/wiki)
- [Integrate Pokéco](docs/integration.md) · [Customize the map](docs/customization.md) · [API reference](docs/api.md)
- [Atlas design and delivery plan](docs/design.md) · [Data handbook and offline SQL](docs/map-data.md)
- [Region and game coverage](docs/region-coverage.md)
- [World overview geography and sources](docs/world-geography.md)
- [Detailed atlas expansion plan](docs/atlas-expansion-plan.md) · [Terrain asset management](docs/terrain-assets.md) · [Vector map editor](docs/vector-editor-guide.md)
- [Contributing](CONTRIBUTING.md)

## Data updates

[`data/world/`](data/world/) contains the world layout, region terrain, place records, and local tile scenes. [`data/pokeapi/`](data/pokeapi/) contains the pinned manifest and license. Restore the CSV snapshot locally with `--restore`, which verifies the source commit, byte counts, and SHA-256 checksums.

Run `node scripts/sync-pokeapi.ts` to refresh the PokéAPI snapshot. Use `--source-commit <sha>` to pin a specific version. CI checks the snapshot, validates the map data, and builds the site. The update workflow runs on the first of each month at 16:23 China Standard Time and can also be started manually. It submits changes for review from `automation/pokeapi-data`. To enable it, the repository's default branch must contain the workflow and GitHub Actions must have permission to create pull requests.

## Credits and licensing

Thanks to [PokéAPI](https://github.com/PokeAPI/pokeapi) and its contributors for maintaining the dataset. Pokéco is an independent fan project. Pokémon names and related intellectual property belong to their respective owners.

Pokéco’s original code, documentation, and artwork use the [MIT License](LICENSE). The PokéAPI snapshot retains its [BSD 3-Clause license](data/pokeapi/LICENSE.md). The separately attributed [PKHeX encounter source](data/encounter-sources/pkhex-sv/manifest.json) and its derived data use PKHeX’s [GNU GPL v3 license](data/encounter-sources/pkhex-sv/LICENSE). The atlas uses original drawings and tile layouts. The [app icon](docs/assets/pokeco-logo.png) and banner use OpenAI Image Generation to render simplified silhouettes of Johto–Kanto and Hoenn based on [Pokéco’s schematic terrain](data/world/terrain.json).
