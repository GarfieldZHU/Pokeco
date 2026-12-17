# Hybrid Low-Res Fields & Procedural Terrain Synthesis

English | [中文](../zh_CN/docs/procedural-terrain-architecture.md) · [Terrain texture rollout](terrain-texture-plan.md) · [Atlas design](design.md)

## Why pre-baked L16/L32/L64 rasters do not scale across all nine regions

The HGSS pilot (`768 × 512` cells) proves that baked WebP pyramids work well for **L1–L8** (`5.4 MiB`, 126 tiles), but full-sheet high-density rasters grow quadratically with resolution:

| Scope | L1–L8 (1–8 px/cell) | L16 + L32 (16–32 px/cell) | L64 (64 px/cell, full sheet) |
| --- | ---: | ---: | ---: |
| HGSS only (`768 × 512` cells) | ~5.4 MiB (126 tiles) | ~50.4 MiB (~1,920 tiles) | ~140+ MiB (~6,144 tiles) |
| All 8 regional sheets (~10.4× HGSS) | ~55 MiB (~1,300 tiles) | ~525 MiB (~20,000 tiles) | ~1.5+ GiB (~64,000 tiles) |

Pure traditional vector tiles (MVT + Canvas 2D) cannot replace Pokéco's terrain either, because the authored look in `scripts/hgss-art.ts` depends on seven continuous signed/unsigned distance fields (`coast`, `woods`, `relief`, `upland`, `peak`, `shoal`, `frost`), fractal ridge lighting, and seeded canopy/rock scattering.

However, `scripts/hgss-art.ts` already demonstrates the key insight: **L16 and L32 introduce zero new geographic facts.** They bilinearly sample the **L8 scalar fields** (`fieldAt`), re-rasterize the lightweight authored vector contours (`makeMask`, tens of KiB per region), and replay deterministic noise and decoration (`decorate`).

## Target architecture: Hybrid Raster (L1–L8) + Procedural Synthesis (L16–L64+)

```mermaid
flowchart LR
  A[Authored contours + town clearances] --> B[Rust / Node compiler]
  B --> C[L1–L8 Raster Pyramid / PMTiles]
  B --> D[Field Pack v1: L4/L8 packed RGBA scalar fields + contours + style]
  C --> E[Overview & Regional Zoom: 0-compute instant draw]
  D --> F{Close-up Zoom >= 9 px/cell}
  F -->|Primary| G[WebGL2 Fragment Shader: real-time L16/L32/L64+ < 1 ms/frame]
  F -->|Fallback| H[Rust/Wasm Web Worker: on-demand 512px tile -> Shared 40 MiB LRU]
  I[Optional Sparse L64 Raster Patches] -. landmark override only .-> F
```

### 1. Tier ownership and delivery contract

| Zoom tier | Delivery mechanism | Storage per region | Runtime cost & fallback |
| --- | --- | --- | --- |
| **World Overview** | Single composited world overview WebP (future) + existing `preview.webp` / L1 | ~60–90 KiB total | Preloadable in `<head>`; zero waterfalls |
| **L1–L8 (Regional)** | Pre-baked WebP pyramid (migrating to per-sheet `.pmtiles` outside Git, [#105](https://github.com/GarfieldZHU/Pokeco/issues/105)) | ~5–7 MiB / sheet | Shared 40 MiB decoded LRU across all sheets, center-first scheduling, source-rect `drawImage` (no per-tile `ctx.clip`) |
| **L16–L32+ (Close-up)** | **Field Pack v1 + Real-Time Procedural Synthesis** (WebGL2 primary, Rust/Wasm Worker fallback) | **~300–600 KiB / sheet** (~90% reduction) | Resolution-independent up to 64/128 px/cell; zero per-tile network latency during zoom |
| **Optional Sparse L64** | Opt-in landmark/town raster overrides only (see L64 policy below) | Bounded per patch | Never full-sheet; falls back cleanly to procedural synthesis or L8 |

### 2. Field Pack v1 data contract

Every regional sheet compiled for close-up synthesis publishes a versioned, content-hashed **Field Pack v1** (`terrain/<sheetId>/fields-v1.json` + compact textures):

1. **Packed Scalar Field Textures** (authored at `4` or `8` px/cell, PNG/lossless WebP or 8-bit/16-bit raw compressed):
   - **Field A (RGBA, 8-bit/channel)**:
     - `R`: normalized `coast` distance field (0–255 covering 0–256 base px)
     - `G`: normalized ridge `height` field (drives analytical `dx/dy` lighting)
     - `B`: normalized `woods` distance field (forest edge shading & canopy density)
     - `A`: normalized `relief` / `upland` blend weight
   - **Field B (RGBA, 8-bit/channel, optional per biome)**:
     - `R`: `peak` distance, `G`: `shoal` distance, `B`: `frost` / snowline distance, `A`: vegetation clearance mask (`clear`, encoding walk routes & building entrance keep-outs).
2. **Vector Mask & Decoration Inputs**:
   - Reuses the existing compiled sheet `layers` (terrain polygons), `terrainStyle` palette ramps, and deterministic RNG seed (`seed = hash(sheetId, styleRevision)`).
   - No duplicated geometry; building clearance updates only recompute the compact clearance channel.

### 3. Dual runtime synthesis engines

- **Engine 1 · WebGL2 Fragment Shader (Primary)**:
  - Uploads Field A/B textures + a viewport-cropped crisp terrain class mask texture (re-rasterized cleanly from vector contours at current zoom or SDF edge).
  - Evaluates the exact palette ramps (`grassInk`, `seaInk`, `rockInk`, `iceInk`, `forestInk`, `bankInk`), value noise, ridge normals, water foam, and shoreline lips directly on the GPU in **< 1 ms/frame**.
  - Renders deterministic canopy/rock sprites via instanced quads or a cached 2D overlay pass so trees and rocks stay anchored across all zoom levels.
  - Naturally supports **L16, L32, L64, and arbitrary DPR** with zero extra storage and zero zoom-in tile popping.
- **Engine 2 · Rust/Wasm Web Worker (Fallback)**:
  - Compiles the pixel synthesis kernel from `scripts/hgss-art.ts` into a zero-dependency Rust/Wasm module running in a Web Worker.
  - Generates `512 × 512` `ImageBitmap` tiles on demand at the requested density (`16`, `32`, or `64`) and inserts them into the existing **shared 40 MiB `SheetTexture` LRU pool**, preserving full compatibility with Canvas 2D environments without WebGL2.

---

## Policy for future L64 (64 px/cell) raster tiles

Pre-baked **L64** rasters must **never** be rolled out across full regional sheets. If a specific flagship settlement or landmark (e.g., New Bark Town, Sootopolis crater, Lumiose central plaza) requires bespoke offline-baked L64 rasters before or alongside procedural synthesis, it must obey all five gates:

1. **Sparse patch allowlist only**: Only aligned `32 × 32` or `64 × 64` cell patches covering high-interest landmarks/towns; open ocean and uniform grassland are prohibited.
2. **Minimal output gutter (`pad = 2 px`)**: Keep a large halo (`>= 16 px`) during offline baking, but trim the saved tile to `512 + 4 = 516 px` (`2 px` per side) before encoding—saving ~11% bytes and decoded VRAM with zero bilinear seam artifacts.
3. **Modern encoding & alpha stripping**: Encode offline via AVIF (WebP `-m 6` fallback) instead of browser `canvas.toDataURL`; strip the alpha channel on opaque inland tiles.
4. **External PMTiles / asset storage**: Store L64 packages outside the main Git repository (referenced by manifest hash + SHA-256, [#105](https://github.com/GarfieldZHU/Pokeco/issues/105)).
5. **Strict runtime skip & memory cap**: Participate in the shared 40 MiB global decoded LRU; skip intermediate L16/L32 fetches when jumping directly to L64 unless needed for fallback.

---

## Step-by-step implementation roadmap

| Stage | Scope & concrete deliverables | Exit gate / acceptance criteria |
| --- | --- | --- |
| **Stage A · Runtime 10× baseline (Completed)** | Shared 40 MiB decoded bitmap LRU across all sheets; viewport-center-first scheduling; skip intermediate L16 when jumping directly to L32 (auto-fallback on 404); source-rect `drawImage` eliminating per-tile `ctx.clip()`. | `tests/sheet-texture.test.ts`, `check-terrain-seams.ts`, `check-hgss.ts`, and `check-hgss-closeup.ts` pass at 1366/360/320 px; global cache stays `<= 40 MiB`. |
| **Stage B · Asset decoupling & overview split** | Move baked L1–L8 pyramids out of Git into external PMTiles + manifest SHA-256 restore ([#105](https://github.com/GarfieldZHU/Pokeco/issues/105)); compose one preloadable world-overview sprite; split `renderer.json` into World Shell (`< 30 KiB`) + lazy per-sheet bundles; remove `hgss` hardcoding ([#106](https://github.com/GarfieldZHU/Pokeco/issues/106)). | Cold first-usable-map time reduced >= 3×; initial compressed transfer strictly `< 250 KiB`; repeat visit terrain requests = 0 via immutable content-addressed URLs. |
| **Stage C · Field Pack v1 compiler & HGSS parity** | Extract scalar field generation from `scripts/hgss-art.ts` into a reusable sheet compiler emitting Field Pack v1 (`fields-v1.json` + packed textures) for HGSS. | Field Pack size `< 600 KiB` for full HGSS sheet; deterministic hash parity across repeated builds. |
| **Stage D · Wasm Worker + WebGL2 synthesis pilot (HGSS)** | Implement Rust/Wasm Worker tile synthesizer (L16/L32/L64) and WebGL2 Fragment Shader renderer behind `?synth=1`; compare against baked HGSS L32 pilot at New Bark & Cherrygrove. | Visual RGB MAE vs. baked L32 `< 4.0` on 0–255 scale; zero seam discontinuities across arbitrary origins; WebGL2 frame time `< 2 ms`, Worker 512px tile `< 40 ms`; 360 px DPR 2 pan/zoom P95 `<= 16.7 ms`. |
| **Stage E · Multi-region rollout (Hoenn → Paldea)** | Enable Field Pack v1 + procedural close-up synthesis by default for HGSS, then roll out sequentially to Emerald (Hoenn), Platinum (Sinnoh), Black/White (Unova), X/Y (Kalos), Sun/Moon (Alola), Sword/Shield (Galar), and Scarlet/Violet (Paldea) using per-edition biome palettes. | Every region ships L1–L8 external PMTiles + Field Pack v1 (`< 1 MiB`); zero full-sheet L16/L32/L64 raster files committed to Git; all 9 regions pass shared-memory, seam, and 360 px performance gates. |

## Mandatory checklist for all new regions (Stage 3–4 construction rules)

Every regional rollout starting with **Hoenn (Emerald)** must comply with:

1. **No region-ID hardcoding**: Declare terrain pyramids, biome palettes, and Field Pack descriptors in the compiled manifest; zero `if (id === 'emerald')` branches in `map.ts` or `sheet-texture.ts`.
2. **L1–L8 rasters only for baked full-sheet coverage**: Do not commit full-sheet L16/L32/L64 WebPs to Git. Close-up sharpness (`>= 16 px/cell`) must come from Field Pack v1 procedural synthesis (or, for exceptional landmarks, sparse external L64 patches obeying the 5-gate policy above).
3. **Biome palette parameterization**: Express region-specific visuals (Hoenn volcanic ash & dive waters, Sinnoh cold woodland & snow, Alola coral reefs, Paldea mesas) as data-driven palette ramps and shader uniforms, sharing one common synthesis kernel.
4. **Shared memory & budget compliance**: Verify multi-region panning (switching across >= 3 textured regions in one session) keeps total global decoded bitmaps `<= 40 MiB` and 360 px DPR 2 pan/zoom P95 `<= 16.7 ms`.
