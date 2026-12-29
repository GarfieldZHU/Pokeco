# Hybrid Low-Res Fields & Procedural Terrain Synthesis

English | [中文](../zh_CN/docs/procedural-terrain-architecture.md) · [Terrain texture rollout](terrain-texture-plan.md) · [Atlas design](design.md)

The [GPU terrain compositor](gpu-terrain.md) describes the separate #143 baked-tile compositing pilot. The semantic field experiment below retains its independent gates.
The [API 1.12 pilot measurements](gpu-terrain.md#follow-up-implementation-api-112) compare hybrid and compact reconstruction; the compact visual gate remains open.

## Positioning & baseline policy

**The current baked L1–L8 pyramid plus sparse L16/L32 patches remains the stable production baseline.** Hybrid procedural synthesis is designed as the **next-generation close-up architecture** and is **not a mandatory blocker for Stage 3 (Hoenn)** until proven on a single `64 × 64` cell pilot (New Bark Town) against the baked L32 baseline on image quality, GPU + CPU memory, frame timing, and slow networks.

## Why full-sheet baked L16/L32/L64 rasters do not scale

The HGSS pilot (`768 × 512` cells) shows that baked WebP pyramids work well for **L1–L8** (`5.4 MiB`, 126 tiles), but full-sheet high-density rasters grow quadratically:

| Scope | L1–L8 (1–8 px/cell) | L16 + L32 (16–32 px/cell) | L64 (64 px/cell, full sheet) |
| --- | ---: | ---: | ---: |
| HGSS only (`768 × 512` cells) | ~5.4 MiB (126 tiles) | ~50.4 MiB (~1,920 tiles) | ~140+ MiB (~6,144 tiles) |
| All 8 regional sheets (~10.4× HGSS) | ~55 MiB (~1,300 tiles) | ~525 MiB (~20,000 tiles) | ~1.5+ GiB (~64,000 tiles) |

At the same time, pure traditional vector tiles (MVT + Canvas 2D) cannot preserve Pokéco's shaded terrain look (`scripts/hgss-art.ts`), which relies on seven continuous distance fields, fractal ridge lighting, and seeded canopy/rock scattering.

## Target next-gen architecture: L1–L8 Rasters + Chunked Field Pack + Offscreen Synthesis

```mermaid
flowchart LR
  A[Authored contours + town clearances] --> B[Sheet compiler]
  B --> C[L1–L8 Raster Pyramid / external PMTiles]
  B --> D[Chunked Field Pack v1: 64x64 cell chunks @ 4px/cell + canopy anchors]
  C --> E[Overview & Regional Zoom: 0-compute instant draw]
  D --> F{Close-up Zoom >= 9 px/cell}
  F -->|Primary| G[Offscreen WebGL2 Synthesizer -> 512px ImageBitmap]
  F -->|Fallback| H[Rust/Wasm Web Worker -> 512px ImageBitmap]
  G --> I[Shared 40 MiB Global Tile LRU with Active-Viewport Pinning]
  H --> I
```

### 1. Avoiding full-sheet GPU memory traps via 64 × 64 cell Field Chunks

Uploading two full-sheet RGBA scalar field textures for HGSS (`768 × 512` cells) would consume **48 MiB** at 4 px/cell and **192 MiB** at 8 px/cell in uncompressed GPU memory—unacceptable on mobile devices.

Instead, **Field Pack v1 is strictly chunked along `64 × 64` cell boundaries** (aligned with the existing terrain chunk grid):

| Field chunk size (`64 × 64` cells @ 4 px/cell) | Uncompressed GPU memory | Typical close-up viewport (2–4 chunks) |
| --- | ---: | ---: |
| 1 RGBA8 chunk (`256 × 256` px) | 256 KiB | 0.5–1.0 MiB |
| 2 RGBA8 chunks (`256 × 256` px) | 512 KiB | 1.0–2.0 MiB |
| 2 RG16F/RGBA16F chunks (`256 × 256` px) | 1.0–2.0 MiB | 2.0–4.0 MiB |

- **Independent GPU memory budget**: Cap resident WebGL field textures, scratch framebuffers, and intermediate buffers at **<= 16 MiB** globally, separate from the **40 MiB** decoded `ImageBitmap` LRU. Evict field chunks as soon as they leave the close-up viewport.

### 2. Distance-field precision, canopy consistency & Canvas compositing

- **Distance-field quantization**: Avoid linear 8-bit quantization over `0–256` px (which produces 1 px stair-stepping near shorelines). Use either nonlinear square-root encoding (`enc = sqrt(clamp(d / maxD, 0, 1))`, concentrating ~60% of 8-bit precision within `0–32` px of shores and forest edges) or chunked half-float (`RG16F` / `RGBA16F`) textures on WebGL2.
- **Cross-zoom canopy & rock consistency**: Export deterministic tree/rock anchor lists per `64 × 64` chunk (`[x, y, radius, variant]`, a few KiB per chunk) at build time so L8 baked tiles and synthesized L16/L32/L64 tiles share identical placements with zero zoom popping.
- **Zero per-frame WebGL ↔ Canvas 2D readback stalls**: Synthesize `512 × 512` `ImageBitmap` tiles on demand in an **offscreen WebGL2 context** (or Rust/Wasm Web Worker fallback) and insert them into the existing **shared 40 MiB `SheetTexture` LRU**. The main Canvas 2D renderer stays single-canvas, avoiding per-frame `drawImage(webglCanvas)` pipeline flushes and keeping routes, buildings, labels, and accessibility unchanged.

---

## Policy for future sparse L64 (64 px/cell) raster tiles

Full-sheet baked L64 rasters are prohibited. If any flagship settlement or landmark needs bespoke offline-baked L64 rasters, it must obey all five gates:

1. **Sparse patch allowlist only**: Aligned `32 × 32` or `64 × 64` cell patches on high-interest landmarks/towns only (no open ocean or uniform grassland).
2. **Trimmed output gutter (`pad = 2 px`)**: Keep a wide halo (`>= 16 px`) during offline baking, but trim saved tiles to `512 + 4 = 516 px` (`2 px` per side) before encoding (~11% smaller bytes & VRAM with seamless bilinear sampling).
3. **Offline encoding & alpha stripping**: Encode offline with AVIF (WebP `-m 6` fallback) instead of `canvas.toDataURL`; strip alpha on opaque inland tiles.
4. **External PMTiles / asset storage**: Keep L64 assets outside Git, verified via manifest hash + SHA-256 ([#105](https://github.com/GarfieldZHU/Pokeco/issues/105)).
5. **Global budget & active-tile pinning**: Participate in the shared 40 MiB LRU with active-viewport pinning and global concurrency caps.

---

## Recommended implementation sequence

| Step | Scope & deliverables | Exit gate / acceptance criteria |
| --- | --- | --- |
| **1. Global cache & concurrency scheduler (Completed in PR #115)** | Global 4-request concurrency cap across all sheets; active-viewport tile pinning preventing multi-sheet LRU thrashing; viewport-center-first scheduling; source-rect `drawImage` (no `ctx.clip()`); conditional L16 skip on direct L32 zoom. | Two simultaneously visible sheets maintain global concurrency `<= 4`, global cache `<= 40 MiB`, and **0 extra requests** when stationary; all `check-hgss*.ts` and `check-terrain-seams.ts` gates pass; same-machine multi-run A/B confirms P95 frame stability. |
| **2. First-load & asset versioning optimization** | Decouple baked L1–L8 pyramids from Git into external PMTiles + content-addressed immutable URLs ([#105](https://github.com/GarfieldZHU/Pokeco/issues/105)); compose a preloadable world-overview sprite; split `renderer.json` into World Shell (`< 30 KiB`) + per-sheet lazy bundles; remove `hgss` hardcoding ([#106](https://github.com/GarfieldZHU/Pokeco/issues/106)). | Cold first-usable-map time significantly reduced; initial compressed transfer `< 250 KiB`; repeat visit terrain requests = 0. |
| **3. New Bark `64 × 64` chunked Field Pack + WebGL2 pilot** | Prototype one `64 × 64` cell chunk (`256 × 256` field textures + canopy anchor list) with offscreen WebGL2 synthesis (and Rust/Wasm Worker fallback) behind `?synth=1`. | Separate GPU memory `<= 16 MiB`; zero seam error across chunk boundaries; deterministic canopy placement matching L8. |
| **4. Head-to-head benchmark vs. baked L32** | Run same-machine, same-camera A/B comparisons between synthesized tiles and baked L32 at New Bark Town across desktop and 360 px DPR 2 (normal & throttled networks). | Visual RGB MAE `< 4.0` (0–255 scale); GPU + CPU memory within independent budgets; P95 frame interval and slow-network time-to-sharp meet or beat baked L32. |
| **5. Multi-region promotion (Hoenn → Paldea)** | Only after Step 4 proves clear wins, adopt chunked Field Pack + procedural synthesis as the default close-up tier for Emerald (Hoenn), Platinum (Sinnoh), and subsequent regions using data-driven biome palettes. | Every promoted region ships external L1–L8 PMTiles + chunked Field Pack; zero full-sheet L16/L32/L64 rasters in Git; multi-region panning passes all memory and frame-time gates. |
