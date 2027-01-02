import { roundRoute, traceContour, traceLine } from './map-lines.js';
import type { Point } from './map-gestures.js';
import { TerrainBrush, terrainProfile, type TerrainStyle } from './terrain-appearance.js';

type Cell = readonly [number, number];
type Terrain = 'seabed' | 'sea' | 'shallows' | 'grass' | 'roof' | 'forest' | 'foothill' | 'cliff' | 'summit' | 'snow' | 'water'
  | 'cavefloor' | 'chasm' | 'crystal';
type Route = 'land' | 'trail' | 'bike' | 'surf' | 'cave' | 'underwater';

export interface TileScene {
  texture?: { version: 1; tile: number; pad: number };
  id: string;
  name: string;
  en: string;
  edition: string;
  regions: readonly string[];
  size: Cell;
  layer?: 'underwater' | 'underground' | 'crater' | 'otherworld';
  grid?: { sheetId: string; origin: Point };
  layers: ReadonlyArray<{ terrain: Terrain; polygon: readonly Cell[] }>;
  routes: ReadonlyArray<{ kind: Route; width: number; points: readonly Cell[] }>;
  places: ReadonlyArray<{ location: string; cell: Cell }>;
  featureLabels?: Readonly<Record<string, { name: string; en: string; kind: string }>>;
  sources: readonly string[];
}

export const CELL_PIXELS = 16;

const COLORS: Record<Terrain, string> = {
  sea: '#245463', shallows: '#59a4a4', seabed: '#244768', water: '#387988', grass: '#a5b876',
  roof: '#985b52', forest: '#708f5e', foothill: '#a7a374', cliff: '#948368', summit: '#b8a992', snow: '#d5dece',
  cavefloor: '#736958', chasm: '#272c41', crystal: '#687990',
};
const OTHERWORLD_MATERIALS: Partial<Record<Terrain, string>> = { crystal: 'ether', chasm: 'void' };

export function sceneTerrainMaterial(scene: TileScene, terrain: Terrain): string {
  if (terrain === 'sea') return 'ocean';
  return (scene.layer === 'otherworld' ? OTHERWORLD_MATERIALS[terrain] : undefined) ?? terrain;
}

const ROUTE_INK: Record<Route, readonly [string, string]> = {
  land: ['#917a57', '#e4c28b'],
  trail: ['#846a4e', '#e8b978'],
  bike: ['#675454', '#f2a99a'],
  surf: ['#387988', '#a8e2ce'],
  cave: ['#514c51', '#edc786'],
  underwater: ['#1d354f', '#a8d7ec'],
};

function isAxisAlignedRect(polygon: readonly Point[]): boolean {
  if (polygon.length !== 4) return false;
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = polygon;
  return y0 === y1 && x1 === x2 && y2 === y3 && x3 === x0 && x2 > x0 && y2 > y0;
}

export function createScenePainter(scene: TileScene, show: (layer: string) => boolean, style?: TerrainStyle,
  paintTexture?: (ctx: CanvasRenderingContext2D) => boolean,
  roads?: () => import('./roads.js').RoadRenderer | undefined,
  getArt?: () => typeof import('./town-art.js') | undefined) {
  const profile = terrainProfile(style, 'scene:' + scene.id);
  const brush = new TerrainBrush(style, profile.grain);
  const ocean = new Path2D();
  ocean.rect(0, 0, scene.size[0] * CELL_PIXELS, scene.size[1] * CELL_PIXELS);
  const terrain = scene.layers.map(layer => {
    const path = new Path2D();
    const coast = layer.terrain === 'grass' || layer.terrain === 'shallows';
    traceContour(path, layer.polygon.map(([x, y]) => [x * CELL_PIXELS, y * CELL_PIXELS]),
      CELL_PIXELS * (coast ? profile.coast : profile.contour));
    return { ...layer, path, coast };
  });
  const roofs = terrain.filter(layer => layer.terrain === 'roof');
  const ground = terrain.filter(layer => layer.terrain !== 'roof');
  const anchors = new Set([
    ...scene.places.map(({ cell }) => cell.join(',')),
    ...scene.routes.flatMap(({ points }) => [points[0].join(','), points.at(-1)!.join(',')]),
  ]);
  const trails = scene.routes.map(route => {
    const path = new Path2D();
    traceLine(path, roundRoute(route.points, profile.route, anchors)
      .map(([x, y]) => [(x + 0.5) * CELL_PIXELS, (y + 0.5) * CELL_PIXELS]));
    return { ...route, path };
  });

  return (ctx: CanvasRenderingContext2D, origin: Point, zoom: number, _viewport?: Point, appearanceZoom = zoom) => {
    ctx.save();
    ctx.translate(...origin);
    ctx.scale(zoom, zoom);
    const district = scene.id === 'za-lumiose-districts' && getArt?.();
    if (district) {
      ctx.scale(CELL_PIXELS,CELL_PIXELS);
      district.drawDistricts(ctx,scene,show);
      ctx.restore();
      return;
    }
    if (show('terrain') && !(show('terrain:textures') && paintTexture?.(ctx))) {
      const texture = show('terrain:textures');
      brush.fill(ctx, ocean, scene.layer === 'underwater' ? 'deep_sea' : 'ocean', COLORS.sea,
        { zoom: appearanceZoom, size: 1, edge: 0, texture });
      for (const layer of ground) {
        brush.fill(ctx, layer.path, sceneTerrainMaterial(scene, layer.terrain), COLORS[layer.terrain],
          { zoom: appearanceZoom, size: 0.85, edge: layer.coast ? 1.15 : 0.75, texture });
      }
    }
    // Legacy scene footprints are schematic. Never include them in the ground pass.
    if (show('buildings')) for (const roof of roofs) {
      const art = scene.texture?.version === 1 && isAxisAlignedRect(roof.polygon) && getArt?.();
      if (art) {
        const [[x, y], , [right, bottom]] = roof.polygon;
        ctx.save();
        ctx.scale(CELL_PIXELS, CELL_PIXELS);
        art.paintRoof(ctx, { kind: 'house', center: [(x + right) / 2, (y + bottom) / 2],
          size: [right - x, bottom - y] }, false);
        ctx.restore();
      } else {
        brush.fill(ctx, roof.path, 'roof', COLORS.roof,
          { zoom: appearanceZoom, size: 0.85, edge: 0.75, texture: true });
      }
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (show('routes')) for (const route of trails) {
      const { kind, path } = route;
      if (!show('route:' + kind)) continue;
      const [caseColor, ink] = ROUTE_INK[kind];
      const width = route.width * CELL_PIXELS;
      const solid = kind === 'land' || kind === 'trail';
      ctx.setLineDash([]);
      const road = solid && roads?.();
      if (road) {
        road.scene(ctx,path,kind==='trail',width,show('terrain:textures'));
        continue;
      }
      ctx.strokeStyle = caseColor;
      ctx.lineWidth = solid ? width : Math.max(5, 1.6 / appearanceZoom);
      ctx.stroke(path);
      ctx.setLineDash(solid ? [] : [Math.max(5, 1.8 / appearanceZoom), Math.max(7, 1.4 / appearanceZoom)]);
      ctx.strokeStyle = ink;
      ctx.lineWidth = solid ? Math.max(width - 6, 1.4 / appearanceZoom) : Math.max(2.5, 0.8 / appearanceZoom);
      ctx.stroke(path);
    }
    ctx.restore();
  };
}
