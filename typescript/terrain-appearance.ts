import { fillRipples } from './world-ocean.js';
import { MOTIF_TILE, paintTerrainMotif, terrainTextureResolution } from './terrain-motifs.js';
import type { Material, TerrainStyle } from './terrain-style.js';
export { terrainProfile, type TerrainStyle } from './terrain-style.js';

const waters = new Set(['ocean', 'deep_sea', 'water', 'lake', 'lagoon', 'shallows']);
const tiles = new WeakMap<Material, Map<number, HTMLCanvasElement>>();
const patterns = new WeakMap<CanvasRenderingContext2D, WeakMap<Material, Map<number, CanvasPattern>>>();

export class TerrainBrush {
  private readonly style: TerrainStyle | undefined;
  private readonly grain: number;

  constructor(style: TerrainStyle | undefined, grain: number) {
    this.style = style;
    this.grain = grain;
  }

  fill(ctx: CanvasRenderingContext2D, path: Path2D, id: string, fallback: string,
    { zoom, size, edge = 1, texture }: { zoom: number; size: number; edge?: number; texture: boolean }): void {
    const material = this.style?.materials[id];
    ctx.fillStyle = material?.fill ?? fallback;
    ctx.fill(path);
    if (texture && material && waters.has(id)) {
      fillRipples(ctx, Math.max(.7 / zoom, size * .55), 0, 0, 0, 0, .92, path);
      if (id !== 'ocean' && id !== 'deep_sea') {
        ctx.save();
        ctx.clip(path);
        ctx.lineJoin = 'round';
        for (const [width, ink] of [[18, '#5ce2ce35'], [9, '#9ceace53'], [3, '#e4f8d9ac']] as const) {
          ctx.lineWidth = Math.min(width * size, width / zoom);
          ctx.strokeStyle = ink;
          ctx.stroke(path);
        }
        ctx.restore();
      }
    } else if (texture && material) {
      const scale = Math.max(this.grain * size * .78, .34 / zoom);
      const pixels = typeof window === 'undefined' ? 1 : (window.devicePixelRatio || 1);
      const resolution = terrainTextureResolution(scale * zoom * pixels);
      const pattern = this.pattern(ctx, material, resolution);
      if (pattern) {
        const units = scale / resolution;
        pattern.setTransform({ a: units, d: units });
        ctx.fillStyle = pattern;
        ctx.fill(path);
      }
    }
    if (edge > 0) {
      ctx.strokeStyle = material?.edge ?? '#203d4b70';
      ctx.lineJoin = 'round';
      ctx.lineWidth = edge / zoom;
      ctx.stroke(path);
    }
  }

  private pattern(ctx: CanvasRenderingContext2D, material: Material, resolution: number): CanvasPattern | undefined {
    let contextPatterns = patterns.get(ctx);
    if (!contextPatterns) patterns.set(ctx, contextPatterns = new WeakMap());
    let materialPatterns = contextPatterns.get(material);
    if (!materialPatterns) contextPatterns.set(material, materialPatterns = new Map());
    const cached = materialPatterns.get(resolution);
    if (cached) return cached;

    let materialTiles = tiles.get(material);
    if (!materialTiles) tiles.set(material, materialTiles = new Map());
    let tile = materialTiles.get(resolution);
    if (!tile) {
      tile = document.createElement('canvas');
      tile.width = tile.height = MOTIF_TILE * resolution;
      const brush = tile.getContext('2d');
      if (!brush) return;
      brush.scale(resolution, resolution);
      paintTerrainMotif(brush, material.texture, material.ink);
      materialTiles.set(resolution, tile);
    }
    const pattern = ctx.createPattern(tile, 'repeat');
    if (!pattern) return;
    materialPatterns.set(resolution, pattern);
    return pattern;
  }
}
