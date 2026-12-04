import { CELL_PIXELS, renderTileScene, type TileScene } from './scene.js';
import { RegionalTerrain } from './regional-terrain.js';
import { createRegionalPainter, regionalRouteWidth, sheetPoint, type RegionalSheet } from './regional.js';
import { fieldViewScale, interpolateCamera, MapGestures, OverviewZoom, zoomCamera, type Camera, type Point } from './map-gestures.js';
import { prepareWorldSheet, type WorldSheetData } from './world-sheets.js';
import type { EventSource, FeatureRef } from './atlas-types.js';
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
  record: Pick<AtlasLocation, "name" | "en" | "kind">;
  point: Point;
  layers?: readonly string[];
}

interface DetailMap {
  size: Point;
  locations: PlottedLocation[];
  paint: (ctx: CanvasRenderingContext2D, origin: Point, zoom: number, viewport: Point) => void;
  close?: () => void;
  regional?: boolean;
}

export interface AtlasSelection {
  regionId: string;
  placeId?: string;
}

export type MapTarget = AtlasSelection | FeatureRef;
type RenderHooks = {
  draw?(ctx: CanvasRenderingContext2D): void;
  hit?(point: Point): FeatureRef | undefined;
  frame?(moving: boolean, source: EventSource): void;
  error?(error: unknown, source: EventSource): void;
  show?(layer: string): boolean;
  worldSheets?: readonly WorldSheetData[];
};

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
const MAX_BACKGROUND_EDGE = 4096;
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
  ctx.strokeStyle = "#34585a";
  for (let x = 32; x < width; x += 96) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 22);
    ctx.lineTo(x + 0.5, height - 22);
    ctx.stroke();
  }

  for (let y = 32; y < height; y += 96) {
    ctx.beginPath();
    ctx.moveTo(22, y + 0.5);
    ctx.lineTo(width - 22, y + 0.5);
    ctx.stroke();
  }

  const random = makeRandom(width, height);
  for (let y = 49; y < height - 23; y += 23) {
    for (let x = 42; x < width - 29; x += 29) {
      if (random() < 0.68) continue;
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
  private readonly backingScale: number;
  private readonly worldSize: Point;
  private readonly links: Atlas['links'];
  private readonly worldSheets: (ReturnType<typeof prepareWorldSheet> & { locations: PlottedLocation[] })[];
  private readonly detailedRegions: ReadonlySet<string>;
  private readonly smallestWorldCell: number;
  private readonly locations = new Map<string, PlottedLocation>();
  private detail: DetailMap | undefined;
  private cachedScene: { scene: TileScene; detail: DetailMap } | undefined;
  private cachedSheet: { sheet: RegionalSheet; detail: DetailMap } | undefined;
  private worldCamera: Camera | undefined;
  private readonly regions: PlottedRegion[] = [];
  private readonly selectTarget: (target: MapTarget, open: boolean, point: Point) => void;
  private readonly overview: (source: EventSource) => void;
  private readonly hooks: RenderHooks;
  private readonly lifecycle = new AbortController();
  private readonly observer: ResizeObserver;
  private source: EventSource = 'api';
  private readonly gestures = new MapGestures<MapTarget>();
  private readonly zoomOut = new OverviewZoom();
  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  private transition: { from: Camera; to: Camera; start: number } | undefined;
  private pendingFrame: number | undefined;
  private selected: PlottedRegion | undefined;
  private selectedPlace: string | undefined;
  private hover: PlottedRegion | undefined;
  private scale = 1;
  private viewport: Point = [1, 1];
  private focus: Point;
  private labels = new Map<PlottedRegion, Bounds>();
  private placeLabels = new Map<PlottedLocation, Bounds>();

  constructor(
    canvas: HTMLCanvasElement, atlas: Atlas, terrain: Terrain, geometry: Geometry,
    selectTarget: (target: MapTarget, open: boolean, point: Point) => void, overview: (source: EventSource) => void, hooks: RenderHooks = {},
  ) {
    const context = canvas.getContext("2d");
    const background = document.createElement("canvas");
    const underlay = background.getContext("2d");
    if (!context || !underlay) throw new Error("Canvas 2D is unavailable");

    this.canvas = canvas;
    this.ctx = context;
    this.background = background;
    this.worldSize = atlas.logical_size;
    const worldSheets = (hooks.worldSheets ?? []).map(data => prepareWorldSheet(data, atlas.regions, layer => this.shows(layer)));
    const detailedRegions = new Set(worldSheets.flatMap(({ sheet }) => [...sheet.regions]));
    this.detailedRegions = detailedRegions;
    this.smallestWorldCell = Math.min(...worldSheets.map(sheet => sheet.cell));
    this.links = atlas.links.filter(({ from, to }) => !worldSheets.some(({ sheet }) =>
      sheet.regions.includes(from.split('/')[0]) && sheet.regions.includes(to.split('/')[0])));
    this.worldSheets = worldSheets.map(world => ({
      ...world,
      locations: this.regionalLocations(world.sheet, ([x, y]) => world.project([x + 0.5, y + 0.5])),
    }));
    this.selectTarget = selectTarget;
    this.overview = overview;
    this.hooks = hooks;
    const [width, height] = this.logicalSize;
    this.focus = [width / 2, height / 2];
    const scale = Math.min(this.worldSheets.length ? 0.875 : BACKING_SCALE, MAX_BACKGROUND_EDGE / Math.max(width, height));
    background.width = Math.max(1, Math.floor(width * scale));
    background.height = Math.max(1, Math.floor(height * scale));
    this.backingScale = Math.min(background.width / width, background.height / height);
    underlay.scale(background.width / width, background.height / height);
    drawOcean(underlay, width, height);
    drawCompass(underlay, [width * 0.55, height * 0.275]);

    const terrainLayers: { region: PlottedRegion; shape: RegionTerrain; placement: Placement }[] = [];
    for (const region of atlas.regions) {
      const shape = terrain[region.id];
      const placement = region.placement;
      if (!placement || !shape) continue;
      const path = new Path2D();
      if (!detailedRegions.has(region.id)) for (const polygon of shape.polygons) {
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
      if (!detailedRegions.has(region.id)) terrainLayers.push({ region: plotted, shape, placement });
      for (const location of plotted.locations) {
        this.locations.set(location.key, location);
      }
    }
    for (const [index, coast] of [...COAST, "#c7bc8d"].entries()) {
      for (const { path } of this.regions) stroke(underlay, path, coast, [11, 7, 4, 1.5][index]);
    }
    for (const { region, shape, placement } of terrainLayers) drawLand(underlay, region, shape, placement, geometry);
    for (const ridge of atlas.ridges ?? []) {
      if (!worldSheets.some(({ sheet }) => ridge.regions.every(id => sheet.regions.includes(id)))) drawRidge(underlay, ridge, geometry);
    }
    for (const world of this.worldSheets) {
      for (const place of world.locations) this.locations.set(place.key, place);
      for (const { id, overview } of world.sheet.places) {
        const place = this.locations.get(id);
        if (overview && place) this.locations.set(overview, place);
      }
    }

    const { signal } = this.lifecycle;
    canvas.addEventListener("wheel", this.onWheel, { passive: false, signal });
    canvas.addEventListener("pointerdown", this.onPointerDown, { signal });
    canvas.addEventListener("pointermove", this.onPointerMove, { signal });
    canvas.addEventListener("pointerup", this.onPointerUp, { signal });
    canvas.addEventListener("pointercancel", this.onPointerCancel, { signal });
    canvas.addEventListener("lostpointercapture", this.onPointerCancel, { signal });
    canvas.addEventListener("pointerleave", this.onPointerLeave, { signal });
    canvas.addEventListener("keydown", this.onKeyDown, { signal });
    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(canvas);
    window.addEventListener("resize", this.resize, { signal });
    this.resize();
  }

  destroy(): void {
    this.lifecycle.abort();
    this.observer.disconnect();
    if (this.pendingFrame !== undefined) cancelAnimationFrame(this.pendingFrame);
    this.detail?.close?.();
    this.cachedSheet?.detail.close?.();
    this.cachedSheet = undefined;
    this.cachedScene = undefined;
    this.detail = undefined;
    this.background.width = this.background.height = 0;
  }

  get viewSize(): Point { return [...this.logicalSize]; }
  get viewportSize(): Point { return [...this.viewport]; }
  get fitScale(): number { return this.fit; }
  get maxCameraScale(): number {
    if (this.detail) return fieldViewScale(this.viewport, this.fit, CELL_PIXELS);
    return this.worldSheets.length ? fieldViewScale(this.viewport, this.fit, this.smallestWorldCell) : 10;
  }
  get mapCamera(): Camera { return { focus: [...this.focus], scale: this.scale }; }
  get cellScale(): number { return this.detail ? CELL_PIXELS : 1; }

  updateCamera(camera: Camera, animate: boolean, source: EventSource): void {
    this.source = source;
    this.interrupt();
    this.moveTo(camera, animate);
  }

  redraw(): void { this.requestDraw(); }

  featurePoint(id: string): Point | undefined {
    if (this.detail) return this.detail.locations.find(place => place.key === id && this.placeVisible(place))?.point;
    const place = this.locations.get(id);
    if (place) return this.placeVisible(place) ? place.point : undefined;
    return this.regions.find(region => region.record.id === id)?.label;
  }

  markFeature(id: string | null): void {
    const region = id?.split('/')[0];
    this.selected = this.regions.find(({ record }) => record.id === region);
    this.selectedPlace = id?.includes('/') ? id : undefined;
    this.requestDraw();
  }

  openScene(scene: TileScene, features: ReadonlyMap<string, PlottedLocation['record']> = new Map()): void {
    if (this.cachedScene?.scene !== scene) {
      const show = (layer: string) => this.shows(layer);
      let background: HTMLCanvasElement | undefined;
      let mask = '';
      const locations = scene.places.flatMap(({ location, cell: [x, y] }) => {
        const record = features.get(location) ?? this.locations.get(location)?.record;
        if (!record) return [];
        const point: Point = [(x + 0.5) * CELL_PIXELS, (y + 0.5) * CELL_PIXELS];
        return [{ key: location, record, point }];
      });
      this.cachedScene = { scene, detail: {
        size: [scene.size[0] * CELL_PIXELS, scene.size[1] * CELL_PIXELS],
        locations,
        paint: (ctx, origin, zoom) => {
          const nextMask = ['terrain', 'routes', ...scene.routes.map(route => 'route:' + route.kind)].map(show).join();
          if (!background || mask !== nextMask) {
            background = renderTileScene(scene, show);
            mask = nextMask;
          }
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(background, ...origin, background.width * zoom, background.height * zoom);
        },
      } };
    }
    this.openDetail(this.cachedScene.detail);
  }

  private regionalLocations(sheet: RegionalSheet, projectCell = sheetPoint): PlottedLocation[] {
    const anchors = new Map(sheet.places.map(place => [place.id, place.cell]));
    const modes = new Map<string, Set<string>>();
    for (const segment of sheet.segments) {
      const anchor = anchors.get(segment.feature);
      if (!anchor) continue;
      const [x, y] = anchor;
      const atLabel = segment.points.slice(1).some(([endX, endY], index) => {
        const [startX, startY] = segment.points[index];
        return x >= Math.min(startX, endX) && x <= Math.max(startX, endX)
          && y >= Math.min(startY, endY) && y <= Math.max(startY, endY);
      });
      if (atLabel) {
        const layers = modes.get(segment.feature) ?? new Set<string>();
        modes.set(segment.feature, layers.add('route:' + segment.mode));
      }
    }
    return sheet.places.map(place => ({
      key: place.id,
      record: { ...place, kind: place.kind === "settlement" ? "town" : place.kind },
      point: projectCell(place.cell),
      layers: modes.has(place.id) ? [...modes.get(place.id)!]
        : sheet.dive_points?.some(([x, y]) => x === place.cell[0] && y === place.cell[1]) && place.kind === 'connector'
          ? ['route:dive'] : undefined,
    }));
  }

  openRegional(sheet: RegionalSheet, chunkBase: string): void {
    if (this.cachedSheet?.sheet !== sheet) {
      const locations = this.regionalLocations(sheet);
      const tiles = new RegionalTerrain(sheet.size, sheet.chunk_size, chunkBase, () => this.requestDraw(),
        error => this.hooks.error?.(error, this.source));
      this.cachedSheet = { sheet, detail: {
        size: [sheet.size[0] * CELL_PIXELS, sheet.size[1] * CELL_PIXELS],
        locations,
        paint: createRegionalPainter(sheet, tiles, layer => this.shows(layer)),
        close: () => tiles.close(),
        regional: true,
      } };
    }
    this.openDetail(this.cachedSheet.detail);
  }

  private openDetail(detail: DetailMap): void {
    this.worldCamera ??= this.camera;
    this.detail?.close?.();
    this.detail = detail;
    this.selectedPlace = undefined;
    this.labels.clear();
    this.placeLabels.clear();
    this.reset(false);
  }

  closeScene(): void {
    if (!this.worldCamera) return;
    this.detail?.close?.();
    this.detail = undefined;
    this.placeLabels.clear();
    this.gestures.clearTap();
    this.zoomOut.reset();
    this.transition = undefined;
    ({ focus: this.focus, scale: this.scale } = this.worldCamera);
    this.worldCamera = undefined;
    this.constrain();
    this.requestDraw();
  }

  setRegion(id: string | null): void {
    const selected = this.regions.find(({ record }) => record.id === id);
    if (selected === this.selected && !this.selectedPlace) return;
    this.selected = selected;
    this.selectedPlace = undefined;
    this.requestDraw();
  }

  zoomBy(factor: number): void {
    this.interrupt();
    const anchor: Point = [this.viewport[0] / 2, this.viewport[1] / 2];
    this.zoomAt(anchor, anchor, factor, performance.now());
  }

  focusWorldSheet(id: string): boolean {
    const sheet = this.worldSheets.find(sheet => sheet.id === id);
    if (!sheet || this.detail) return false;
    const [x, y] = sheet.origin;
    const width = sheet.end[0] - x;
    const height = sheet.end[1] - y;
    const scale = Math.min(this.viewport[0] / width, this.viewport[1] / height) * 0.92 / this.fit;
    this.moveTo({ focus: [x + width / 2, y + height / 2], scale });
    return true;
  }

  focusedWorldRoads(): string | undefined {
    if (this.detail) return;
    const [x, y] = this.focus;
    return this.worldSheets.find(sheet => sheet.routeOpacity(this.scale) > 0
      && x >= sheet.origin[0] && x <= sheet.end[0] && y >= sheet.origin[1] && y <= sheet.end[1])?.id;
  }

  worldDetailVisible(id: string): boolean {
    return this.worldSheets.some(sheet => sheet.sheet.regions.includes(id) && sheet.cell * this.pixelsPerUnit >= 8);
  }

  focusRegion(point?: Point, closer = false): void {
    const placement = this.detail ? undefined : this.selected?.record.placement;
    if (!placement) return;
    const [x, y, width, height] = placement;
    const fit = Math.min(this.viewport[0] / width, this.viewport[1] / height) * 0.75 / this.fit;
    const fitted = Math.max(point ? this.scale : 1, fit);
    const currentTarget = this.transition?.to.scale ?? this.scale;
    const scale = closer ? Math.max(fitted, currentTarget) * 1.65 : fitted;
    this.moveTo({ focus: point ?? [x + width / 2, y + height / 2], scale: Math.min(this.maxCameraScale, scale) });
  }

  focusPlace(regionId: string, placeId: string, closer = false): void {
    const key = `${regionId}/${placeId}`;
    const place = this.detail
      ? this.detail.locations.find(location => location.key === key)
      : this.locations.get(key);
    if (!place) return;
    this.selectedPlace = key;
    if (!this.detail) {
      this.focusRegion(place.point, closer);
      return;
    }
    const minimum = this.detail.regional ? 2.8 : 12 / (this.fit * CELL_PIXELS);
    const scale = Math.max(this.scale, minimum);
    const currentTarget = this.transition?.to.scale ?? this.scale;
    this.moveTo({
      focus: place.point,
      scale: closer ? Math.max(scale, currentTarget) * 1.65 : scale,
    });
  }

  reset(animate = true): void {
    this.interrupt();
    this.gestures.suspend();
    this.zoomOut.reset();
    this.hover = undefined;
    this.canvas.style.cursor = "grab";
    this.moveTo({ focus: [this.logicalSize[0] / 2, this.logicalSize[1] / 2], scale: 1 }, animate);
  }

  private get camera(): Camera {
    return { focus: this.focus, scale: this.scale };
  }

  private interrupt(): void {
    this.gestures.clearTap();
    this.transition = undefined;
  }

  private moveTo(camera: Camera, animate = true): void {
    const to = this.constrained(camera);
    if (animate && !this.reducedMotion.matches && (
      Math.hypot(to.focus[0] - this.focus[0], to.focus[1] - this.focus[1]) > 0.1
      || Math.abs(to.scale - this.scale) > 0.001
    )) {
      this.transition = { from: this.camera, to, start: performance.now() };
    } else {
      this.transition = undefined;
      ({ focus: this.focus, scale: this.scale } = to);
    }
    this.requestDraw();
  }

  private get logicalSize(): Point {
    return this.detail?.size ?? this.worldSize;
  }

  private get fit(): number {
    return Math.min(this.viewport[0] / this.logicalSize[0], this.viewport[1] / this.logicalSize[1]);
  }

  private get pixelsPerUnit(): number {
    return this.fit * this.scale;
  }

  private shows(id: string): boolean {
    return this.hooks.show?.(id) ?? true;
  }

  renderedBaseFeatures(point: Point): string[] {
    const result = new Set<string>();
    const place = this.placeAt(point);
    if (place) result.add(place.key);
    const sheet = this.detail?.regional ? this.cachedSheet?.sheet : undefined;
    if (sheet) this.hitRoutes(sheet, point, sheetPoint, CELL_PIXELS * this.pixelsPerUnit, result);
    if (!this.detail) for (const world of this.worldSheets) {
      if (world.routeOpacity(this.scale) < 0.5) continue;
      const [x, y] = this.toWorld(point);
      const margin = 8 / this.pixelsPerUnit + world.cell;
      if (x < world.origin[0] - margin || y < world.origin[1] - margin
        || x > world.end[0] + margin || y > world.end[1] + margin) continue;
      this.hitRoutes(world.sheet, point, ([u, v]) => world.project([u + 0.5, v + 0.5]),
        world.cell * this.pixelsPerUnit, result);
    }
    const region = this.regionAt(point);
    if (region) result.add(region.record.id);
    return [...result];
  }

  private hitRoutes(sheet: RegionalSheet, point: Point, project: (cell: Point) => Point,
    cellPixels: number, result: Set<string>): void {
    if (!this.shows('routes')) return;
    for (const segment of sheet.segments) {
      if (!this.shows('route:' + segment.mode)) continue;
      const tolerance = Math.max(4, regionalRouteWidth(segment.mode, cellPixels) / 2 + 1);
      for (let i = 1; i < segment.points.length; i++) {
        const [x1, y1] = this.toScreen(project(segment.points[i - 1]));
        const [x2, y2] = this.toScreen(project(segment.points[i]));
        if (point[0] >= Math.min(x1, x2) - tolerance && point[0] <= Math.max(x1, x2) + tolerance
          && point[1] >= Math.min(y1, y2) - tolerance && point[1] <= Math.max(y1, y2) + tolerance) {
          result.add(segment.feature);
          break;
        }
      }
    }
  }

  toScreen([x, y]: Point): Point {
    const factor = this.pixelsPerUnit;
    return [
      (x - this.focus[0]) * factor + this.viewport[0] / 2,
      (y - this.focus[1]) * factor + this.viewport[1] / 2,
    ];
  }

  toWorld([x, y]: Point): Point {
    const factor = this.pixelsPerUnit;
    return [
      this.focus[0] + (x - this.viewport[0] / 2) / factor,
      this.focus[1] + (y - this.viewport[1] / 2) / factor,
    ];
  }

  private constrained({ focus, scale: requested }: Camera): Camera {
    const scale = Math.min(this.maxCameraScale, Math.max(1, requested));
    const [width, height] = this.logicalSize;
    const zoom = this.fit * scale;
    const limitX = Math.max(width * 0.08, (width - this.viewport[0] / zoom) / 2 + width * 0.06);
    const limitY = Math.max(height * 0.08, (height - this.viewport[1] / zoom) / 2 + height * 0.06);
    return {
      focus: [
        Math.min(width / 2 + limitX, Math.max(width / 2 - limitX, focus[0])),
        Math.min(height / 2 + limitY, Math.max(height / 2 - limitY, focus[1])),
      ],
      scale,
    };
  }

  private constrain(): void {
    ({ focus: this.focus, scale: this.scale } = this.constrained(this.camera));
  }

  private zoomAt(before: Point, after: Point, factor: number, time: number): void {
    const requested = this.scale * factor;
    if (factor !== 1 && this.zoomOut.update(requested, time)) {
      this.overview(this.source);
      return;
    }
    const scale = Math.max(1, Math.min(this.maxCameraScale, requested));
    if (scale === this.scale && before[0] === after[0] && before[1] === after[1]) return;
    this.moveTo(zoomCamera(this.camera, this.viewport, this.fit, before, after, scale), false);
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

  private resize = (): void => {
    const { width, height } = this.canvas.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    this.viewport = [width, height];
    this.constrain();
    this.requestDraw();
  };

  private requestDraw(): void {
    if (this.lifecycle.signal.aborted) return;
    this.pendingFrame ??= requestAnimationFrame(this.renderFrame);
  }

  private renderFrame = (time: number): void => {
    this.pendingFrame = undefined;
    if (this.lifecycle.signal.aborted) return;
    if (this.transition) {
      const { from, to, start } = this.transition;
      const progress = (time - start) / 240;
      ({ focus: this.focus, scale: this.scale } = this.constrained(interpolateCamera(from, to, progress)));
      if (progress < 1) this.requestDraw();
      else this.transition = undefined;
    }
    this.draw();
    this.hooks.frame?.(Boolean(this.transition) || this.gestures.dragging, this.source);
  };

  private draw(): void {
    const [width, height] = this.viewport;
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
      const { locations, paint, regional } = this.detail;
      paint(ctx, origin, zoom, this.viewport);
      if (this.shows('terrain')) this.drawCellGrid(ctx);
      const shown = locations.filter(place => this.placeVisible(place)
        && (!regional || this.scale >= 1.75 || place.record.kind === 'town' || place.key === this.selectedPlace));
      if (this.shows('places')) {
        for (const place of shown) this.drawPlace(ctx, place, 3);
        this.drawLocationLabels(ctx, shown, []);
      }
      this.hooks.draw?.(ctx);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.translate(...origin);
    ctx.scale(zoom, zoom);
    ctx.imageSmoothingEnabled = zoom * dpr < this.backingScale;
    if (this.shows('terrain')) ctx.drawImage(this.background, 0, 0, ...this.logicalSize);
    ctx.restore();

    const visible = this.worldSheets.filter(sheet => {
      const [left, top] = this.toScreen(sheet.origin);
      const [right, bottom] = this.toScreen(sheet.end);
      return left < width && top < height && right > 0 && bottom > 0;
    });
    for (const sheet of visible) {
      sheet.paint(ctx, this.toScreen(sheet.origin), zoom, this.viewport, sheet.routeOpacity(this.scale));
      if (this.shows('terrain')) this.drawCellGrid(ctx, sheet.origin, sheet.end, sheet.cell);
    }

    ctx.save();
    ctx.translate(...origin);
    ctx.scale(zoom, zoom);
    if (this.shows('routes')) this.drawLinks(ctx, this.links.filter(link => this.shows('route:' + link.kind)));
    if (this.shows('terrain') && this.hover && this.hover !== this.selected) stroke(ctx, this.hover.path, "#d4cfab", 2 / zoom);
    if (this.shows('terrain') && this.selected) {
      stroke(ctx, this.selected.path, "#23494a", 5 / zoom);
      stroke(ctx, this.selected.path, "#f4cd81", 2.5 / zoom);
    }
    ctx.restore();

    if (this.shows('places')) {
      for (const region of this.regions) {
        if (this.detailedRegions.has(region.record.id)) continue;
        const markerSize = (region === this.selected ? 3.2 : 2.35) * Math.max(0.8, Math.min(zoom, 1.25));
        for (const place of region.locations) this.drawPlace(ctx, place, markerSize);
      }
      this.drawRegionLabels(ctx);
      const labels = [...this.labels.values()];
      for (const sheet of visible) {
        const places = this.visibleWorldPlaces(sheet);
        for (const place of places) this.drawPlace(ctx, place, 3);
        if (sheet.routeOpacity(this.scale) > 0.28) this.drawLocationLabels(ctx, places, labels);
      }
      if (this.selected && !this.detailedRegions.has(this.selected.record.id)) this.drawLocationLabels(ctx, this.selected.locations, labels);
    }
    this.hooks.draw?.(ctx);
    ctx.restore();
  }

  private drawPlace(ctx: CanvasRenderingContext2D, place: PlottedLocation, size: number): void {
    const screen = this.toScreen(place.point);
    if (!this.visible(screen, 9)) return;
    drawMarker(ctx, screen, size, place.record.kind);
    if (place.key === this.selectedPlace) {
      ctx.beginPath();
      ctx.arc(...screen, size + 4, 0, 2 * Math.PI);
      ctx.strokeStyle = "#f4cd81";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  private drawCellGrid(ctx: CanvasRenderingContext2D,
    [x0, y0]: Point = [0, 0], [x1, y1]: Point = this.logicalSize, cell = CELL_PIXELS): void {
    if (this.pixelsPerUnit * cell < 12) return;
    const [left, top] = this.toWorld([0, 0]);
    const [right, bottom] = this.toWorld(this.viewport);
    const [startX, startY] = this.toScreen([Math.max(x0, left), Math.max(y0, top)]);
    const [endX, endY] = this.toScreen([Math.min(x1, right), Math.min(y1, bottom)]);
    if (startX >= endX || startY >= endY) return;
    ctx.beginPath();
    for (let i = Math.max(0, Math.ceil((left - x0) / cell)); x0 + i * cell <= Math.min(x1, right); i++) {
      const [x] = this.toScreen([x0 + i * cell, 0]);
      ctx.moveTo(x, startY);
      ctx.lineTo(x, endY);
    }
    for (let i = Math.max(0, Math.ceil((top - y0) / cell)); y0 + i * cell <= Math.min(y1, bottom); i++) {
      const [, y] = this.toScreen([0, y0 + i * cell]);
      ctx.moveTo(startX, y);
      ctx.lineTo(endX, y);
    }
    ctx.strokeStyle = "#14363838";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  private drawRegionLabels(ctx: CanvasRenderingContext2D): void {
    const [viewWidth, viewHeight] = this.viewport;
    const textSize = Math.max(12, Math.min(19, viewWidth / 46));
    this.labels.clear();
    ctx.font = `750 ${textSize}px ${SANS}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    const regions = this.selected
      ? [this.selected, ...this.regions.filter(region => region !== this.selected)]
      : this.regions;
    for (const region of regions) {
      const [x, y] = this.toScreen(region.label);
      const width = ctx.measureText(region.record.name).width + 12;
      const bounds = { x: x - width / 2, y: y - 3, width, height: textSize + 8 };
      if (bounds.x + width < 0 || bounds.x > viewWidth || y + textSize < 0 || y > viewHeight
        || [...this.labels.values()].some(label => intersects(bounds, label))) continue;
      ctx.lineJoin = "round";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#24494a";
      ctx.strokeText(region.record.name, x, y);
      ctx.fillStyle = region === this.selected ? "#ffdb88" : "#f2e6be";
      ctx.fillText(region.record.name, x, y);
      this.labels.set(region, bounds);
    }
  }

  private drawLocationLabels(ctx: CanvasRenderingContext2D, locations: readonly PlottedLocation[], occupied: Bounds[]): void {
    const [viewWidth, viewHeight] = this.viewport;
    const visible = locations.flatMap(place => {
      const screen = this.toScreen(place.point);
      if (!this.visible(screen, 8)) return [];
      const [x, y] = screen;
      occupied.push({ x: x - 6, y: y - 6, width: 12, height: 12 });
      return [{ place, screen }];
    });
    const textSize = Math.max(10, Math.min(13, viewWidth / 65));
    const height = textSize + 5;
    ctx.font = `600 ${textSize}px ${SANS}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    for (const { place, screen: [x, y] } of visible) {
      const { record } = place;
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

  private visible([x, y]: Point, margin: number): boolean {
    return x >= -margin && x <= this.viewport[0] + margin && y >= -margin && y <= this.viewport[1] + margin;
  }

  private eventPoint(event: MouseEvent): Point {
    const bounds = this.canvas.getBoundingClientRect();
    return [event.clientX - bounds.left, event.clientY - bounds.top];
  }

  private regionAt(screen: Point): PlottedRegion | undefined {
    if (this.detail) return;
    const [x, y] = this.toWorld(screen);
    const label = this.shows('places') ? this.regions.find(region => containsPoint(this.labels.get(region), screen)) : undefined;
    if (label || !this.shows('terrain')) return label;
    const sheet = this.worldSheets.find(item => x >= item.origin[0] && x <= item.end[0]
      && y >= item.origin[1] && y <= item.end[1] && this.ctx.isPointInPath(item.coast, x, y));
    return sheet ? this.regions.find(region => region.record.id === sheet.regionAt(x))
      : this.regions.find(region => this.ctx.isPointInPath(region.path, x, y));
  }

  private visibleWorldPlaces(sheet: AtlasMap['worldSheets'][number]): PlottedLocation[] {
    const pixels = sheet.cell * this.pixelsPerUnit;
    if (pixels < 0.2) return [];
    return sheet.locations.filter(place => this.placeVisible(place) && this.visible(this.toScreen(place.point), 8)
      && (pixels >= 1.25 || place.record.kind === 'town' || place.key === this.selectedPlace));
  }

  private placeVisible(place: PlottedLocation): boolean {
    return this.shows('places') && (!place.layers || (this.shows('routes') && place.layers.some(layer => this.shows(layer))));
  }

  private placeAt(screen: Point): PlottedLocation | undefined {
    if (!this.shows('places')) return;
    const selected = this.selected;
    const places = this.detail?.locations ?? [
      ...this.worldSheets.flatMap(sheet => this.visibleWorldPlaces(sheet)),
      ...(selected && this.detailedRegions.has(selected.record.id) ? [] : selected?.locations ?? []),
    ];
    const label = places.find(place => this.placeVisible(place) && containsPoint(this.placeLabels.get(place), screen));
    if (label) return label;
    let nearest: PlottedLocation | undefined;
    let distance = 8;
    for (const place of places) {
      if (!this.placeVisible(place)) continue;
      if (this.detail?.regional && this.scale < 1.75
        && place.record.kind !== "town" && place.key !== this.selectedPlace) continue;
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
    if (event.deltaY === 0) return;
    this.source = "pointer";
    const [width, height] = this.worldSize;
    const atOverview = !this.detail && !this.selected && this.scale === 1
      && this.focus[0] === width / 2 && this.focus[1] === height / 2;
    if (event.deltaY > 0 && !event.ctrlKey && atOverview) return;
    event.preventDefault();
    if (event.deltaY > 0 && this.transition?.to.scale === 1 && !this.detail) return;
    this.interrupt();
    const mode = event.deltaMode;
    const magnitude = mode === 1 ? 16 : mode === 2 ? this.viewport[1] : 1;
    const delta = Math.max(-160, Math.min(160, event.deltaY * magnitude));
    const screen = this.eventPoint(event);
    this.zoomAt(screen, screen, Math.exp(-delta * 0.0015), event.timeStamp);
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || !this.gestures.start(event.pointerId, this.eventPoint(event), event.pointerType)) return;
    this.source = "pointer";
    this.transition = undefined;
    this.zoomOut.reset();
    this.canvas.focus({ preventScroll: true });
    this.canvas.setPointerCapture(event.pointerId);
  };

  private onPointerMove = (event: PointerEvent): void => {
    const screen = this.eventPoint(event);
    const motion = this.gestures.move(event.pointerId, screen);
    if (motion) {
      this.hover = undefined;
      this.canvas.style.cursor = "grabbing";
      this.zoomAt(motion.before, motion.after, motion.factor, event.timeStamp);
      return;
    }
    if (!this.gestures.active && event.pointerType !== "touch") {
      this.updateHover(this.regionAt(screen), Boolean(this.hooks.hit?.(screen) ?? this.placeAt(screen)));
    }
  };

  private onPointerUp = (event: PointerEvent): void => {
    const screen = this.eventPoint(event);
    const tap = this.gestures.end(event.pointerId, screen, event.timeStamp, () => {
      const overlay = this.hooks.hit?.(screen);
      if (overlay) return overlay;
      const id = this.renderedBaseFeatures(screen)[0];
      const [regionId, placeId] = id?.split("/") ?? [];
      return regionId ? { regionId, placeId } : undefined;
    });
    this.finishPointer(event);
    this.requestDraw();

    if (tap?.target) {
      this.selectTarget(tap.target, tap.double, screen);
    } else if (tap?.double) {
      if (this.detail) {
        const scale = Math.min(this.maxCameraScale, this.scale * 1.65);
        this.moveTo(zoomCamera(this.camera, this.viewport, this.fit, screen, screen, scale));
      } else {
        this.overview("pointer");
      }
    }
    if (!this.gestures.active && event.pointerType !== "touch") {
      this.updateHover(this.regionAt(screen), Boolean(this.hooks.hit?.(screen) ?? this.placeAt(screen)));
    }
  };

  private onPointerCancel = (event: PointerEvent): void => {
    this.gestures.cancel(event.pointerId);
    this.finishPointer(event);
    this.requestDraw();
  };

  private finishPointer(event: PointerEvent): void {
    this.canvas.style.cursor = this.gestures.dragging ? "grabbing" : "grab";
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
  }

  private onPointerLeave = (): void => {
    if (!this.gestures.active) this.updateHover(undefined);
  };

  private updateHover(region: PlottedRegion | undefined, overPlace = false): void {
    this.canvas.style.cursor = region || overPlace ? "pointer" : "grab";
    if (this.hover === region) return;
    this.hover = region;
    this.requestDraw();
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    this.source = "keyboard";
    if (event.key === "+" || event.key === "=") this.zoomBy(1.25);
    else if (event.key === "-") this.zoomBy(0.8);
    else if (event.key === "0" || event.key === "Escape") this.overview("keyboard");
    else {
      const direction: Record<string, Point> = {
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
      };
      const step = direction[event.key];
      if (!step) return;
      this.interrupt();
      this.focus = [this.focus[0] + step[0] * 60 / this.pixelsPerUnit, this.focus[1] + step[1] * 60 / this.pixelsPerUnit];
      this.constrain();
      this.requestDraw();
    }
    event.preventDefault();
  };
}
