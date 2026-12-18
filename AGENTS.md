# Pokéco repository guide

Pokéco is a static Pokémon world atlas and Pokédex that also runs under a subpath or in a blog iframe. Use [README.md](README.md) for setup and [docs/design.md](docs/design.md) for the data contracts. For a map or Pokédex issue, look up the acceptance criteria in the linked issue from [docs/issue-roadmap.md](docs/issue-roadmap.md). Use [docs/region-coverage.md](docs/region-coverage.md) to check existing coverage before adding places or editions.

## Where to work

| Task | Entry point |
| --- | --- |
| Atlas schema, validation, geometry, and Wasm exports | `rust/core/src/lib.rs`, `rust/world-core/src/lib.rs`, and `rust/world-core/src/scene.rs` |
| Vector map editor Wasm engine, override schema, and merge CLI | `rust/core/src/override_model.rs`, `rust/editor/src/lib.rs`, `rust/editor/src/bin/apply-override.rs`, and `scripts/vector-editor.ts` |
| Region IDs, routes, and terrain | `data/world/atlas.json` and `data/world/terrain.json` |
| Overview placement and source-backed relationships | `data/world/layout.json`, `data/world/geography.json`, and [world geography review](docs/world-geography.md) |
| Detailed tile maps | `data/world/scenes.json` and `typescript/scene.ts` |
| Browser map, Pokédex search, and navigation | `typescript/map.ts`, `typescript/main.ts`, and the HTML and CSS under `web/` |
| Pokédex JSON generation and static build | `scripts/build-pokedex.ts` and `scripts/build-web.ts` |
| PokéAPI snapshot restore, refresh, and verification | `scripts/sync-pokeapi.ts` and `data/pokeapi/manifest.json` |
| Baked terrain asset pack, restore, and verification | `scripts/sync-terrain.ts`, `data/terrain/assets-manifest.json`, and [terrain asset management](docs/terrain-assets.md) |
| CI, Pages, and scheduled data refresh | `.github/workflows/` and `.github/actions/setup-build/action.yml` |

Use the root Cargo workspace and `Cargo.lock`. The `pokeco-world` crate builds the native `build-atlas` tool and the browser's WebAssembly library. Use pnpm and `pnpm-lock.yaml` for the web build. Put new build and preview scripts under `scripts/`. The Node.js synchronizer uses libarchive via `bsdtar` (`tar.exe` on Windows) for archive extraction and Node.js for verification. Check the README and manifests for toolchain versions and update the badges in both READMEs if those requirements change.

Use TypeScript for authored browser code, Node.js scripts, and tests. Node.js 24 runs script and test files directly, so their imports use `.ts` and their types must be erasable. Run `pnpm run typecheck` for static validation. The web build strips TypeScript types and ships native ES modules. Keep browser imports on the emitted `.js` paths and asset URLs relative so the same `dist/` works at a domain root and on GitHub Pages. If a map schema or Wasm export changes, update the Rust validator, the TypeScript consumer, and the affected data together.

## Map and Pokédex changes

- Keep geographic facts and their sources separate from the atlas layout. Cite the game and edition for new places and connections. Mark uncertain, announced, or schematic coverage in the data and coverage matrix. Use original or licensed artwork and document the source and license.
- Reuse stable region and place IDs. Scene places refer to `region-id/place-id`. Keep normalized overview coordinates separate from integer scene cells. Terrain vertices sit on cell boundaries. Route waypoints sit on cell centers and adjacent waypoints form horizontal or vertical segments.
- Use the Johto–Kanto detail map as the reference for cross-region changes. Check that Johto remains west of Kanto, the Mt. Silver range separates them, and Route 27 through Tohjo Falls connects toward Route 26.
- Keep PokéAPI species numbers, Pokémon variety IDs, and form IDs distinct. Browser search uses the generated index from the pinned snapshot. For changes to index generation, compare the output against the same source commit and explain any intentional changes in records or ordering.
- Use `--restore` for a clean checkout and `--check` for offline verification (`scripts/sync-pokeapi.ts` and `scripts/sync-terrain.ts`). For an intentional upstream PokéAPI update, run `sync-pokeapi.ts` without flags or pin a commit with `--source-commit <sha>`. For rebaked terrain tiles, pack via `scripts/sync-terrain.ts --pack`, publish an immutable GitHub Release (draft → upload → verify → publish), and commit only `data/terrain/assets-manifest.json`. Keep `data/pokeapi/csv/`, baked WebP tiles under `data/terrain/`, `dist/`, and build outputs out of Git.
- Update English project docs and their `zh_CN/` counterparts together. Preserve the reciprocal **English | 中文** links. GitHub uses the English README and issue and PR templates by default.

## Verify and publish

Run from the repository root. For a fresh checkout or build-tool change, reproduce the commands CI uses.

```bash
rustup target add wasm32-unknown-unknown
node scripts/sync-pokeapi.ts --restore
node scripts/sync-pokeapi.ts --check
node scripts/sync-terrain.ts --restore
node scripts/sync-terrain.ts --check
pnpm install --frozen-lockfile
cargo fmt --all -- --check
cargo build --locked --workspace
cargo test --locked --workspace
cargo clippy --locked --workspace --all-targets -- -D warnings
pnpm run typecheck
pnpm run test:map
pnpm run build
node scripts/check-render-geometry.ts
pnpm exec playwright install chromium
node scripts/check-atlas-browser.ts
```

- For atlas data changes, `cargo test --locked -p pokeco-world` runs the bundled schema and route checks. For frontend changes, run `pnpm run preview` after building. Check the changed map or Pokédex interaction, keyboard navigation, and a narrow viewport at `http://127.0.0.1:4173/`. Report what you could verify when a browser or local port is unavailable.
- Keep GitHub work in `GarfieldZHU/Pokeco` using the `GarfieldZHU` account. Branch from the active PR or `master` as appropriate and leave merging to the maintainer unless asked. Confirm the CI result for the latest PR commit before reporting it as passing.
- The `CI` workflow publishes the checked build on successful default-branch pushes and supports manual runs on the default branch. Check the live `release.json` against the workflow commit and verify the map and Pokédex before sharing a release. The asset version directory keeps browser modules and map data together. The scheduled `Update PokéAPI dataset` workflow proposes snapshot changes via `automation/pokeapi-data`.
