type Cell = readonly [number, number];
type Terrain = 'seabed' | 'sea' | 'shallows' | 'grass' | 'roof' | 'forest' | 'foothill' | 'cliff' | 'summit' | 'snow' | 'water';
type Route = 'land' | 'trail' | 'bike' | 'surf' | 'cave' | 'underwater';

export interface TileScene {
  id: string;
  name: string;
  en: string;
  edition: string;
  regions: readonly string[];
  size: Cell;
  layer?: 'underwater';
  layers: ReadonlyArray<{ terrain: Terrain; polygon: readonly Cell[] }>;
  routes: ReadonlyArray<{ kind: Route; width: number; points: readonly Cell[] }>;
  places: ReadonlyArray<{ location: string; cell: Cell }>;
  sources: readonly string[];
}

export const CELL_PIXELS = 16;

const PALETTES: Record<Terrain, readonly [string, string, string]> = {
  sea: ['#245463', '#397583', '#529495'],
  shallows: ['#59a4a4', '#81c6b2', '#a8dbbe'],
  seabed: ['#244768', '#2d5577', '#3a678a'],
  water: ['#387988', '#6eb0a3', '#8cc4ad'],
  grass: ['#a5b876', '#91a769', '#cad38e'],
  roof: ['#985b52', '#704849', '#d08672'],
  forest: ['#708f5e', '#355b46', '#90aa6a'],
  foothill: ['#a7a374', '#83855e', '#c6bc89'],
  cliff: ['#948368', '#615849', '#b6a787'],
  summit: ['#b8a992', '#887763', '#d5c5aa'],
  snow: ['#d5dece', '#a4b9af', '#edf1da'],
};

const ROUTE_INK: Record<Route, readonly [string, string]> = {
  land: ['#917a57', '#e4c28b'],
  trail: ['#846a4e', '#e8b978'],
  bike: ['#675454', '#f2a99a'],
  surf: ['#387988', '#a8e2ce'],
  cave: ['#514c51', '#edc786'],
  underwater: ['#1d354f', '#a8d7ec'],
};

function contains(polygon: readonly Cell[], x: number, y: number): boolean {
  let inside = false;
  let [left, top] = polygon[polygon.length - 1];
  for (const [right, bottom] of polygon) {
    if ((top > y) !== (bottom > y) && x < left + (right - left) * (y - top) / (bottom - top)) inside = !inside;
    [left, top] = [right, bottom];
  }
  return inside;
}

function drawCell(
  ctx: CanvasRenderingContext2D, terrain: Terrain, column: number, row: number, above: Terrain | undefined,
): void {
  const x = column * CELL_PIXELS;
  const y = row * CELL_PIXELS;
  const [base, shade, light] = PALETTES[terrain];
  const variant = (Math.imul(column + 1, 92837111) ^ Math.imul(row + 1, 689287499)) >>> 0;
  const shift = variant % 5;
  ctx.fillStyle = base;
  ctx.fillRect(x, y, CELL_PIXELS, CELL_PIXELS);
  ctx.fillStyle = shade;
  if (terrain === 'roof') {
    ctx.fillRect(x, y + 10, 16, 6);
    ctx.fillStyle = light;
    ctx.fillRect(x, y + 1, 16, 3);
  } else if (terrain === 'forest') {
    ctx.fillRect(x + 7, y + 10, 3, 5);
    ctx.fillRect(x + 2, y + 7, 12, 5);
    ctx.fillRect(x + 4, y + 4, 8, 4);
    ctx.fillRect(x + 6, y + 2, 4, 3);
    ctx.fillStyle = light;
    ctx.fillRect(x + 6, y + 4, 4, 3);
    ctx.fillRect(x + 4, y + 7, 4, 2);
  } else if (terrain === 'cliff' || terrain === 'summit') {
    if (above !== terrain || variant % 3 === 0) {
      ctx.fillRect(x, y + 3, 16, 5);
      ctx.fillRect(x + 1 + shift, y + 8, 9, 3);
      ctx.fillRect(x + 5 + shift, y + 11, 3, 2);
      ctx.fillStyle = light;
      ctx.fillRect(x, y + 1, 16, 2);
    }
  } else if (variant % 5 < 3) {
    ctx.fillRect(x + 2 + shift, y + 8, 6, 1);
    ctx.fillStyle = light;
    ctx.fillRect(x + 4 + shift, y + 6, 5, 1);
  }
}

function drawRoute(ctx: CanvasRenderingContext2D, { kind, points, width }: TileScene['routes'][number]): void {
  const [base, accent] = ROUTE_INK[kind];
  const cellWidth = CELL_PIXELS * width;
  const [start, ...rest] = points;
  ctx.beginPath();
  ctx.moveTo((start[0] + 0.5) * CELL_PIXELS, (start[1] + 0.5) * CELL_PIXELS);
  for (const [x, y] of rest) ctx.lineTo((x + 0.5) * CELL_PIXELS, (y + 0.5) * CELL_PIXELS);
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  if (kind !== 'surf') {
    ctx.strokeStyle = base;
    ctx.lineWidth = cellWidth;
    ctx.stroke();
  }
  const solid = kind === 'land' || kind === 'trail';
  ctx.setLineDash(solid ? [] : [5, 7]);
  ctx.lineCap = solid ? 'square' : 'butt';
  ctx.strokeStyle = accent;
  ctx.lineWidth = solid ? cellWidth - 6 : 3;
  ctx.stroke();
  ctx.setLineDash([]);
}

export function renderTileScene(scene: TileScene, show: (layer: string) => boolean = () => true): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const [columns, rows] = scene.size;
  canvas.width = columns * CELL_PIXELS;
  canvas.height = rows * CELL_PIXELS;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is unavailable');

  const cells: Terrain[] = [];
  const layers = [...scene.layers].reverse();
  if (show('terrain')) for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      const terrain = layers.find(layer => contains(layer.polygon, x + 0.5, y + 0.5))?.terrain ?? 'sea';
      drawCell(ctx, terrain, x, y, cells[(y - 1) * columns + x]);
      cells.push(terrain);
    }
  }
  for (const route of scene.routes) if (show('routes') && show('route:' + route.kind)) drawRoute(ctx, route);
  return canvas;
}
