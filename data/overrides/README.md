# Runtime Map Overrides (`data/overrides/`)

Place incremental `<sheetId>.override.json` files exported by the Pokéco Vector Map Editor (`pnpm run editor`) in this directory.

- **Non-destructive**: Source files under `data/world/` are never modified by the editor.
- **Explicit build opt-in**: Plain `pnpm run build` ignores local overrides so local builds match CI. To preview overrides in `dist/`, pass `--overrides` (or `POKECO_OVERRIDES=1`):
  ```bash
  node scripts/build-web.ts --overrides
  pnpm run preview
  ```
  In CI (`CI=true`), any stray `*.override.json` file under `data/overrides/` causes the build to fail fast.
- **Author merge-back (canonical Rust CLI)**: Maintainers can promote verified place and building overrides into `data/world/` with:
  ```bash
  cargo run --locked -p pokeco-editor --bin apply-override -- data/overrides/<sheetId>.override.json        # dry-run preview
  cargo run --locked -p pokeco-editor --bin apply-override -- data/overrides/<sheetId>.override.json --write
  cargo test --locked --workspace
  ```
  Note: Route geometry overrides are reported as manual review notes and are not auto-merged into `data/world/editions/` or `data/world/regional-layouts/`.

See [Vector Map Editor Design](../docs/vector-editor-design.md) and [Editor User Guide](../docs/vector-editor-guide.md).
