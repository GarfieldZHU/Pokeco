import type { Point, ViewMetadata } from '../../typescript/atlas-types.js';
import type { TileScene } from '../../typescript/scene.js';

export type ReleaseRef = { commit: string | null; assets: string };
export type EditorScene = { scene: TileScene; view: ViewMetadata };
export type EditorRelease = { release: ReleaseRef; scenes: EditorScene[] };
export type GeometryEdit = { kind: 'terrain' | 'route'; ordinal: number; points: readonly Point[] };
export type ScenePatch = {
  release: ReleaseRef;
  sceneId: string;
  coordinates: ViewMetadata['coordinates'] | null;
  edits: readonly GeometryEdit[];
};
export const sceneIds = ['hoenn-route-126-layer', 'usum-us-megalopolis'] as const;

const samePoint = ([x, y]: Point, [a, b]: Point): boolean => x === a && y === b;

function intersects(a: Point, b: Point, c: Point, d: Point): boolean {
  const cross = ([x, y]: Point, [p, q]: Point, [u, v]: Point) => (p - x) * (v - y) - (q - y) * (u - x);
  return [0, 1].every(axis => Math.max(Math.min(a[axis], b[axis]), Math.min(c[axis], d[axis]))
    <= Math.min(Math.max(a[axis], b[axis]), Math.max(c[axis], d[axis])))
    && cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0;
}

function validRing(points: readonly Point[]): boolean {
  const count = points.length;
  let doubleArea = 0;
  for (const [i, point] of points.entries()) {
    const next = points[(i + 1) % count];
    doubleArea += point[0] * next[1] - point[1] * next[0];
    if (samePoint(point, next)) return false;
    for (let j = i + 2; j < count; j++) {
      if (i === 0 && j === count - 1) continue;
      if (intersects(point, next, points[j], points[(j + 1) % count])) return false;
    }
  }
  return doubleArea !== 0;
}

export function applyGeometryEdit(scene: TileScene, { kind, ordinal, points }: GeometryEdit): TileScene {
  if (!Number.isSafeInteger(ordinal) || ordinal < 0 || !Array.isArray(points) || points.length > 2048
    || points.some(point => !Array.isArray(point) || point.length !== 2 || point.some(value => !Number.isSafeInteger(value)))) {
    throw new Error('Use integer pairs and an existing geometry.');
  }
  const [width, height] = scene.size;
  if (kind === 'terrain') {
    if (!scene.layers[ordinal] || points.length < 3 || points.some(([x, y]) => x < 0 || y < 0 || x > width || y > height) || !validRing(points)) {
      throw new Error('A terrain ring needs at least three boundary vertices and no crossings.');
    }
    return { ...scene, layers: scene.layers.map((layer, index) => index === ordinal ? { ...layer, polygon: points } : layer) };
  }
  const route = scene.routes[ordinal];
  if (kind !== 'route' || !route || points.length < 2 || points.some(([x, y]) => x < 0 || y < 0 || x >= width || y >= height)) {
    throw new Error('Route waypoints must be inside the scene.');
  }
  if (!samePoint(points[0], route.points[0]) || !samePoint(points.at(-1)!, route.points.at(-1)!)) {
    throw new Error('Keep both route endpoints and their direction.');
  }
  if (points.slice(1).some(([x, y], i) => (x === points[i][0]) === (y === points[i][1]))) {
    throw new Error('Route segments must be horizontal or vertical.');
  }
  return { ...scene, routes: scene.routes.map((way, index) => index === ordinal ? { ...way, points } : way) };
}

export function applyScenePatch(base: EditorRelease, authored: readonly TileScene[], patch: ScenePatch): TileScene[] {
  const item = base.scenes.find(entry => entry.scene.id === patch.sceneId);
  const scene = authored.find(entry => entry.id === patch.sceneId);
  if (!item || !scene || patch.release.assets !== base.release.assets || patch.release.commit !== base.release.commit
    || JSON.stringify(patch.coordinates) !== JSON.stringify(item.view.coordinates ?? null)) {
    throw new Error('The patch belongs to another published map.');
  }
  const { featureLabels: _, ...source } = item.scene;
  const preserved = (entry: TileScene) => [entry.id, entry.regions, entry.edition, entry.size, entry.grid,
    entry.layers, entry.routes, entry.places, entry.sources];
  if (JSON.stringify(preserved(scene)) !== JSON.stringify(preserved(source))) throw new Error('The authored scene changed after the input release.');
  const edited = patch.edits.reduce(applyGeometryEdit, scene);
  return authored.map(entry => entry.id === patch.sceneId ? edited : entry);
}

export function mapCoordinate(point: Point, kind: GeometryEdit['kind']): [number, number] {
  const center = kind === 'route' ? .5 : 0;
  return [point[0] + center, -point[1] - center];
}

export function cellCoordinate(point: Point, kind: GeometryEdit['kind']): Point {
  const center = kind === 'route' ? .5 : 0;
  return [Math.round(point[0] - center), Math.round(-point[1] - center)];
}
