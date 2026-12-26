# Spatial query indexing (#149)

English | [中文](../zh_CN/docs/spatial-index.md) · [Rendering modernization](gpu-terrain.md)

The static broad phase uses a packed binary bounding-box hierarchy in `pokeco_core::spatial`. It partitions contiguous ranges along the longest axis with bounded-depth splits, stores leaf input ordinals, uses inclusive rectangle intersections, and restores the input order. Rust/Wasm retains up to twelve recently queried indexes and 100,000 indexed records per Wasm instance. A missed or evicted handle is rebuilt from the same immutable input. Existing ABI 1 exports remain supported. The route query passes only the pointer, per-mode tolerances and a result buffer after the initial upload; the exact segment-distance kernel remains unchanged.

- Route hit testing indexes the rounded, stable segments already used by the regional painter. A tolerance-expanded candidate rectangle feeds the existing mode visibility and exact distance checks.
- `AtlasClient.queryFeatures` builds a packed index over placements per view, including building bounds and polygon extents, then applies the original layer/kind filters, catalog order, deduplication and truncation. Legacy or unavailable Wasm uses the identical JavaScript linear predicate.
- Dynamic host overlays build an index from the current validated feature positions and rebuild on overlay mutations or view changes. Each pointer query converts a 38 CSS-pixel tolerance rectangle into view coordinates, then uses the existing exact point/line/polygon test in reverse draw order. Pan and zoom reuse that index.

This runtime packed index is deliberately release-data-derived: no new source geography, on-disk index compatibility requirement, or backend service. Wasm memory is bounded and index creation is amortized across queries. For the editor's transactional `MapOverrideV1` and large mutable layers, a fully dynamic R-tree remains a separate experiment. The existing tile scheduler already manages aligned viewport chunks; explicit quadtree replacement requires measured improvement.

## Reproducible benchmark

`node scripts/check-spatial-index.ts` reads the built atlas and original ABI exports, verifies ordered parity on all regional sheets and 500 actual world placement queries, checks eviction/rebuild and a synthetic dense case, and reports median elapsed time over five warm batches. Apple M4 Pro, Node 24, December 2026 measurements:

| Scope | Query count | Linear (ms) | Indexed (ms) | Speedup |
| --- | ---: | ---: | ---: | ---: |
| HGSS, 467 segments | 3,000 | 4.447 | 0.673 | 6.6× |
| Emerald, 299 segments | 3,000 | 3.537 | 0.623 | 5.7× |
| Platinum, 279 segments | 3,000 | 2.683 | 0.569 | 4.7× |
| All 8 sheets (per sheet) | 3,000 | 1.791–4.447 | 0.517–0.673 | 3.2–6.6× |
| World, 828 feature placements | 5,000 | 7.878 | 1.511 | 5.2× |
| Dense synthetic, 20,000 placements | 2,000 | 162.841 | 1.208 | 135× |

The dense stress test represents future map expansion. Timings exclude delivery and initial index construction. The real dataset and exact result comparisons are the release gates; hardware-dependent speed is reported rather than hard-coded as a CI threshold. Run `cargo test --locked --workspace`, `node scripts/check-render-geometry.ts`, `node scripts/check-spatial-index.ts`, and `node scripts/check-atlas-controller.ts` after a spatial contract change.
