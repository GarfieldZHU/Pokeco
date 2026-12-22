# GPU terrain compositor (#143)

English | [中文](../zh_CN/docs/gpu-terrain.md)

## Architecture and rollout

The existing `SheetTexture` scheduler is the authority for terrain requests, source rectangles, fallback crops, shared decoded memory (40 MiB), and LOD. The first iteration adds an opt-in WebGL2 tile sink to this pipeline. Each tile is uploaded once per GPU residency and drawn as a textured quad at the exact device-pixel destination calculated by the scheduler. The shared CPU cache retains its existing behavior. Native WebGL2 has no external runtime dependency and the module is loaded only on request.

The surface uses three composited planes during eligible frames. The existing cached ocean and vector fallback are painted to a Canvas2D backing plane, transparent baked sheets to WebGL2, and routes, buildings, labels and host overlays to the original Canvas2D interaction plane. The backing plane is necessary to retain the translucent coastline over ocean and the existing vector fallback without copying a viewport-sized bitmap to WebGL every frame. The browser composites the planes. There is no cross-canvas readback or per-frame bitmap conversion. The bitmap scheduler emits the same crops for both sinks, including padded tile boundaries and parent fallback. Only non-overlapping sheet bounds are eligible for the split. Registered detail views and overlapping sheets use the original pipeline.

The default renderer remains Canvas2D. Opt into the pilot with `?gpu=1#map` in the demo or `renderer: 'webgl2'` in `mountAtlas`. The original canvas retains events, focus, and sizing. Unsupported WebGL2, context loss, failed texture allocation or shader initialization and unsupported frame sizes use Canvas2D. A restored context can rebuild resources; destroy releases the extra canvases and textures. GPU texture residency is bounded independently of decoded tiles. Shader processing initially preserves the baked colors and alpha, including reduced-motion behavior. A programmable terrain pass is the extension point for subsequent source-backed effects.

## Iterations and acceptance gates

| Stage | Work | Release gate |
| --- | --- | --- |
| 1a | Opt-in native WebGL2 baked tile compositing, matching the existing crop/LOD pipeline | Default and opt-in shell ≤ 250 KiB gzip, optional renderer ≤ 8 KiB gzip, stable screenshot and tile seam parity, unavailable/lost context fallback, desktop and narrow DPR2, embedded API, measured CPU and frame times |
| 1b | Integrate lighting uniforms from #125 and water mask/flow from #141 | Effects independently configurable, preserve day colors and labels, no animation in reduced motion, no guessed water mask based on RGB, verify time-of-day and water/pan performance on physical GPUs |
| 2 | New Bark 64 × 64-cell semantic field pilot | Follow [procedural terrain architecture](procedural-terrain-architecture.md), measured compressed bytes versus WebP (20% is an experimental target), deterministic land/sea boundaries and canopy, ≤ 16 MiB field memory, configurable palette, baked fallback |
| 3 | Instance reusable building and ecology geometry | Match placement/evidence and hit tests, benchmark real dense scenes and compare CPU, GPU, memory and visible output |
| 4 | PMTiles delivery prototype | Preserve immutable release hashes, measure cold and warm range requests, verify HTTP 206/Content-Range, ETag and CORS on actual hosting before migration |

The GPU path remains opt-in until physical-device results establish a material improvement without sacrificing fidelity or battery/thermal behavior. The software-rendered CI benchmark reports timings without a hardware-dependent speed threshold. Performance acceptance compares identical camera paths, viewports, DPR and warm/cold cache states. Browser tests cover pixel differences, context fallback and network budgets; the existing full atlas and terrain checks continue to cover the Canvas2D default. No baked asset package or geography is changed in stage 1a.

## References

- [MDN WebGL context loss](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/isContextLost)
- [MDN pixel storage modes](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/pixelStorei)
- [Protomaps PMTiles concepts](https://docs.protomaps.com/pmtiles/)
- [Protomaps storage requirements](https://docs.protomaps.com/pmtiles/cloud-storage)
