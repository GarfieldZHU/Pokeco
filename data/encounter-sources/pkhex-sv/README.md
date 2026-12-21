# Scarlet/Violet encounter evidence · PKHeX 26.12.02

English | 中文见下文

This independently licensed data package contains the pinned PKHeX wild-slot binary, its source location names, and static encounter definitions. The files are distributed under the upstream [GNU GPL v3](LICENSE). The [manifest](manifest.json) links each original file and records its SHA-256 and bytes. The atlas's original import code, cartography and documentation retain their existing MIT license. PokéAPI records retain BSD 3-Clause.

The importer `scripts/build-pkhex-encounters.ts` verifies each input against the manifest on every build, decodes the `sv` bin linker, deduplicates identical location/variety/condition records, and assigns source-specific row and area IDs. The wild table's game-family scope cannot determine individual version exclusivity or precise spawn coordinates. The source `CrossFrom` location takes precedence over the stored met location for the atlas location crosswalk. Both values remain in the pinned binary. Source form indices and time, weather and gender restrictions are carried into the indexed records. Dynamic Minior core colours are resolved using the source's documented random-form rule. The reviewed crosswalk only resolves varieties that have corresponding PokéAPI identifiers.

Static templates are classified into fixed encounters, gifts and story-dependent events. Explicit Scarlet/Violet static templates retain their edition. Reviewed common story and DLC events retain exact versions where supported by the additional primary or secondary factual references in [crosswalk.json](crosswalk.json). Jacq's gift Eggs are available at the documented gift location, so the indexed level represents the hatched Pokémon. Snacksworth entries preserve the per-version solo/group quest route. The source template remains available for additional details such as fixed nature, size and Tera type. Location records are schematic or coarse, and unavailable coordinates stay unplaced.

After `pnpm run build`, inspect `encounters/index.json`, `encounters/coverage.json` and `encounters/sources/pkhex-sv/audit.json` in the versioned release directory. `node scripts/check-encounters.ts` compares both index directions with the pinned source and verifies the original PokéAPI records. `node scripts/check-encounter-evidence.ts` verifies the browser-facing provenance and location transitions.

## 中文

本资料包独立保存 PKHeX 固定提交的朱紫野外合法性二进制、地点名称和固定遭遇定义，沿用上游 GNU GPL v3 许可。每个文件的原始路径、字节数和 SHA-256 记录在清单中，构建时逐一校验。本项目原创代码、地图及文档仍采用 MIT，PokéAPI 数据仍采用 BSD 3-Clause。

野外槽位仅提供朱紫共用版本组的合法性证据，保留来源时段、天气、性别及形态代码。跨边界遭遇采用原始资料的实际地点字段，源二进制亦保留捕获地点字段。明确版本、赠蛋、剧情及点心大叔单人／多人任务等资料经额外来源核实。未绘地点不推测坐标，不以槽位条数推算遭遇概率。原始固定遭遇模板可供查看性格、体型、太晶属性等原始属性。构建生成覆盖报告、来源审核和双向索引，CI 逐条核验原资料及浏览器联动。
