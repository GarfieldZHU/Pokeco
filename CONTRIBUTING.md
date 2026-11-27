# 参与 Pokeco

欢迎提交地图补录、图鉴更正、构建修复和文档改进。请遵守[行为准则](CODE_OF_CONDUCT.md)。

- 开始前搜索现有 [Issues](https://github.com/GarfieldZHU/Pokeco/issues)。跨场景改动、数据模型变动和可复现的缺陷用 Issue 追踪，并写明可验证的验收条件。局部文字小修可直接提 PR。
- 地图和图鉴问题请注明作品、版本、地区、地点或物种／形态 ID，附可公开核对的资料。若来源、坐标或版本映射不完整，请说明已验证范围。
- 在功能分支修改。提交信息沿用仓库已有的 `feat:`、`fix:`、`doc:`、`chore:` 前缀。PR 说明改动和验证，相关缺陷用 `Fixes #编号`，进行中的关联用 `Refs #编号`。
- 图鉴源数据由固定提交生成。上游错误优先报告到 [PokéAPI](https://github.com/PokeAPI/pokeapi/issues)，本项目中的映射或显示错误在本仓库修复。
- 合并前检查相关构建与测试。若无法验证部分场景，注明环境和未覆盖范围。合并后关闭已解决的问题，并链接对应 PR。

具体工作见[路线图](docs/issue-roadmap.md)。
