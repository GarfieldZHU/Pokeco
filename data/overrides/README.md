# Runtime Map Overrides (`data/overrides/`)

Place incremental `<sheetId>.override.json` files exported by the Pokéco Vector Map Editor (`pnpm run editor`) in this directory.

- **Non-destructive**: Source files under `data/world/` are never modified by the editor.
- **Quick CLI shortcuts**:
  ```bash
  pnpm run editor                                 # Launch visual editor (auto-builds dist/ if needed)
  pnpm run editor:check                           # Validate all *.override.json via Rust pokeco_editor.wasm
  pnpm run editor:preview                         # Build with --overrides & launch preview at http://127.0.0.1:4173/
  pnpm run editor:export -- hgss ./hgss.json      # Validate & export a standalone override JSON
  pnpm run editor:merge -- hgss                   # Dry-run maintainer merge preview (Rust apply-override CLI)
  pnpm run editor:merge -- hgss --write           # Merge verified place & building edits into data/world/
  ```
- **CI safety**: Plain `pnpm run build` ignores local overrides so local builds match CI. In CI (`CI=true`), any stray `*.override.json` file under `data/overrides/` causes the build to fail fast.
- **Route limitation**: Route geometry overrides are reported as manual review notes by `editor:merge` and are not auto-merged into `data/world/editions/` or `data/world/regional-layouts/`.

See [Vector Map Editor User Guide](../docs/vector-editor-guide.md) ([中文](../zh_CN/docs/vector-editor-guide.md)) and [Vector Map Editor Design](../docs/vector-editor-design.md).
