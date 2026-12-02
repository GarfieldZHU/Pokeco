# 参与 Pokéco 贡献

[English](../CONTRIBUTING.md) | 中文 · [项目首页](README.md)

修改地图时请注明游戏版本，并提供地理关系的资料链接。世界摆位、地点 ID 和连接关系写入 `data/world/atlas.json`，原创地形、场景格坐标和路线类型写入 `data/world/scenes.json`。保持地点 ID 稳定，以便总览和详图共用标签。

改动项目文档时请同步更新英文与简体中文版本。GitHub 默认采用英文模板，可参考[问题报告中文版](github/bug_report.md)和[拉取请求中文版](github/PULL_REQUEST_TEMPLATE.md)。

发起拉取请求前，运行覆盖本次改动的检查。

```bash
python3 scripts/sync-pokeapi.py --restore
python3 scripts/sync-pokeapi.py --check
cargo fmt --manifest-path crates/world-core/Cargo.toml -- --check
cargo test --locked --manifest-path crates/world-core/Cargo.toml
npm ci
npm run build
```

如果修改了地图显示，请说明如何进入受影响的场景，并附上截图或已经验证的浏览器尺寸。
