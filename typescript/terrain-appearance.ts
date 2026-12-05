const TEXTURES = ['grass', 'trees', 'relief', 'ripples', 'pebbles', 'blocks'] as const;
type Texture = typeof TEXTURES[number];
type Material = { fill: string; edge: string; ink: string; texture: Texture };
type Profile = { coast: number; contour: number; route: number; grain: number; land?: string };
export type TerrainStyle = {
  defaults: Profile;
  materials: Record<string, Material>;
  maps: Record<string, Partial<Profile>>;
};

const DEFAULTS: Profile = { coast: 4, contour: 3, route: 3, grain: 1 };
const MARKS: Record<Texture, readonly (readonly [number, number, number, number])[]> = {
  grass: [[0, 1, 2, 2], [2, 3, 4, 3], [4, 1, 2, 2]],
  trees: [[2, 0, 2, 2], [1, 2, 4, 2], [0, 4, 6, 2], [2, 6, 2, 2]],
  relief: [[0, 5, 6, 1], [1, 3, 5, 1], [3, 1, 4, 1]],
  ripples: [[0, 2, 8, 1], [3, 4, 7, 1]],
  pebbles: [[0, 0, 2, 2], [3, 3, 3, 2], [7, 1, 2, 1]],
  blocks: [[0, 1, 6, 2], [0, 3, 2, 3], [4, 4, 3, 2]],
};

export function terrainProfile(style: TerrainStyle | undefined, id: string): Profile {
  return { ...DEFAULTS, ...style?.defaults, ...style?.maps[id] };
}

export function validateTerrainStyle(style: TerrainStyle, ids: readonly string[]): void {
  const hex = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;
  const materials = Object.entries(style.materials);
  if (!materials.length || materials.some(([, material]) => !TEXTURES.includes(material.texture)
    || ![material.fill, material.edge, material.ink].every(color => hex.test(color)))) {
    throw new Error('Invalid terrain material');
  }
  const keys = Object.keys(style.maps);
  if (keys.some(key => !ids.includes(key)) || ids.some(id => !Object.hasOwn(style.maps, id))) {
    throw new Error('Terrain styles must cover each published map exactly once');
  }
  for (const id of ids) {
    const { coast, contour, route, grain, land } = terrainProfile(style, id);
    if (![coast, contour, route].every(radius => Number.isFinite(radius) && radius >= 0 && radius <= 16)
      || !Number.isFinite(grain) || grain < 0.5 || grain > 3 || (land !== undefined && !Object.hasOwn(style.materials, land))) {
      throw new Error('Invalid terrain style for ' + id);
    }
  }
}

export class TerrainBrush {
  private readonly patterns = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>();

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
    if (texture && material) {
      const pattern = this.pattern(ctx, id, material);
      if (pattern) {
        const scale = Math.max(this.grain * size, 0.5 / zoom);
        pattern.setTransform({ a: scale, d: scale });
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

  private pattern(ctx: CanvasRenderingContext2D, id: string, material: Material): CanvasPattern | undefined {
    let patterns = this.patterns.get(ctx);
    if (!patterns) {
      patterns = new Map();
      this.patterns.set(ctx, patterns);
    }
    const cached = patterns.get(id);
    if (cached) return cached;
    const tile = document.createElement('canvas');
    tile.width = tile.height = 44;
    const brush = tile.getContext('2d');
    if (!brush) return;
    brush.fillStyle = material.ink;
    for (const [x, y] of [[4, 6], [27, 12], [13, 28], [34, 34]]) {
      for (const [dx, dy, w, h] of MARKS[material.texture]) brush.fillRect(x + dx, y + dy, w, h);
    }
    const pattern = ctx.createPattern(tile, 'repeat');
    if (!pattern) return;
    patterns.set(id, pattern);
    return pattern;
  }
}
