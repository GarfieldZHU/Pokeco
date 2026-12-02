# Contributing to Pokéco

English | [中文](zh_CN/CONTRIBUTING.md) · [Project README](README.md)

For atlas changes, identify the game edition and link to the geographic evidence. Put world positions, place IDs, and links in `data/world/atlas.json`. Use `data/world/scenes.json` for original tile geometry, scene-local coordinates, and route modes. Keep place IDs stable so overview and detail maps share their labels.

Update the English and Simplified Chinese versions together when changing project docs. GitHub uses the English [issue template](.github/ISSUE_TEMPLATE/bug_report.md) and [pull request template](.github/PULL_REQUEST_TEMPLATE.md). The Simplified Chinese versions are linked from each template.

Before opening a pull request, run the checks that cover your change.

```bash
python3 scripts/sync-pokeapi.py --restore
python3 scripts/sync-pokeapi.py --check
cargo fmt --manifest-path crates/world-core/Cargo.toml -- --check
cargo test --locked --manifest-path crates/world-core/Cargo.toml
npm ci
npm run build
```

For a visual map change, describe how to open the affected scene and include a screenshot or the browser sizes you verified.
