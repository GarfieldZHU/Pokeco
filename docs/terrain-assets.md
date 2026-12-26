# Terrain Asset Management & Distribution

English | [中文](../zh_CN/docs/terrain-assets.md) · [Terrain texture rollout](terrain-texture-plan.md) · [Hybrid procedural terrain](procedural-terrain-architecture.md) · [Tracking issue #105](https://github.com/GarfieldZHU/Pokeco/issues/105)

## 1. Separating build-time assets from runtime delivery

```mermaid
flowchart LR
  A[Git main repo<br/>Source code & manifests] --> B[CI restore & 3-layer verify]
  C[GitHub Releases<br/>Baked terrain archives] --> B
  B --> D[Static site build]
  D --> E[GitHub Pages]
  E --> F[Browser loads tiles on demand]
```

- **Build-time asset storage**: Pre-baked WebP terrain tiles are kept **outside** the main Git repository and published as immutable `.tar.gz` archives on GitHub Releases (versioned `terrain-assets-vN` tags). Git stores only the generation scripts, `data/terrain/assets-manifest.json`, and `data/terrain/manifest.json`.
- **Runtime delivery**: The static build packages restored tiles into `dist/assets/<hash>/terrain/` and publishes them to GitHub Pages, so the browser renderer needs zero changes in this phase.
- **Known Pages boundary**: GitHub Pages enforces a **1 GB published site limit**. Once multi-region baked assets approach that limit, runtime delivery transitions to external PMTiles / object storage (see §4).

## 2. Granular package layout

Baked assets are split by region and purpose so rebaking one area only publishes and downloads the changed archive:

| Package ID | Target path | Contents |
| --- | --- | --- |
| `hgss-base` | `data/terrain/hgss/` (excluding `closeup/`) | Johto–Kanto L1–L8 continuous pyramid & preview |
| `hgss-closeup` | `data/terrain/hgss/closeup/` | Optional sparse L16/L32 close-up patches |
| `scene-johto-kanto-border` | `data/terrain/johto-kanto-border/` | Independent border scene pilot |
| `scene-hgss-safari-coast` | `data/terrain/hgss-safari-coast/` | Independent cliff coast scene pilot |
| `scene-hgss-route-29-towns` | `data/terrain/hgss-route-29-towns/` | Independent Route 29 scene pilot |
| `hoenn-base` | `data/terrain/emerald/` | Hoenn (Emerald) continuous L1–L8 pyramid and preview |
| `sinnoh-base` | `data/terrain/platinum/` | [Platinum L1–L8](terrain-texture-plan.md#sinnoh-surface--platinum), generated during CI until [#154](https://github.com/GarfieldZHU/Pokeco/issues/154) |

Each archive filename embeds an 8-character SHA-256 prefix (e.g., `hgss-base-7b931f88.tar.gz`) to guarantee immutable content addressing.

### Immutable release workflow

Publish one immutable asset version at a time and keep the current manifest aligned with it:
1. Bake updated tiles locally (`node scripts/bake-hgss.ts`, etc.).
2. Pack archives and update `data/terrain/assets-manifest.json`:
   ```bash
   node scripts/sync-terrain.ts --pack target/terrain-release --tag <release-tag>
   ```
3. Create a **draft** GitHub Release and upload the `.tar.gz` archives.
4. Immediately before publishing, run `node scripts/check-terrain-release-cadence.ts`. It reads the public Release list and rejects a publish that exceeds the cadence below.
5. Verify each archive's SHA-256 and byte count against the manifest, then publish (`--draft=false`).
6. Commit the updated `data/terrain/assets-manifest.json` in a PR and verify CI restores and validates from the published release.

### Release cadence and retention

The cadence starts with the first published terrain release after the retained `terrain-assets-v14` baseline. It uses the Asia/Shanghai calendar:
- Publish at most **two terrain asset Releases per Monday–Sunday week**.
- Monday through Thursday share **one** publication slot in total.
- Friday, Saturday, and Sunday have no additional per-day limit. The two-per-week limit still applies.
- A published `terrain-assets-vN` release carrying one or more assets counts once. Drafts do not count. Publishing a replacement under a new version tag counts again.
- Keep `terrain-assets-v12`, `v13`, and `v14` as the rollback set. Releases before `v12` have been retired. Before retiring any later version, confirm that the current manifest and supported deployments no longer reference it.

The cadence check is read-only. Run it after uploading the draft assets and immediately before making the Release public.

**22 December 2026 release record.** [v16](https://github.com/GarfieldZHU/Pokeco/releases/tag/terrain-assets-v16) was published on Tuesday with the maintainer’s explicit approval to use this week’s weekend slot early, after v15 on Monday. Both weekly slots are consumed; the next batch is eligible from 28 December (Asia/Shanghai). The v16 manifest references its three updated packages and three retained v15 pilot packages. The full manifest verifies 469 files. Pages will use the new files when the matching source and manifest merge and deploy through CI.

## 3. Three-layer verification & stale-asset policy

`scripts/sync-terrain.ts` enforces three independent verification layers:

1. **Input hash (`inputHash`)**: Covers both authored geography/style/clearances (`sourceHash`) and generator/encoding parameters (`bakeConfig`: generator script, format, quality, tile size, gutter, levels) to detect when a package needs rebaking.
2. **Archive checksum (`archive.sha256` & `bytes`)**: Verifies every downloaded `.tar.gz` before extraction.
3. **Extracted file integrity (`files`)**: Verifies every extracted file's exact byte size and SHA-256 digest and rejects missing, corrupted, or unexpected extra files.

- **CI caching rule**: CI may cache `data/terrain/` keyed on `hashFiles('data/terrain/assets-manifest.json')`, and **always** runs `node scripts/sync-terrain.ts --restore` followed by `node scripts/sync-terrain.ts --check` even on a cache hit.
- **Unified stale-texture policy**: During `pnpm run build`, stale or missing terrain packages **fail strictly in CI** (`process.env.CI`) to prevent silently shipping outdated artwork, while **warning and falling back to vectors locally** so offline/geometry edits stay productive.

## 4. Phased transition to PMTiles & external storage

| Phase | Asset & distribution strategy | Trigger to advance |
| --- | --- | --- |
| **Current (HGSS, Emerald)** | GitHub Releases (`.tar.gz`) for build restore + GitHub Pages runtime serving | Baseline established in #105 |
| **Hoenn & Sinnoh expansion** | Independent per-region packages (`hoenn-base`, `sinnoh-base`), incremental `--restore --package <id>` | Stage 3 rollout |
| **Multi-generation scale** | Per-region **PMTiles** + dedicated object storage (e.g., Cloudflare R2 / static CDN) | Approaching GitHub Pages 1 GB site limit or excessive small-file publish times |

Before switching runtime delivery to PMTiles, validate HTTP `Range` support, CORS headers, Pokéco's custom cell-to-tile coordinate mapping, and storage/request quotas on the target host (e.g., Cloudflare R2 free-tier storage and Class B operation limits).

### Emerald overlay changes

Emerald hashes the layers, contour settings and clearances used by the painter. Route labels can change without publishing new tiles. The original v15 bake also excluded Surf lines. With route-guiding reefs, the subsequent Emerald bake hashes Surf and ferry geometry, reef guides, the terrain recipe revision, and the route rounding profile to protect navigable corridors. For the v15 migration only, the package records a `paintHash` derived from the original scene, tied to the exact archived manifest SHA-256. A local rebake after rerouting Route 126 reproduced all 175 WebP files byte for byte. The next normal bake and pack writes the new key directly and drops the migration field. Never edit the field to bypass a stale bake.
