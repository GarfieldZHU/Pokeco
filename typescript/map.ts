import { CELL_PIXELS, renderTileScene, type TileScene } from './scene.js';

type Point = readonly [number, number];
type Placement = readonly [number, number, number, number];

export interface AtlasLocation {
  id: string;
  name: string;
  en: string;
  kind: string;
  point: Point;
  upstream_id: string | null;
}

export interface Region {
  id: string;
  name: string;
  en: string;
  role: string;
  placement: Placement | null;
  parent: string | null;
  coverage: string;
  source: string;
  terrain: string;
  locations: readonly AtlasLocation[];
}

export interface Atlas {
  schema_version: number;
  logical_size: Point;
  regions: readonly Region[];
  links: ReadonlyArray<{ from: string; to: string; kind: string; source: string }>;
  ridges?: readonly Ridge[];
}

interface Ridge {
  id: string;
  name: string;
  en: string;
  regions: readonly [string, string];
  polygon: readonly Point[];
  source: string;
}

type FeatureKind = "woods" | "hills" | "snow" | "sand" | "city" | "lake" | "marsh" | "crater";

interface RegionTerrain {
  label: Point;
  polygons: ReadonlyArray<readonly Point[]>;
  features: ReadonlyArray<{ kind: FeatureKind; point: Point; size: number }>;
}

export type Terrain = Readonly<Partial<Record<string, RegionTerrain>>>;

export interface Geometry {
  project_axis(origin: number, extent: number, local: number): number;
  snapped(value: number, grid: number): number;
}

interface PlottedLocation {
  key: string;
  record: AtlasLocation;
  point: Point;
}

export interface AtlasSelection {
  regionId: string;
  placeId?: string;
}

interface PlottedRegion {
  record: Region;
  path: Path2D;
  label: Point;
  locations: readonly PlottedLocation[];
}

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

const WATER = "#22484a";
const TILE_SIZE = 4;
const BACKING_SCALE = 4;
const MONO = "ui-monospace, 'SFMono-Regular', Consolas, monospace";
const SANS = "system-ui, sans-serif";
const COAST = ["#2b5c5d", "#417471", "#648a76"] as const;
const LAND: Record<string, readonly [string, string]> = {
  city: ["#a7af77", "#7e9566"],
  forest: ["#95ad76", "#688e60"],
  green: ["#a6b67c", "#759365"],
  highland: ["#a2a477", "#797d64"],
  mesa: ["#c2b47d", "#9e8d61"],
  snow: ["#aebca3", "#789387"],
  tropical: ["#9db982", "#6d976f"],
  islands: ["#a8bb79", "#78985b"],
};

const FEATURES: Record<FeatureKind, readonly [string, string, string]> = {
  woods: ["#749565", "#476f54", "#9fb685"],
  hills: ["#a09c70", "#6e7358", "#c5bd8d"],
  snow: ["#a9bfb2", "#789a99", "#e2e2c7"],
  sand: ["#cdbc86", "#a89968", "#ded19a"],
  city: ["#bdbb8b", "#778471", "#e5d8a9"],
  lake: ["#62968c", "#497974", "#81aca0"],
  marsh: ["#8baa86", "#658975", "#b5bc8b"],
  crater: ["#b09a6b", "#7e7257", "#dbbc87"],
};

function project(geometry: Geometry, [x, y, width, height]: Placement, [u, v]: Point): Point {
  return [geometry.project_axis(x, width, u), geometry.project_axis(y, height, v)];
}

function stepPath(path: Path2D, points: readonly Point[], geometry: Geometry, grid: number): void {
  const [[startX, startY]] = points;
  path.moveTo(geometry.snapped(startX, grid), geometry.snapped(startY, grid));
  for (let i = 0; i < points.length; i += 1) {
    const [fromX, fromY] = points[i];
    const [toX, toY] = points[(i + 1) % points.length];
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY)) / grid));
    let lastY = geometry.snapped(fromY, grid);
    for (let j = 1; j <= steps; j += 1) {
      const x = geometry.snapped(geometry.project_axis(fromX, toX - fromX, j / steps), grid);
      const y = geometry.snapped(geometry.project_axis(fromY, toY - fromY, j / steps), grid);
      path.lineTo(x, lastY);
      path.lineTo(x, y);
      lastY = y;
    }
  }
  path.closePath();
}

function stroke(ctx: CanvasRenderingContext2D, path: Path2D, color: string, width: number): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke(path);
}

function makeRandom(x: number, y: number): () => number {
  let state = Math.floor(x * 65537 + y * 31);
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function drawOcean(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.fillStyle = WATER;
  ctx.fillRect(0, 0, width, height);
  ctx.lineWidth = 1;
  ctx.font = `10px ${MONO}`;

  for (let x = 32; x < width; x += 48) {
    const major = (x - 32) % 192 === 0;
    ctx.strokeStyle = major ? "#3b6463" : "#2a5051";
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 22);
    ctx.lineTo(x + 0.5, height - 22);
    ctx.stroke();
    if (major) {
      ctx.fillStyle = "#91ae9e";
      const column = String.fromCharCode(65 + (x - 32) / 192);
      ctx.fillText(column, x - 3, 16);
      ctx.fillText(column, x - 3, height - 9);
    }
  }

  for (let y = 32; y < height; y += 48) {
    const major = (y - 32) % 144 === 0;
    ctx.strokeStyle = major ? "#3b6463" : "#2a5051";
    ctx.beginPath();
    ctx.moveTo(22, y + 0.5);
    ctx.lineTo(width - 22, y + 0.5);
    ctx.stroke();
    if (major) {
      ctx.fillStyle = "#91ae9e";
      const row = String((y - 32) / 144 + 1);
      ctx.fillText(row, 10, y + 3);
      ctx.fillText(row, width - 16, y + 3);
    }
  }

  const random = makeRandom(width, height);
  for (let y = 49; y < height - 23; y += 23) {
    for (let x = 42; x < width - 29; x += 29) {
      if (random() < 0.48) continue;
      const left = x + Math.floor(random() * 20);
      const top = y + Math.floor(random() * 15);
      ctx.fillStyle = "#345b5c";
      ctx.fillRect(left, top, 6, 1);
      ctx.fillStyle = "#426966";
      ctx.fillRect(left + 3, top + 2, 7, 1);
    }
  }
}

function drawCompass(ctx: CanvasRenderingContext2D, [x, y]: Point): void {
  const rose = new Path2D();
  rose.moveTo(x, y - 25);
  rose.lineTo(x + 5, y - 5);
  rose.lineTo(x + 25, y);
  rose.lineTo(x + 5, y + 5);
  rose.lineTo(x, y + 25);
  rose.lineTo(x - 5, y + 5);
  rose.lineTo(x - 25, y);
  rose.lineTo(x - 5, y - 5);
  rose.closePath();

  ctx.strokeStyle = "#71908a";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(x, y, 19, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#426a67";
  ctx.fill(rose);
  stroke(ctx, rose, "#b0b195", 1);
  ctx.fillStyle = "#d1c59a";
  ctx.beginPath();
  ctx.moveTo(x, y - 25);
  ctx.lineTo(x - 5, y - 5);
  ctx.lineTo(x, y + 3);
  ctx.fill();
  ctx.font = `bold 12px ${MONO}`;
  ctx.fillText("N", x - 4, y - 32);
}

function featurePatch(center: Point, radius: Point, geometry: Geometry, random: () => number): Path2D {
  const [x, y] = center;
  const [rx, ry] = radius;
  const points: Point[] = [];
  for (let i = 0; i < 12; i += 1) {
    const angle = i * Math.PI / 6;
    const edge = 0.65 + random() * 0.35;
    points.push([x + Math.cos(angle) * rx * edge, y + Math.sin(angle) * ry * edge]);
  }
  const path = new Path2D();
  stepPath(path, points, geometry, 0.5);
  return path;
}

function drawTerrainTiles(ctx: CanvasRenderingContext2D, kind: FeatureKind, bounds: Bounds, random: () => number): void {
  const [, shade, light] = FEATURES[kind];
  for (let y = Math.floor(bounds.y / TILE_SIZE) * TILE_SIZE; y < bounds.y + bounds.height; y += TILE_SIZE) {
    for (let x = Math.floor(bounds.x / TILE_SIZE) * TILE_SIZE; x < bounds.x + bounds.width; x += TILE_SIZE) {
      const variant = random();
      if (variant < 0.37) continue;
      ctx.fillStyle = shade;
      if (kind === "hills" || kind === "snow") {
        ctx.fillRect(x + 0.25, y + 3.25, 3.5, 0.5);
        ctx.fillRect(x + 0.75, y + 2.25, 2.75, 1);
        ctx.fillRect(x + 1.25, y + 1.25, 1.75, 1);
        ctx.fillRect(x + 1.75, y + 0.5, 1, 0.75);
        ctx.fillStyle = light;
        ctx.fillRect(x + 1.5, y + 1.25, 0.5, 1);
        ctx.fillRect(x + 2, y + 0.5, 0.5, 0.75);
        ctx.fillRect(x + 1, y + 2.25, 0.5, 0.75);
      } else if (kind === "woods") {
        ctx.fillRect(x + 1.5, y + 3, 0.75, 0.75);
        ctx.fillRect(x + 0.5, y + 2, 3, 1);
        ctx.fillRect(x + 1, y + 1, 2, 1);
        ctx.fillRect(x + 1.5, y + 0.5, 1, 0.5);
        ctx.fillStyle = light;
        ctx.fillRect(x + 1.5, y + 1.25, 0.5, 1);
      } else if (kind === "city") {
        ctx.fillRect(x + 0.5, y + 1, 3, 2.5);
        ctx.fillStyle = light;
        ctx.fillRect(x + 0.25, y + 0.5, 3.5, 0.75);
        ctx.fillRect(x + 1, y + 2.25, 0.5, 0.5);
      } else {
        ctx.fillRect(x + 0.5, y + 2.75, variant > 0.7 ? 3 : 1.75, 0.25);
        ctx.fillStyle = light;
        ctx.fillRect(x + 1.25, y + 1.75, 1.25, 0.25);
      }
    }
  }
}

function drawFeature(
  ctx: CanvasRenderingContext2D,
  geometry: Geometry,
  kind: FeatureKind,
  center: Point,
  radius: Point,
): void {
  const [x, y] = center;
  const [rx, ry] = radius;
  const [fill, shade, light] = FEATURES[kind];
  const random = makeRandom(x, y);
  const patch = featurePatch(center, radius, geometry, random);
  ctx.fillStyle = fill;
  ctx.fill(patch);

  if (kind === "lake" || kind === "crater") {
    stroke(ctx, patch, kind === "lake" ? shade : light, 2);
    const basin = featurePatch(center, [rx * 0.58, ry * 0.52], geometry, random);
    ctx.fillStyle = shade;
    ctx.fill(basin);
    ctx.fillStyle = light;
    ctx.fillRect(Math.round(x - rx / 4), Math.round(y + 1), Math.round(rx / 3), 1);
    return;
  }

  ctx.save();
  ctx.clip(patch);
  drawTerrainTiles(ctx, kind, { x: x - rx, y: y - ry, width: rx * 2, height: ry * 2 }, random);
  ctx.restore();
}

function drawLand(
  ctx: CanvasRenderingContext2D,
  region: PlottedRegion,
  shape: RegionTerrain,
  placement: Placement,
  geometry: Geometry,
): void {
  const [base, accent] = LAND[region.record.terrain] ?? LAND.green;
  ctx.fillStyle = base;
  ctx.fill(region.path);
  ctx.save();
  ctx.clip(region.path);
  const [x, y, width, height] = placement;
  const random = makeRandom(x, y);
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.62;
  for (let py = Math.ceil(y / TILE_SIZE) * TILE_SIZE; py < y + height; py += TILE_SIZE) {
    for (let px = Math.ceil(x / TILE_SIZE) * TILE_SIZE; px < x + width; px += TILE_SIZE) {
      if (random() < 0.59) continue;
      ctx.fillRect(px + 0.75, py + 2.5, 1.75, 0.25);
      ctx.fillRect(px + 1.5, py + 1.75, 0.25, 0.75);
    }
  }
  ctx.globalAlpha = 1;
  for (const feature of shape.features) {
    const center = project(geometry, placement, feature.point);
    drawFeature(ctx, geometry, feature.kind, center, [feature.size * width, feature.size * height]);
  }
  ctx.restore();
}

function drawRidge(ctx: CanvasRenderingContext2D, ridge: Ridge, geometry: Geometry): void {
  const left = Math.min(...ridge.polygon.map(([x]) => x));
  const right = Math.max(...ridge.polygon.map(([x]) => x));
  const top = Math.min(...ridge.polygon.map(([, y]) => y));
  const bottom = Math.max(...ridge.polygon.map(([, y]) => y));
  const path = new Path2D();
  stepPath(path, ridge.polygon, geometry, 0.5);
  ctx.fillStyle = "#9fa179";
  ctx.fill(path);
  stroke(ctx, path, "#8d946c", 1.5);
  ctx.save();
  ctx.clip(path);
  const core = new Path2D();
  const centerX = (left + right) / 2;
  stepPath(core, ridge.polygon.map(([x, y]) => [centerX + (x - centerX) * 0.62, top + 3 + (y - top) * 0.88]), geometry, 0.5);
  ctx.fillStyle = "#b7ab83";
  ctx.fill(core);
  drawTerrainTiles(ctx, "hills", { x: left, y: top, width: right - left, height: bottom - top }, makeRandom(left, top));
  ctx.restore();
}

function drawMarker(ctx: CanvasRenderingContext2D, [x, y]: Point, size: number, kind: string): void {
  if (kind === "waterfall") {
    ctx.fillStyle = "#23494a";
    ctx.fillRect(x - size - 1, y - size - 1, size * 2 + 2, size * 2 + 2);
    ctx.fillStyle = "#9ddede";
    ctx.fillRect(x - size, y - size, size * 2, 1);
    ctx.fillRect(x - 0.75, y - size, 1.5, size * 2);
    ctx.fillRect(x - size, y + size - 1, size * 2, 1);
    return;
  }
  const marker = new Path2D();
  if (kind === "landmark") {
    marker.moveTo(x, y - size - 1);
    marker.lineTo(x + size + 1, y + size);
    marker.lineTo(x - size - 1, y + size);
    marker.closePath();
  } else if (kind === "route") {
    marker.moveTo(x, y - size - 1);
    marker.lineTo(x + size + 1, y);
    marker.lineTo(x, y + size + 1);
    marker.lineTo(x - size - 1, y);
    marker.closePath();
  } else if (kind === "town") {
    marker.arc(x, y, size, 0, Math.PI * 2);
  } else {
    marker.rect(x - size, y - size, 2 * size, 2 * size);
  }
  ctx.fillStyle = kind === "route" ? "#f4c06f" : "#f9e8b9";
  ctx.fill(marker);
  stroke(ctx, marker, "#203e3e", 1.5);
}

function intersects(a: Bounds, b: Bounds): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function containsPoint(bounds: Bounds | undefined, [x, y]: Point): boolean {
  return Boolean(bounds && x >= bounds.x && y >= bounds.y
    && x <= bounds.x + bounds.width && y <= bounds.y + bounds.height);
}

export class AtlasMap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly background: HTMLCanvasElement;
  private readonly worldSize: Point;
  private readonly locations = new Map<string, PlottedLocation>();
  private detail: { background: HTMLCanvasElement; locations: PlottedLocation[] } | undefined;
  private worldCamera: { focus: Point; scale: number } | undefined;
  private readonly regions: PlottedRegion[] = [];
  private readonly selectTarget: (target: AtlasSelection, open: boolean) => void;
  private selected: PlottedRegion | undefined;
  private selectedPlace: string | undefined;
  private hover: PlottedRegion | undefined;
  private scale = 1;
  private viewport: Point = [1, 1];
  private focus: Point;
  private labels = new Map<PlottedRegion, Bounds>();
  private placeLabels = new Map<PlottedLocation, Bounds>();
  private drag: { id: number; screen: Point; focus: Point; moved: boolean } | undefined;
  private lastTap: { target: AtlasSelection; screen: Point; time: number; pointer: string } | undefined;

  constructor(
    canvas: HTMLCanvasElement, atlas: Atlas, terrain: Terrain, geometry: Geometry,
    selectTarget: (target: AtlasSelection, open: boolean) => void,
  ) {
    const context = canvas.getContext("2d");
    const background = document.createElement("canvas");
    const underlay = background.getContext("2d");
    if (!context || !underlay) throw new Error("Canvas 2D is unavailable");

    this.canvas = canvas;
    this.ctx = context;
    this.background = background;
    this.worldSize = atlas.logical_size;
    this.selectTarget = selectTarget;
    const [width, height] = this.logicalSize;
    this.focus = [width / 2, height / 2];
    background.width = width * BACKING_SCALE;
    background.height = height * BACKING_SCALE;
    underlay.scale(BACKING_SCALE, BACKING_SCALE);
    drawOcean(underlay, width, height);
    drawCompass(underlay, [width * 0.55, height * 0.275]);

    const terrainLayers: { region: PlottedRegion; shape: RegionTerrain; placement: Placement }[] = [];
    for (const region of atlas.regions) {
      const shape = terrain[region.id];
      const placement = region.placement;
      if (!placement || !shape) continue;
      const path = new Path2D();
      for (const polygon of shape.polygons) {
        stepPath(path, polygon.map(point => project(geometry, placement, point)), geometry, 0.5);
      }
      const plotted = {
        record: region,
        path,
        label: project(geometry, placement, shape.label),
        locations: region.locations.map(record => ({
          key: `${region.id}/${record.id}`, record, point: project(geometry, placement, record.point),
        })),
      };
      this.regions.push(plotted);
      terrainLayers.push({ region: plotted, shape, placement });
      for (const location of plotted.locations) {
        this.locations.set(location.key, location);
      }
    }
    for (const [index, coast] of [...COAST, "#c7bc8d"].entries()) {
      for (const { path } of this.regions) stroke(underlay, path, coast, [11, 7, 4, 1.5][index]);
    }
    for (const { region, shape, placement } of terrainLayers) drawLand(underlay, region, shape, placement, geometry);
    for (const ridge of atlas.ridges ?? []) drawRidge(underlay, ridge, geometry);
    this.drawLinks(underlay, atlas.links);

    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.endDrag);
    canvas.addEventListener("lostpointercapture", this.endDrag);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
    canvas.addEventListener("keydown", this.onKeyDown);
    new ResizeObserver(this.draw).observe(canvas);
    window.addEventListener("resize", this.draw);
    this.draw();
  }

  openScene(scene: TileScene): void {
    const background = renderTileScene(scene);
    const locations = scene.places.flatMap(({ location, cell: [x, y] }) => {
      const place = this.locations.get(location);
      if (!place) return [];
      const point: Point = [(x + 0.5) * CELL_PIXELS, (y + 0.5) * CELL_PIXELS];
      return [{ ...place, point }];
    });
    this.worldCamera ??= { focus: this.focus, scale: this.scale };
    this.detail = { background, locations };
    this.reset();
  }

  closeScene(): void {
    if (!this.worldCamera) return;
    this.detail = undefined;
    this.lastTap = undefined;
    this.focus = this.worldCamera.focus;
    this.scale = this.worldCamera.scale;
    this.worldCamera = undefined;
    this.constrain();
    this.draw();
  }

  setRegion(id: string | null): void {
    this.selected = this.regions.find(({ record }) => record.id === id);
    this.selectedPlace = undefined;
    const placement = this.detail ? undefined : this.selected?.record.placement;
    if (placement) {
      const [x, y, width, height] = placement;
      const center: Point = [x + width / 2, y + height / 2];
      const [screenX, screenY] = this.toScreen(center);
      if (screenX < 32 || screenY < 32 || screenX > this.viewport[0] - 32 || screenY > this.viewport[1] - 32) {
        this.focus = center;
        this.constrain();
      }
    }
    this.draw();
  }

  zoomBy(factor: number): void {
    this.lastTap = undefined;
    const placement = this.detail ? undefined : this.selected?.record.placement;
    const anchor = placement
      ? this.toScreen([placement[0] + placement[2] / 2, placement[1] + placement[3] / 2])
      : [this.viewport[0] / 2, this.viewport[1] / 2] as const;
    this.zoomAt(anchor, factor);
  }

  focusRegion(point?: Point): void {
    const placement = this.detail ? undefined : this.selected?.record.placement;
    if (!placement) return;
    const [x, y, width, height] = placement;
    const fit = Math.min(this.viewport[0] / width, this.viewport[1] / height) * 0.75;
    const overview = this.pixelsPerUnit / this.scale;
    this.scale = Math.max(point ? this.scale : 1, Math.min(10, fit / overview));
    this.focus = point ?? [x + width / 2, y + height / 2];
    this.constrain();
    this.draw();
  }

  focusPlace(regionId: string, placeId: string): void {
    const key = `${regionId}/${placeId}`;
    const place = this.detail
      ? this.detail.locations.find(location => location.key === key)
      : this.locations.get(key);
    if (!place) return;
    this.selectedPlace = key;
    if (!this.detail) {
      this.focusRegion(place.point);
      return;
    }
    const overview = this.pixelsPerUnit / this.scale;
    this.scale = Math.min(24, Math.max(this.scale, 12 / (overview * CELL_PIXELS)));
    this.focus = place.point;
    this.constrain();
    this.draw();
  }

  reset(): void {
    this.scale = 1;
    this.focus = [this.logicalSize[0] / 2, this.logicalSize[1] / 2];
    this.lastTap = undefined;
    this.hover = undefined;
    this.canvas.style.cursor = "grab";
    this.draw();
  }

  private get logicalSize(): Point {
    return this.detail ? [this.detail.background.width, this.detail.background.height] : this.worldSize;
  }

  private get pixelsPerUnit(): number {
    return Math.min(this.viewport[0] / this.logicalSize[0], this.viewport[1] / this.logicalSize[1]) * this.scale;
  }

  private toScreen([x, y]: Point): Point {
    const factor = this.pixelsPerUnit;
    return [
      (x - this.focus[0]) * factor + this.viewport[0] / 2,
      (y - this.focus[1]) * factor + this.viewport[1] / 2,
    ];
  }

  private toWorld([x, y]: Point): Point {
    const factor = this.pixelsPerUnit;
    return [
      this.focus[0] + (x - this.viewport[0] / 2) / factor,
      this.focus[1] + (y - this.viewport[1] / 2) / factor,
    ];
  }

  private constrain(): void {
    const [width, height] = this.logicalSize;
    const zoom = this.pixelsPerUnit;
    const limitX = Math.max(width * 0.08, (width - this.viewport[0] / zoom) / 2 + width * 0.06);
    const limitY = Math.max(height * 0.08, (height - this.viewport[1] / zoom) / 2 + height * 0.06);
    this.focus = [
      Math.min(width / 2 + limitX, Math.max(width / 2 - limitX, this.focus[0])),
      Math.min(height / 2 + limitY, Math.max(height / 2 - limitY, this.focus[1])),
    ];
  }

  private zoomAt(screen: Point, factor: number): void {
    const newScale = Math.max(1, Math.min(this.detail ? 24 : 10, this.scale * factor));
    if (newScale === this.scale) return;
    if (newScale === 1) {
      this.reset();
      return;
    }
    const [beforeX, beforeY] = this.toWorld(screen);
    this.scale = newScale;
    const [afterX, afterY] = this.toWorld(screen);
    this.focus = [this.focus[0] + beforeX - afterX, this.focus[1] + beforeY - afterY];
    this.constrain();
    this.draw();
  }

  private drawLinks(
    ctx: CanvasRenderingContext2D,
    links: Atlas["links"],
  ): void {
    ctx.save();
    for (const link of links) {
      const from = this.locations.get(link.from)?.point;
      const to = this.locations.get(link.to)?.point;
      if (!from || !to) continue;
      const bridge = new Path2D();
      bridge.moveTo(...from);
      bridge.lineTo(...to);
      ctx.setLineDash([]);
      stroke(ctx, bridge, "#374b3e", 2.25);
      ctx.setLineDash([1.7, 1]);
      stroke(ctx, bridge, "#f3c377", 1.25);
    }
    ctx.restore();
  }

  private draw = (): void => {
    const { width, height } = this.canvas.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    this.viewport = [width, height];
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const bufferWidth = Math.round(width * dpr);
    const bufferHeight = Math.round(height * dpr);
    if (this.canvas.width !== bufferWidth) this.canvas.width = bufferWidth;
    if (this.canvas.height !== bufferHeight) this.canvas.height = bufferHeight;
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(bufferWidth / width, bufferHeight / height);
    ctx.fillStyle = WATER;
    ctx.fillRect(0, 0, width, height);
    this.placeLabels.clear();

    const origin = this.toScreen([0, 0]);
    const zoom = this.pixelsPerUnit;
    if (this.detail) {
      const { background, locations } = this.detail;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(background, ...origin, background.width * zoom, background.height * zoom);
      this.drawCellGrid(ctx);
      for (const place of locations) this.drawPlace(ctx, place, 3);
      this.drawLocationLabels(ctx, locations, []);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.translate(...origin);
    ctx.scale(zoom, zoom);
    ctx.imageSmoothingEnabled = zoom * dpr < BACKING_SCALE;
    ctx.drawImage(this.background, 0, 0, ...this.logicalSize);
    if (this.hover && this.hover !== this.selected) stroke(ctx, this.hover.path, "#d4cfab", 2 / zoom);
    if (this.selected) {
      stroke(ctx, this.selected.path, "#23494a", 5 / zoom);
      stroke(ctx, this.selected.path, "#f4cd81", 2.5 / zoom);
    }
    ctx.restore();

    for (const region of this.regions) {
      const markerSize = (region === this.selected ? 3.2 : 2.35) * Math.max(0.8, Math.min(zoom, 1.25));
      for (const place of region.locations) this.drawPlace(ctx, place, markerSize);
    }
    this.drawRegionLabels(ctx);
    if (this.selected) this.drawLocationLabels(ctx, this.selected.locations, [...this.labels.values()]);
    ctx.restore();
  };

  private drawPlace(ctx: CanvasRenderingContext2D, place: PlottedLocation, size: number): void {
    const screen = this.toScreen(place.point);
    drawMarker(ctx, screen, size, place.record.kind);
    if (place.key === this.selectedPlace) {
      ctx.beginPath();
      ctx.arc(...screen, size + 4, 0, 2 * Math.PI);
      ctx.strokeStyle = "#f4cd81";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  private drawCellGrid(ctx: CanvasRenderingContext2D): void {
    if (this.pixelsPerUnit * CELL_PIXELS < 12) return;
    const [width, height] = this.logicalSize;
    const [left, top] = this.toWorld([0, 0]);
    const [right, bottom] = this.toWorld(this.viewport);
    const [startX, startY] = this.toScreen([Math.max(0, left), Math.max(0, top)]);
    const [endX, endY] = this.toScreen([Math.min(width, right), Math.min(height, bottom)]);
    if (startX >= endX || startY >= endY) return;
    ctx.beginPath();
    for (let x = Math.max(0, Math.ceil(left / CELL_PIXELS) * CELL_PIXELS); x <= Math.min(width, right); x += CELL_PIXELS) {
      const [screenX] = this.toScreen([x, 0]);
      ctx.moveTo(screenX, startY);
      ctx.lineTo(screenX, endY);
    }
    for (let y = Math.max(0, Math.ceil(top / CELL_PIXELS) * CELL_PIXELS); y <= Math.min(height, bottom); y += CELL_PIXELS) {
      const [, screenY] = this.toScreen([0, y]);
      ctx.moveTo(startX, screenY);
      ctx.lineTo(endX, screenY);
    }
    ctx.strokeStyle = '#152c2d28';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  private drawRegionLabels(ctx: CanvasRenderingContext2D): void {
    const [viewWidth] = this.viewport;
    const textSize = Math.max(12, Math.min(19, viewWidth / 46));
    const subSize = Math.max(7, Math.min(10, viewWidth / 79));
    this.labels.clear();
    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    for (const region of this.regions) {
      const [x, y] = this.toScreen(region.label);
      const isSelected = region === this.selected;
      ctx.font = `750 ${textSize}px ${SANS}`;
      const nameWidth = ctx.measureText(region.record.name).width;
      ctx.lineJoin = "round";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#24494a";
      ctx.strokeText(region.record.name, x, y);
      ctx.fillStyle = isSelected ? "#ffdb88" : "#f2e6be";
      ctx.fillText(region.record.name, x, y);
      ctx.font = `600 ${subSize}px ${MONO}`;
      const english = region.record.en.toUpperCase();
      const englishWidth = ctx.measureText(english).width;
      ctx.strokeText(english, x, y + textSize + 4);
      ctx.fillStyle = isSelected ? "#f3cc87" : "#b7c5ac";
      ctx.fillText(english, x, y + textSize + 4);
      const width = Math.max(nameWidth, englishWidth) + 14;
      this.labels.set(region, { x: x - width / 2, y: y - 4, width, height: textSize + subSize + 13 });
    }
  }

  private drawLocationLabels(ctx: CanvasRenderingContext2D, locations: readonly PlottedLocation[], occupied: Bounds[]): void {
    const [viewWidth, viewHeight] = this.viewport;
    for (const { point } of locations) {
      const [x, y] = this.toScreen(point);
      occupied.push({ x: x - 6, y: y - 6, width: 12, height: 12 });
    }
    const textSize = Math.max(10, Math.min(13, viewWidth / 65));
    const height = textSize + 5;
    ctx.font = `600 ${textSize}px ${SANS}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    for (const place of locations) {
      const { record, point } = place;
      const [x, y] = this.toScreen(point);
      const name = record.kind === "route" ? record.name.split(/[（(]/)[0] : record.name;
      const width = Math.ceil(ctx.measureText(name).width) + 9;
      const positions = [
        { x: x + 7, y: y - height / 2, width, height },
        { x: x - width - 7, y: y - height / 2, width, height },
        { x: x - width / 2, y: y - height - 7, width, height },
        { x: x - width / 2, y: y + 7, width, height },
      ];
      const bounds = positions.find(box => (
        box.x >= 3 && box.x + width <= viewWidth - 3 && box.y >= 3 && box.y + height <= viewHeight - 3
        && !occupied.some(avoid => intersects(box, avoid))
      ));
      if (!bounds) continue;
      occupied.push(bounds);
      this.placeLabels.set(place, bounds);
      ctx.fillStyle = "#294d4b";
      ctx.fillRect(bounds.x, bounds.y, width, height);
      ctx.strokeStyle = "#acc0a0";
      ctx.lineWidth = 1;
      ctx.strokeRect(bounds.x + 0.5, bounds.y + 0.5, width - 1, height - 1);
      ctx.fillStyle = "#f6e9c3";
      ctx.fillText(name, bounds.x + 4, bounds.y + height / 2);
    }
  }

  private eventPoint(event: MouseEvent): Point {
    const bounds = this.canvas.getBoundingClientRect();
    return [event.clientX - bounds.left, event.clientY - bounds.top];
  }

  private regionAt(screen: Point): PlottedRegion | undefined {
    if (this.detail) return;
    const [x, y] = this.toWorld(screen);
    return this.regions.find(region => containsPoint(this.labels.get(region), screen))
      ?? this.regions.find(region => this.ctx.isPointInPath(region.path, x, y));
  }

  private placeAt(screen: Point): PlottedLocation | undefined {
    const places = this.detail?.locations ?? this.selected?.locations ?? [];
    const label = places.find(place => containsPoint(this.placeLabels.get(place), screen));
    if (label) return label;
    let nearest: PlottedLocation | undefined;
    let distance = 8;
    for (const place of places) {
      const [x, y] = this.toScreen(place.point);
      const offset = Math.hypot(screen[0] - x, screen[1] - y);
      if (offset < distance) {
        distance = offset;
        nearest = place;
      }
    }
    return nearest;
  }

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.lastTap = undefined;
    const magnitude = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.viewport[1] : 1;
    this.zoomAt(this.eventPoint(event), Math.exp(-event.deltaY * magnitude * 0.0015));
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || this.drag) return;
    this.canvas.focus({ preventScroll: true });
    this.drag = { id: event.pointerId, screen: this.eventPoint(event), focus: this.focus, moved: false };
    this.canvas.setPointerCapture(event.pointerId);
  };

  private onPointerMove = (event: PointerEvent): void => {
    const screen = this.eventPoint(event);
    if (this.drag?.id === event.pointerId) {
      const dx = screen[0] - this.drag.screen[0];
      const dy = screen[1] - this.drag.screen[1];
      if (!this.drag.moved && Math.hypot(dx, dy) < (event.pointerType === "touch" ? 10 : 4)) return;
      this.drag.moved = true;
      this.lastTap = undefined;
      this.hover = undefined;
      this.canvas.style.cursor = "grabbing";
      const factor = this.pixelsPerUnit;
      this.focus = [this.drag.focus[0] - dx / factor, this.drag.focus[1] - dy / factor];
      this.constrain();
      this.draw();
      return;
    }
    if (this.drag || event.pointerType === "touch") return;
    this.updateHover(this.regionAt(screen), Boolean(this.placeAt(screen)));
  };

  private onPointerUp = (event: PointerEvent): void => {
    if (this.drag?.id !== event.pointerId) return;
    const screen = this.eventPoint(event);
    const click = !this.drag.moved;
    this.endDrag(event);
    const region = this.regionAt(screen);
    const place = this.placeAt(screen);
    if (event.pointerType !== "touch") this.updateHover(region, Boolean(place));
    if (!click) return;

    const previous = this.lastTap;
    const time = event.timeStamp;
    const pointer = event.pointerType;
    this.lastTap = undefined;
    // The first tap moves the camera. Use its hit target for a second tap at the same screen point.
    if (previous && previous.pointer === pointer && time - previous.time <= 500
      && Math.hypot(previous.screen[0] - screen[0], previous.screen[1] - screen[1]) <= (pointer === "touch" ? 18 : 6)) {
      this.selectTarget(previous.target, true);
      return;
    }

    const [regionId, placeId] = place ? place.key.split("/") : [region?.record.id];
    if (!regionId) return;
    const target = { regionId, placeId };
    this.selectTarget(target, false);
    this.lastTap = { target, screen, time, pointer };
  };

  private endDrag = (event: PointerEvent): void => {
    if (this.drag?.id !== event.pointerId) return;
    this.drag = undefined;
    this.canvas.style.cursor = this.hover ? "pointer" : "grab";
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
  };

  private onPointerLeave = (): void => {
    if (!this.drag) this.updateHover(undefined);
  };

  private updateHover(region: PlottedRegion | undefined, overPlace = false): void {
    this.canvas.style.cursor = region || overPlace ? "pointer" : "grab";
    if (this.hover === region) return;
    this.hover = region;
    this.draw();
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "+" || event.key === "=") this.zoomBy(1.25);
    else if (event.key === "-") this.zoomBy(0.8);
    else if (event.key === "0") this.reset();
    else {
      const direction: Record<string, Point> = {
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
      };
      const step = direction[event.key];
      if (!step) return;
      this.lastTap = undefined;
      this.focus = [this.focus[0] + step[0] * 60 / this.pixelsPerUnit, this.focus[1] + step[1] * 60 / this.pixelsPerUnit];
      this.constrain();
      this.draw();
    }
    event.preventDefault();
  };
}
