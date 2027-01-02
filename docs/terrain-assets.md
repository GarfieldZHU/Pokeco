# Terrain Asset Management & Distribution

English | [中文](../zh_CN/docs/terrain-assets.md) · [Terrain texture rollout](terrain-texture-plan.md) · [Hybrid procedural terrain](procedural-terrain-architecture.md) · [Tracking issue #105](https://github.com/GarfieldZHU/Pokeco/issues/105)

[Unova and Kalos staging](kalos-unova-survey.md)

## v20

[v20](https://github.com/GarfieldZHU/Pokeco/releases/tag/terrain-assets-v20) uses the one-time release exception authorized on 2 January 2027. Sinnoh base and close-ups, Unova base and Kalos base contain 709 files. Six unchanged packages retain their existing URLs. The full manifest covers 1,178 files in ten packages. Standard builds now include X/Y.

## v19

[v19](https://github.com/GarfieldZHU/Pokeco/releases/tag/terrain-assets-v19) was published on 30 December 2026 with a one-time exception to the weekly limit. HGSS base, close-up and Unova base contain 431 files. Six reused packages bring the total to nine archives and 1,002 files. All three public downloads passed size and SHA-256 verification. The regular cadence remains unchanged. Restore both source and manifest from `1847e35` for rollback.

## Local terrain staging · #151 and #155

Set `POKECO_TERRAIN_STAGE=1` to read and write regional sheets in `target/terrain-stage/`. Restore and hash checks still use the manifest files in `data/terrain/`. A first build can report missing or stale tiles and use vectors to generate current renderer.json. After baking, rebuild and check that there are no fallback warnings. With matching staged files, only the environment settings, build and preview are needed. Here `--publish` writes local close-up files only.

```sh
export POKECO_TERRAIN_STAGE=1
pnpm run build
for sheet in hgss emerald platinum black-white x-y
do
  node scripts/bake-hgss.ts --sheet "$sheet" || exit 1
done
node scripts/bake-hgss-closeup.ts --publish
node scripts/bake-hgss-closeup.ts --publish --platinum
pnpm run build
node scripts/check-atlas-api.ts
node scripts/check-hgss.ts
node scripts/check-terrain-seams.ts
node scripts/check-hgss-closeup.ts target/review151
node scripts/check-terrain-effects.ts
node scripts/check-atlas-browser.ts
node scripts/check-atlas-view-coverage.ts
node scripts/check-platinum-review.ts
pnpm run preview
```

Open `/?closeup=1#map` for close-ups and omit the flag for L8. Back up staging before cargo clean removes target. Unset the variable and rebuild to leave staging. Old published tiles fall back to vectors when paint hashes differ. Before release, follow the packing, verification and manifest procedure below. Pushing the changed geometry alone would fail the CI check against old assets.

## Local archive rehearsal · #154

[v18](https://github.com/GarfieldZHU/Pokeco/releases/tag/terrain-assets-v18) replaces the five v17 regional packages for the [inland water review](terrain-texture-plan.md). The maintainer authorized one extra publication on 28 December 2026. The cadence checker still counts both v17 and v18 toward the weekly total. To roll back to v17, restore the source and manifest from `6ae294a` and its matching tiles.

Five v17 archives and three retained v15 scenes cover 826 files. Sinnoh contributes 176 base files and 181 close-up files. Both workflows cache, restore and verify terrain by manifest. Builds no longer bake Sinnoh. Close-ups remain opt-in in the browser. The v17 manifest references these five archives and the retained pilot scenes.

In a disposable repository copy, copy staged hgss, emerald and platinum directories into an empty data/terrain/ with both tracked JSON files. Packing rewrites the copy’s manifest. Transfer that manifest to a second copy without tiles, unset staging, restore the five local packages individually and fetch the retained scenes from their original URLs.

```sh
for id in sinnoh-base sinnoh-closeup hgss-base hgss-closeup hoenn-base
do
  node scripts/sync-terrain.ts --pack "$ARCHIVES" --tag "$TAG" --package "$id" || exit 1
done
# In the clean copy with the candidate manifest
unset POKECO_TERRAIN_STAGE
for id in sinnoh-closeup sinnoh-base hgss-base hgss-closeup hoenn-base
do
  node scripts/sync-terrain.ts --restore --archive-dir "$ARCHIVES" --package "$id" || exit 1
done
node scripts/sync-terrain.ts --restore
node scripts/sync-terrain.ts --check
CI=1 pnpm run build
```

Use an absolute ARCHIVES directory and a provisional TAG. Recheck cadence and remote digests before publication. To roll back, restore source, workflows and manifest together from `ea97c88`, restore and check the 469 v16 files and use that revision’s Sinnoh build procedure.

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
| `sinnoh-base` | `data/terrain/platinum/` | Platinum preview and L1–L8, excluding closeup |
| `sinnoh-closeup` | `data/terrain/platinum/closeup/` | Independently restored Platinum L16/L32 patches |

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
