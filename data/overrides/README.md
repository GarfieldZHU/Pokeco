# Runtime Map Overrides (`data/overrides/`)

Place incremental `<sheetId>.override.json` files exported by the Pokéco Vector Map Editor (`pnpm run editor`) in this directory.

- **Non-destructive**: Source files under `data/world/` are never modified by the editor.
- **Runtime / build application**: When `<sheetId>.override.json` exists here, `pnpm run build` automatically applies its incremental `places`, `routes`, `buildings`, and custom `buildingTypes` on top of the built-in regional sheet.
- **Author merge-back**: Maintainers can merge a verified override back into `data/world/` with:
  ```bash
  node scripts/apply-map-override.ts data/overrides/<sheetId>.override.json        # dry-run preview
  node scripts/apply-map-override.ts data/overrides/<sheetId>.override.json --write
  cargo test --locked -p pokeco-world
  ```

See [Vector Map Editor Design](../docs/vector-editor-design.md) and [Editor User Guide](../docs/vector-editor-guide.md).
