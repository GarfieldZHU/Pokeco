import type { TerrainMotif } from './terrain-motifs.js';

export type Material = { fill: string; edge: string; ink: string; texture: TerrainMotif };
type Profile = { coast: number; contour: number; route: number; grain: number; land?: string };
export type TerrainStyle = {
  defaults: Profile;
  materials: Record<string, Material>;
  maps: Record<string, Partial<Profile>>;
};

const DEFAULTS: Profile = { coast: 4, contour: 3, route: 3, grain: 1 };
export function terrainProfile(style: TerrainStyle | undefined, id: string): Profile {
  return { ...DEFAULTS, ...style?.defaults, ...style?.maps[id] };
}

export function validateTerrainStyle(style: TerrainStyle, ids: readonly string[], motifs: Record<TerrainMotif, unknown>): void {
  const hex = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;
  const materials = Object.entries(style.materials);
  if (!materials.length || materials.some(([, material]) => !Object.hasOwn(motifs, material.texture)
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
