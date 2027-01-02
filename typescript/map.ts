import { regionLabel } from './region-label.js';
import { lightStrength, paintAtmosphere, paintBeacon, paintMoonlight } from './map-lighting.js';
import type { TimePeriod } from './time-of-day.js';
import type { TerrainEffectsOptions } from './terrain-effects.js';
import { MinimapRenderer } from './map-minimap.js';
import { cameraFit, constrainCamera, projectPoint, unprojectPoint } from './map-camera.js';
import { containsPoint, isTown, nearestPlace, type PlaceHit } from './map-hit-testing.js';
import { townBuildingOpacity, type CaveResolver, type TownExterior } from './town-buildings.js';
import { projectSurfacePatch, surfacePatchOpacity, type SurfacePatch } from './surface-detail.js';
import { SurfacePatchImages } from './surface-detail-painter.js';
import type { GpuTerrain, TerrainCompositorFactory } from './gpu-terrain.js';
import { isSupportedPyramid, SheetTexture, type TileSink } from './sheet-texture.js';
import { sceneTexture } from './scene-texture.js';
import { CELL_PIXELS, createScenePainter, type TileScene } from './scene.js';
import { RegionalTerrain } from './regional-terrain.js';
import { createRegionalPainter, regionalRoutes, regionalRouteWidth, sheetPoint, type RegionalSheet } from './regional.js';
import { fieldViewScale, interpolateCamera, MapGestures, OverviewZoom, zoomCamera, type GestureCamera as Camera, type Point } from './map-gestures.js';
import { prepareWorldSheet, type WorldSheetData } from './world-sheets.js';
import { distanceToLineSquared, ferryLandings, caveFace, type CaveFace, traceContour } from './map-lines.js';
import { encodeRouteLines, jsRenderGeometry, type LabelAnchor, type RenderGeometry, type RouteLines, type ScreenBox as Bounds } from './render-geometry.js';
import { exteriorScale, frameTown, worldRegionOutlineOpacity, worldTownMarkerOpacity } from './map-display.js';
import { TerrainBrush, terrainProfile, type TerrainStyle } from './terrain-appearance.js';
import type { Bounds as WorldBounds, EventSource, Exterior, FeatureRef, SurfaceCoordinates } from './atlas-types.js';
import { fillRipples, OCEAN_BASE, paintOcean } from './world-ocean.js';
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
  render?: RenderGeometry;
}

interface PlottedLocation {
  key: string;
  record: Pick<AtlasLocation, "name" | "en" | "kind">;
  point: Point;
  labelPoint?: Point;
  layers?: readonly string[];
}

const approachPads = new Set([
  'johto/goldenrod-gym', 'johto/goldenrod-radio-tower', 'johto/goldenrod-department-store',
  'johto/global-terminal', 'johto/goldenrod-tunnel', 'johto/goldenrod-station',
  'johto/bell-tower', 'johto/burned-tower', 'johto/dance-theater', 'johto/ecruteak-gym',
]);

type PlottedTown = { offset: Point; span: Point; radius: number; resolveCave: CaveResolver; town: TownExterior; origin: Point; unit: number; locations: PlottedLocation[] };

type PlottedPatch = { patch: SurfacePatch; scene: TileScene; places: PlottedLocation[] };

function containsWorld([left, top, right, bottom]: WorldBounds, [x, y]: Point): boolean {
  return x >= left && x <= right && y >= top && y <= bottom;
}

interface DetailMap {
  size: Point;
  locations: PlottedLocation[];
  paint: (ctx: CanvasRenderingContext2D, origin: Point, zoom: number, viewport: Point) => void;
  close?: () => void;
  regional?: boolean;
  coordinates?: SurfaceCoordinates;
}

export interface AtlasSelection {
  regionId: string;
  placeId?: string;
}

export type MapTarget = AtlasSelection | FeatureRef;
type RenderHooks = {
  reflect?: () => boolean;
  roofBatch?: () => import('./gpu-sprites.js').GpuSprites | undefined;
  lighting?: () => TimePeriod | undefined;
  portalLights?: () => ReadonlySet<string> | undefined;
  draw?(ctx: CanvasRenderingContext2D): void;
  hit?(point: Point): FeatureRef | undefined;
  frame?(moving: boolean, source: EventSource): void;
  error?(error: unknown, source: EventSource): void;
  show?(layer: string): boolean;
  label?(id: string, names: { name: string; en: string }, layer: string): string;
  language?(layer: string): string;
  worldSheets?: readonly WorldSheetData[];
  surfacePatches?: readonly SurfacePatch[];
  townBuildings?: readonly TownExterior[];
  visibleBuildings?: (sheetId: string) => readonly Exterior[];
  scenes?: readonly TileScene[];
  terrainStyle?: TerrainStyle;
  terrainRoot?: URL;
  terrainCloseup?: boolean;
  terrainArchive?: boolean;
  terrainCompositor?: TerrainCompositorFactory;
  minimap?: HTMLCanvasElement;
};

interface PlottedRegion {
  record: Region;
  path: Path2D;
  border?: { land: Path2D; clip?: Path2D; seam: Path2D };
  label: Point;
  locations: readonly PlottedLocation[];
  paint?: (ctx: CanvasRenderingContext2D, zoom: number, texture: boolean) => void;
}


const WATER = OCEAN_BASE;
const BACKING_SCALE = 4;
const MAX_BACKGROUND_EDGE = 4096;
const SANS = "system-ui, sans-serif";
const COAST = ["#2b5c5d", "#417471", "#648a76"] as const;
const FEATURE_MATERIALS: Record<FeatureKind, string> = {
  woods: 'forest', hills: 'mountain', snow: 'snow', sand: 'sand',
  city: 'city', lake: 'lake', marsh: 'marsh', crater: 'volcanic',
};

function project(geometry: Geometry, [x, y, width, height]: Placement, [u, v]: Point): Point {
  return [geometry.project_axis(x, width, u), geometry.project_axis(y, height, v)];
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

function featurePatch(center: Point, radius: Point, round: number): Path2D {
  const [x, y] = center;
  const [rx, ry] = radius;
  const random = makeRandom(x, y);
  const points: Point[] = [];
  for (let i = 0; i < 14; i++) {
    const angle = i * Math.PI / 7;
    const edge = 0.73 + random() * 0.27;
    points.push([x + Math.cos(angle) * rx * edge, y + Math.sin(angle) * ry * edge]);
  }
  const path = new Path2D();
  traceContour(path, points, round);
  return path;
}

function prepareOverviewTerrain(shape: RegionTerrain, placement: Placement, coast: Path2D, geometry: Geometry,
  style: TerrainStyle | undefined, id: string) {
  const [, , width, height] = placement;
  const profile = terrainProfile(style, 'region:' + id);
  const brush = new TerrainBrush(style, profile.grain);
  const features = shape.features.map(({ kind, point, size }) => {
    const center = project(geometry, placement, point);
    const path = featurePatch(center, [width * size, height * size], profile.contour);
    const basin = kind === 'crater'
      ? featurePatch(center, [width * size * 0.57, height * size * 0.49], profile.contour) : undefined;
    return { material: FEATURE_MATERIALS[kind], path, basin };
  });
  return (ctx: CanvasRenderingContext2D, zoom: number, texture: boolean) => {
    ctx.save();
    ctx.lineJoin = 'round';
    for (const [index, color] of COAST.entries()) {
      stroke(ctx, coast, color, Math.min([10, 6, 3][index], [9, 5, 2.6][index] / zoom));
    }
    brush.fill(ctx, coast, profile.land ?? 'land', '#a6b67c', { zoom, size: 0.5, edge: 1.2, texture });
    ctx.clip(coast);
    for (const { path, material, basin } of features) {
      brush.fill(ctx, path, material, '#82966f', { zoom, size: 0.48, edge: 0.74, texture });
      if (basin) brush.fill(ctx, basin, 'mountain', '#7e7257', { zoom, size: 0.48, edge: 0.6, texture });
    }
    ctx.restore();
  };
}

function drawRidge(ctx: CanvasRenderingContext2D, ridge: Ridge, radius: number): void {
  const left = Math.min(...ridge.polygon.map(([x]) => x));
  const right = Math.max(...ridge.polygon.map(([x]) => x));
  const top = Math.min(...ridge.polygon.map(([, y]) => y));
  const path = new Path2D();
  traceContour(path, ridge.polygon, radius);
  ctx.fillStyle = "#9fa179";
  ctx.fill(path);
  stroke(ctx, path, "#8d946c", 1.5);
  ctx.save();
  ctx.clip(path);
  const core = new Path2D();
  const centerX = (left + right) / 2;
  traceContour(core, ridge.polygon.map(([x, y]) => [centerX + (x - centerX) * 0.62, top + 3 + (y - top) * 0.88]), radius);
  ctx.fillStyle = "#b7ab83";
  ctx.fill(core);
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

function drawWorldImage(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement, [x, y]: Point,
  [width, height]: Point, [viewWidth, viewHeight]: Point): void {
  ctx.imageSmoothingEnabled = true;
  const bottom = y + height;
  const right = x + width;
  const left = Math.max(0, x);
  const top = Math.max(0, y);
  const visibleWidth = Math.min(viewWidth, right) - left;
  const visibleHeight = Math.min(viewHeight, bottom) - top;
  if (visibleWidth > 0 && visibleHeight > 0) {
    const sx = image.width / width;
    const sy = image.height / height;
    const s0x = Math.max(0, (left - x) * sx);
    const s0y = Math.max(0, (top - y) * sy);
    const sw = Math.min(image.width - s0x, visibleWidth * sx);
    const sh = Math.min(image.height - s0y, visibleHeight * sy);
    if (sw > 0 && sh > 0) ctx.drawImage(image, s0x, s0y, sw, sh, left, top, visibleWidth, visibleHeight);
  }
}

export class AtlasMap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly background: HTMLCanvasElement;
  private readonly worldSize: Point;
  private moonWater?: Path2D;
  private readonly oceanCoast = new Path2D();
  private readonly ridges: readonly Ridge[];
  private backgroundOcean: boolean | undefined;
  private overviewImage: { canvas: HTMLCanvasElement; ocean: boolean; textures: boolean; liveSheets: boolean } | undefined;
  private readonly sheetImages = new Map<string, { canvas: HTMLCanvasElement; textures: boolean }>();
  private readonly textWidths = new Map<string, number>();
  private readonly geometryRender: RenderGeometry;
  private roads?: import('./roads.js').RoadRenderer;

  setRoadRenderer(roads?: import('./roads.js').RoadRenderer): void {
    this.roads = roads;
    this.patchImages.clear();
    this.minimap.invalidate();
    this.requestDraw();
  }

  private readonly routeLines = new WeakMap<RegionalSheet['segments'], {
    lines: RouteLines; berths: ReturnType<typeof ferryLandings>;
  }>();
  private readonly placeText = new WeakMap<PlottedLocation, { language: string | undefined; font: string; name: string; width: number }>();
  private readonly links: Atlas['links'];
  private readonly worldSheets: (ReturnType<typeof prepareWorldSheet> & { locations: PlottedLocation[] })[];
  private readonly surfacePatches = new Map<string, PlottedPatch>();
  private readonly patchImages: SurfacePatchImages;
  private readonly worldTowns: PlottedTown[] = [];
  private readonly regionalTowns = new Map<string, PlottedTown[]>();
  private townArt?: typeof import('./town-art.js');
  private artRequested = false;
  private readonly getArt = () => {
    if (!this.artRequested) {
      this.artRequested = true;
      const pending = import('./town-art.js').then(art => {
        if (!this.pendingArt.delete(pending)) return;
        this.townArt = art;
        this.patchImages.clear();
        this.minimap.invalidate();
        this.requestDraw();
      }, error => {
        if (this.pendingArt.delete(pending)) this.hooks.error?.(error, this.source);
      });
      this.pendingArt.add(pending);
    }
    return this.townArt;
  };
  private readonly pendingArt = new Set<Promise<void>>();
  private readonly buildingIds = new Set<string>();
  private readonly detailedRegions: ReadonlySet<string>;
  private readonly smallestWorldCell: number;
  private readonly locations = new Map<string, PlottedLocation>();
  private detail: DetailMap | undefined;
  private cachedScene: { scene: TileScene; detail: DetailMap } | undefined;
  private cachedSheet: { id: string; sheet: RegionalSheet; segments: RegionalSheet['segments']; detail: DetailMap } | undefined;
  private worldCamera: Camera | undefined;
  private readonly regions: PlottedRegion[] = [];
  private readonly selectTarget: (target: MapTarget, open: boolean, point: Point) => void;
  private readonly overview: (source: EventSource) => void;
  private readonly hooks: RenderHooks;
  private readonly gpu?: GpuTerrain;
  private terrainRevision = 0;
  private readonly lifecycle = new AbortController();
  private readonly observer: ResizeObserver;
  private hudObserver?: ResizeObserver;
  private hudBounds: Bounds[] = [];
  private headerBounds: Bounds[] = [];
  private source: EventSource = 'api';
  private readonly gestures = new MapGestures<MapTarget>();
  private readonly zoomOut = new OverviewZoom();
  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  private transition: { from: Camera; to: Camera; start: number } | undefined;
  private previousView?: { x: number; y: number; scale: number; moved: number };
  private sharpen?: number;
  private pendingFrame: number | undefined;
  private readonly minimap = new MinimapRenderer();
  private selected: PlottedRegion | undefined;
  private selectedPlace: string | undefined;
  private hover: PlottedRegion | undefined;
  private scale = 1;
  private viewport: Point = [1, 1];
  private focus: Point;
  private labels = new Map<PlottedRegion, Bounds>();
  private placeLabels = new Map<PlottedLocation, Bounds>();
  private diagnosedPatches?: Set<string>;
  private drawObserver?: (milliseconds: number) => void;

  /** Opt-in diagnostics for the demo browser tests. No mutable renderer state is returned. */
  diagnostics() {
    this.diagnosedPatches ??= new Set();
    return {
      worldSheets: this.worldSheets.map(sheet => ({ id: sheet.id, cell: sheet.cell, project: sheet.project,
        sheet: sheet.sheet, texture: sheet.texture?.diagnostics() })),
      busy: () => this.sharpen !== undefined || this.pendingArt.size > 0 || this.pendingFrame !== undefined || Boolean(this.transition)
        || this.worldSheets.some(sheet => (sheet.texture?.pendingCount ?? 0) !== 0),
      gpu: () => this.gpu?.diagnostics(),
      labelBounds: () => [...this.placeLabels.values(), ...this.labels.values()].map(box => ({...box})),
      paintedPatches: () => [...this.diagnosedPatches!],
      clearPaintedPatches: () => this.diagnosedPatches!.clear(),
      observeDraw: (listener: (milliseconds: number) => void) => {
        this.drawObserver = listener;
        return () => { if (this.drawObserver === listener) this.drawObserver = undefined; };
      },
    };
  }

  constructor(
    canvas: HTMLCanvasElement, atlas: Atlas, terrain: Terrain, geometry: Geometry,
    selectTarget: (target: MapTarget, open: boolean, point: Point) => void, overview: (source: EventSource) => void, hooks: RenderHooks = {},
  ) {
    const context = canvas.getContext("2d");
    const background = document.createElement("canvas");
    const underlay = background.getContext("2d");
    if (!context || !underlay) throw new Error("Canvas 2D is unavailable");

    this.geometryRender = geometry.render ?? jsRenderGeometry;
    this.canvas = canvas;
    this.ctx = context;
    this.gpu = hooks.terrainCompositor?.(canvas, () => this.requestDraw());
    this.background = background;
    this.worldSize = atlas.logical_size;
    const worldSheets = (hooks.worldSheets ?? []).map(data => {
      const spec = data.pyramid;
      const texture = hooks.terrainRoot && isSupportedPyramid(spec)
        ? new SheetTexture(new URL(data.id + '/', hooks.terrainRoot), data.sheet.size, spec, overview => {
          if (this.gpu) this.terrainRevision++;
          if (overview) {
            this.overviewImage = undefined;
            this.minimap.invalidate();
          }
          this.requestDraw();
        }, hooks.terrainCloseup, hooks.terrainArchive) : undefined;
      return prepareWorldSheet(data, atlas.regions, layer => this.shows(layer), hooks.terrainStyle, texture, canvas, () => this.roads);
    });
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
    this.patchImages = new SurfacePatchImages(layer => this.shows(layer), hooks.terrainStyle, () => this.roads, this.getArt);
    for (const town of hooks.townBuildings ?? []) {
      const sheet = worldSheets.find(item => item.id === town.sheetId)?.sheet;
      const contour = terrainProfile(hooks.terrainStyle, 'sheet:' + town.sheetId).contour;
      const faces = new Map<string, CaveFace | undefined>();
      const resolveCave: CaveResolver = ([x, y], [w, h]) => {
        if (!sheet) return;
        const key = [x, y, w, h].join(',');
        if (!faces.has(key)) {
          if (faces.size >= 64) faces.clear();
          faces.set(key, caveFace(sheet.layers, contour, [town.center[0] + x, town.center[1] + y + h / 2], w));
        }
        return faces.get(key);
      };
      const radius = Math.max(16, ...town.buildings.flatMap(b =>
        b.center.map((v, i) => Math.abs(v) + b.size[i] / 2 + 1)));
      const offset: [number, number] = [0, 0];
      const span: [number, number] = [15, 15];
      for (const axis of [0, 1]) {
        const low = Math.min(0, ...town.buildings.map(b => b.center[axis] - b.size[axis] / 2));
        const high = Math.max(0, ...town.buildings.map(b => b.center[axis] + b.size[axis] / 2));
        if (radius > 16) offset[axis] = (low + high) / 2;
        span[axis] = radius > 16 ? high - low + 3 : Math.max(15, 2 * Math.max(-low, high) + 1);
      }
      const plot = (origin: Point, unit: number): PlottedTown => ({ offset, span, radius, resolveCave, town, origin, unit, locations: town.buildings.map(building => ({
        key: building.id,
        record: { name: building.names.zh, en: building.names.en, kind: 'building' },
        point: [origin[0] + building.center[0] * unit, origin[1] + building.center[1] * unit],
        labelPoint: [origin[0] + building.center[0] * unit, origin[1] + (building.center[1] + building.size[1] / 2 + .22) * unit],
      })) });
      for (const building of town.buildings) this.buildingIds.add(building.id);
      this.worldTowns.push(plot(town.world, town.cell));
      const onSheet = this.regionalTowns.get(town.sheetId) ?? [];
      onSheet.push(plot([town.center[0] * CELL_PIXELS, town.center[1] * CELL_PIXELS], CELL_PIXELS));
      this.regionalTowns.set(town.sheetId, onSheet);
    }

    const scenes = new Map(hooks.scenes?.map(scene => [scene.id, scene]));
    for (const patch of hooks.surfacePatches ?? []) {
      const scene = scenes.get(patch.sceneId);
      if (!scene) continue;
      const places = patch.kind === 'inset' ? scene.places.flatMap(({ location, cell: [x, y] }) => {
        const record = scene.featureLabels?.[location];
        return record ? [{ key: location, record, point: projectSurfacePatch(patch,
          [(x + 0.5) / scene.size[0], (y + 0.5) / scene.size[1]]) }] : [];
      }) : [];
      for (const place of places) this.locations.set(place.key, place);
      this.surfacePatches.set(scene.id, { patch, scene, places });
    }

    const [width, height] = this.logicalSize;
    this.focus = [width / 2, height / 2];
    const scale = Math.min(this.worldSheets.length ? 0.875 : BACKING_SCALE, MAX_BACKGROUND_EDGE / Math.max(width, height));
    background.width = Math.max(1, Math.floor(width * scale));
    background.height = Math.max(1, Math.floor(height * scale));

    for (const region of atlas.regions) {
      const shape = terrain[region.id];
      const placement = region.placement;
      if (!placement || !shape) continue;
      const path = new Path2D();
      const fallback = !detailedRegions.has(region.id);
      const profile = terrainProfile(hooks.terrainStyle, 'region:' + region.id);
      if (fallback) for (const polygon of shape.polygons) {
        traceContour(path, polygon.map(point => project(geometry, placement, point)), profile.coast);
      }
      if (fallback) this.oceanCoast.addPath(path);
      const plotted = {
        record: region,
        path,
        border: worldSheets.find(sheet => sheet.borders.has(region.id))?.borders.get(region.id),
        paint: fallback ? prepareOverviewTerrain(shape, placement, path, geometry, hooks.terrainStyle, region.id) : undefined,
        label: project(geometry, placement, shape.label),
        locations: region.locations.map(record => ({
          key: `${region.id}/${record.id}`, record, point: project(geometry, placement, record.point),
        })),
      };
      this.regions.push(plotted);
      for (const location of plotted.locations) {
        this.locations.set(location.key, location);
      }
    }
    this.ridges = (atlas.ridges ?? []).filter(ridge =>
      !worldSheets.some(({ sheet }) => ridge.regions.every(id => sheet.regions.includes(id))));
    for (const world of this.worldSheets) {
      this.oceanCoast.addPath(world.coast);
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
    // The scale can change width with zoom or locale. Read layout only when
    // the controls resize and never reserve phantom space on a bare SDK map.
    const controls = Array.from(canvas.parentElement?.querySelectorAll<HTMLElement>(
      ':scope > .map-hud > .map-controls, :scope > .map-hud > .map-aids') ?? []);
    const headers = Array.from(canvas.parentElement?.querySelectorAll<HTMLElement>(
      ':scope > .map-caption, :scope > .atlas-minimap') ?? []);
    if (controls.length || headers.length) {
      this.hudObserver = new ResizeObserver(() => {
        const origin = canvas.getBoundingClientRect();
        this.headerBounds = headers.flatMap(header => {
          const box = header.getBoundingClientRect();
          if (!box.width || !box.height || box.bottom <= origin.top || box.top >= origin.bottom) return [];
          // The town name replaces the world caption after focus.
          const width = header.matches('.map-caption') ? Math.max(240, box.width) : box.width;
          return [{ x: box.left - origin.left, y: box.top - origin.top, width, height: box.height }];
        });
        // On the first zoom the minimap is still hidden. Only reserve it
        // when the caption overlays the map (phones have a separate row).
        if (this.headerBounds.length && this.hooks.minimap?.hidden) {
          this.headerBounds.push({x: origin.width - 136, y: 12, width: 124, height: 80});
        }
        this.hudBounds = controls.flatMap(control => {
          const box = control.getBoundingClientRect();
          return box.width && box.height ? [{x:box.left-origin.left-2, y:box.top-origin.top-2,
            width:box.width+4, height:box.height+4}] : [];
        });
        this.requestDraw();
      });
      for (const element of [canvas, ...controls, ...headers]) this.hudObserver.observe(element);
    }
    window.addEventListener("resize", this.resize, { signal });
    this.resize();
  }

  destroy(): void {
    this.pendingArt.clear();
    this.lifecycle.abort();
    clearTimeout(this.sharpen);
    this.observer.disconnect();
    this.hudObserver?.disconnect();
    this.gpu?.destroy();
    if (this.pendingFrame !== undefined) cancelAnimationFrame(this.pendingFrame);
    this.detail?.close?.();
    this.cachedSheet?.detail.close?.();
    this.cachedSheet = undefined;
    this.cachedScene = undefined;
    this.detail = undefined;
    this.background.width = this.background.height = 0;
    if (this.overviewImage) {
      this.overviewImage.canvas.width = this.overviewImage.canvas.height = 0;
      this.overviewImage = undefined;
    }
    for (const image of this.sheetImages.values()) image.canvas.width = image.canvas.height = 0;
    this.sheetImages.clear();
    for (const sheet of this.worldSheets) sheet.texture?.close();
    this.patchImages.clear();
    this.minimap.destroy();
    if (this.hooks.minimap) this.hooks.minimap.hidden = true;
  }

  get viewSize(): Point { return [...this.logicalSize]; }
  get viewportSize(): Point { return [...this.viewport]; }
  get fitScale(): number { return this.fit; }
  get referenceUnitSize(): number { return this.detail?.coordinates?.cell ?? this.cellScale; }
  get maxCameraScale(): number {
    if (this.detail && !this.detail.coordinates) return fieldViewScale(this.viewport, this.fit, CELL_PIXELS);
    return this.worldSheets.length ? fieldViewScale(this.viewport, this.fit, this.smallestWorldCell) : 10;
  }
  get mapCamera(): Camera { return { focus: [...this.focus], scale: this.scale }; }
  get cellScale(): number { return this.detail && !this.detail.coordinates ? CELL_PIXELS : 1; }

  updateCamera(camera: Camera, animate: boolean, source: EventSource): void {
    this.source = source;
    this.interrupt();
    this.moveTo(camera, animate);
  }

  refreshLighting(): void { this.minimap.invalidate(); this.requestDraw(); }

  configureTerrainEffects(options: TerrainEffectsOptions): void { this.gpu?.configureEffects(options); this.requestDraw(); }

  redraw(): void {
    this.minimap.invalidate();
    this.requestDraw();
  }

  featurePoint(id: string): Point | undefined {
    if (this.buildingIds.has(id) && this.shows('buildings')) {
      for (const town of this.currentTowns()) {
        if (!town.locations.some(item => item.key === id)) continue;
        const place = this.visibleTownLocations(town).find(item => item.key === id);
        if (place) return place.point;
      }
    }
    if (this.detail) return this.detail.locations.find(place => place.key === id && this.placeVisible(place))?.point;
    const place = this.locations.get(id);
    if (place) return this.placeVisible(place) ? place.point : undefined;
    const region = this.regions.find(item => item.record.id === id);
    if (region) return region.label;
    if (!id.includes('/') && this.shows('places')) for (const { patch, scene } of this.surfacePatches.values()) {
      if (patch.kind === 'inset' && scene.regions[0] === id) return projectSurfacePatch(patch, [0.5, 0.5]);
    }
  }

  featureLabelLayer(id: string, kind: string): string {
    if (kind === 'building') return 'buildings';
    if (kind !== 'route') return 'places';
    const place = this.detail ? this.detail.locations.find(place => place.key === id) : this.locations.get(id);
    return place?.layers?.find(layer => this.shows(layer)) ?? 'routes';
  }

  markFeature(id: string | null): void {
    const region = id?.split('/')[0];
    this.selected = this.regions.find(({ record }) => record.id === region);
    this.selectedPlace = id?.includes('/') ? id : undefined;
    this.requestDraw();
  }

  openScene(scene: TileScene, features: ReadonlyMap<string, PlottedLocation['record']> = new Map(),
    coordinates?: SurfaceCoordinates, textureBase?: URL): void {
    for (const sheet of this.worldSheets) sheet.texture?.close();
    if (this.cachedScene?.scene !== scene) {
      const show = (layer: string) => this.shows(layer);
      const locations = scene.places.flatMap(({ location, cell: [x, y] }) => {
        const record = features.get(location) ?? this.locations.get(location)?.record;
        if (!record) return [];
        const point: Point = coordinates
          ? [coordinates.origin[0] + (x + 0.5) * coordinates.cell, coordinates.origin[1] + (y + 0.5) * coordinates.cell]
          : [(x + 0.5) * CELL_PIXELS, (y + 0.5) * CELL_PIXELS];
        return [{ key: location, record, point }];
      });
      const texture = textureBase && scene.texture
        ? sceneTexture(textureBase, scene.texture, scene.size[0] * CELL_PIXELS, scene.size[1] * CELL_PIXELS, () => this.redraw())
        : undefined;
      this.cachedScene = { scene, detail: {
        size: [scene.size[0] * CELL_PIXELS, scene.size[1] * CELL_PIXELS],
        coordinates,
        locations,
        paint: createScenePainter(scene, show, this.hooks.terrainStyle, texture?.paint, () => this.roads, this.getArt),
        close: texture?.close,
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

  openRegional(sheet: RegionalSheet, chunkBase: string, id: string): void {
    if (this.cachedSheet?.sheet !== sheet) {
      const locations = this.regionalLocations(sheet);
      const tiles = this.hooks.terrainStyle ? undefined : new RegionalTerrain(sheet.size, sheet.chunk_size, chunkBase,
        () => this.requestDraw(), error => this.hooks.error?.(error, this.source));
      const segments = regionalRoutes(sheet, terrainProfile(this.hooks.terrainStyle, 'sheet:' + id).route);
      const world = this.worldSheets.find(item => item.id === id);
      const painter = createRegionalPainter(sheet, () => segments, tiles, layer => this.shows(layer),
        this.hooks.terrainStyle, id, world?.texture, this.canvas, () => this.roads);
      this.cachedSheet = { id, sheet, segments, detail: {
        size: [sheet.size[0] * CELL_PIXELS, sheet.size[1] * CELL_PIXELS],
        locations,
        paint: (ctx, origin, zoom, viewport) => {
          if (world && this.shows('terrain')) {
            const scale = zoom * CELL_PIXELS / world.cell;
            const at: Point = [origin[0] - world.origin[0] * scale, origin[1] - world.origin[1] * scale];
            this.drawWorldTerrain(ctx, at, scale, viewport, ctx.getTransform().a);
          }
          painter(ctx, origin, zoom, viewport, { ocean: !world, routes: 1 });
        },
        close: () => tiles?.close(),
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

  hasTexturedWorldSheet(id: string): boolean {
    return this.worldSheets.some(sheet => sheet.id === id && Boolean(sheet.texture));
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

  private currentTowns(): readonly PlottedTown[] {
    if (!this.detail) return this.worldTowns;
    return this.detail.regional && this.cachedSheet ? this.regionalTowns.get(this.cachedSheet.id) ?? [] : [];
  }

  focusTownExterior(townId: string, animate = true, source: EventSource = 'api'): boolean {
    const town = this.currentTowns().find(item => item.town.townId === townId);
    if (!town) return false;
    const focus: Point = [town.origin[0] + town.offset[0] * town.unit, town.origin[1] + town.offset[1] * town.unit];
    const scale = (town.radius > 16
      ? Math.min(...this.viewport.map((pixels, axis) => pixels / town.span[axis]))
      : Math.min(...this.viewport) / Math.max(...town.span)) / (town.unit * this.fit);
    const initial = Math.min(this.maxCameraScale, scale);
    const frame = frameTown(this.viewport, initial * town.unit * this.fit, town.offset,
      town.town.buildings, this.hudBounds.map(box => {
        // The scale strip can grow during a zoom (86px bar plus compass and padding).
        const extra = box.width > box.height ? Math.max(0, 128 - box.width) : 0;
        return { ...box, x: box.x - extra, width: box.width + extra };
      }), this.headerBounds);
    const zoom = initial * frame.ratio;
    this.updateCamera({
      focus: [focus[0] + frame.dx / (zoom * this.fit), focus[1] + frame.dy / (zoom * this.fit)],
      scale: zoom,
    }, animate, source);
    return true;
  }

  private visibleTowns(includeHidden = false) {
    if (!includeHidden && !this.shows('buildings')) return [];
    const zoom = this.pixelsPerUnit;
    return this.currentTowns().flatMap(plot => {
      const cell = zoom * plot.unit;
      // Fit outlying landmarks (e.g. Snowpoint Temple) on short phone canvases.
      // Keep the same fade and hit thresholds for every town at this viewport.
      const opacity = townBuildingOpacity(cell * exteriorScale(this.viewport));
      if (!opacity) return [];
      const screen = this.toScreen(plot.origin);
      return this.visible(screen, cell * plot.radius) ? [{ plot, screen, cell, opacity }] : [];
    });
  }

  focusedTownExterior(): string | undefined {
    const [width, height] = this.viewport;
    return this.visibleTowns().find(({ plot, screen: [x, y], cell, opacity }) => opacity >= .45
      && Math.abs(x + plot.offset[0] * cell - width / 2) < Math.max(cell * 7, this.hudBounds.length && plot.radius > 16 ? Math.min(cell * 12 + 1, width / 4 + 1) : 0)
      && Math.abs(y + plot.offset[1] * cell - height / 2) < cell * 7)?.plot.town.townId;
  }

  private effectiveTownBuildings({ town, resolveCave }: PlottedTown): readonly Exterior[] | undefined {
    const all = this.hooks.visibleBuildings?.(town.sheetId);
    if (!all) return undefined;
    const ids = new Set(town.buildings.map(b => b.id));
    return all.filter(item => {
      const [x, y] = [item.center[0] - town.center[0], item.center[1] - town.center[1]];
      const belongs = item.ref.namespace === 'pokeco' ? ids.has(item.ref.id) : Math.hypot(x, y) <= 24;
      return belongs && (item.style?.assetId !== 'cave-entrance' || resolveCave([x, y], item.size));
    });
  }

  private exteriorLocation(plot: PlottedTown, item: Exterior): PlottedLocation {
    const point: Point = [
      plot.origin[0] + (item.center[0] - plot.town.center[0]) * plot.unit,
      plot.origin[1] + (item.center[1] - plot.town.center[1]) * plot.unit,
    ];
    return {
      key: item.ref.id,
      record: { name: item.names.zh, en: item.names.en, kind: 'building' },
      point,
      labelPoint: [point[0], point[1] + (item.size[1] / 2 + .22) * plot.unit],
    };
  }

  private visibleTownLocations(plot: PlottedTown): readonly PlottedLocation[] {
    const exteriors = this.effectiveTownBuildings(plot);
    return exteriors ? exteriors.map(item => this.exteriorLocation(plot, item)) : plot.locations;
  }

  private buildingAt(point: Point): PlottedLocation | undefined {
    for (const { plot, screen, cell, opacity } of this.visibleTowns()) {
      if (opacity < .45) continue;
      const [x, y] = [(point[0] - screen[0]) / cell, (point[1] - screen[1]) / cell];
      const exteriors = this.effectiveTownBuildings(plot);
      if (exteriors) {
        const hit = exteriors.find(({ center, size }) =>
          Math.abs(x - (center[0] - plot.town.center[0])) <= size[0] / 2
          && Math.abs(y - (center[1] - plot.town.center[1])) <= size[1] / 2);
        if (hit) return this.exteriorLocation(plot, hit);
        continue;
      }
      const index = plot.town.buildings.findIndex(({ center, size }) =>
        Math.abs(x - center[0]) <= size[0] / 2 && Math.abs(y - center[1]) <= size[1] / 2);
      if (index >= 0) return plot.locations[index];
    }
  }

  focusSurfaceDetail(id: string, animate = true, source: EventSource = 'api'): boolean {
    const entry = this.surfacePatches.get(id);
    if (!entry || this.detail) return false;
    const [left, top, right, bottom] = entry.patch.bounds;
    const [width, height] = this.viewport;
    const center: Point = [(left + right) / 2, (top + bottom) / 2];
    const scale = Math.min(width / (right - left), height / (bottom - top)) * 0.84 / this.fit;
    this.updateCamera({ focus: center, scale }, animate, source);
    return true;
  }

  focusedSurfaceDetail(): TileScene | undefined {
    if (this.detail || this.scale <= 2.1) return;
    const zoom = this.pixelsPerUnit;
    let current: TileScene | undefined;
    for (const { patch, scene } of this.surfacePatches.values()) {
      if (containsWorld(patch.bounds, this.focus) && surfacePatchOpacity(patch.bounds, this.viewport, zoom) >= 0.48) current = scene;
    }
    return current;
  }

  private visibleSurfacePatches(): { entry: PlottedPatch; x: number; y: number; width: number; height: number; opacity: number }[] {
    if (this.scale <= 2.1) return [];
    const viewport = this.viewport;
    const zoom = this.pixelsPerUnit;
    const visible = [];
    for (const entry of this.surfacePatches.values()) {
      const { patch } = entry;
      if (patch.kind !== 'inset') continue;
      const [left, top, right, bottom] = patch.bounds;
      const [x, y] = this.toScreen([left, top]);
      const width = (right - left) * zoom;
      const height = (bottom - top) * zoom;
      if (x >= viewport[0] || x + width <= 0 || y >= viewport[1] || y + height <= 0) continue;
      const opacity = surfacePatchOpacity(patch.bounds, viewport, zoom);
      if (opacity > 0) visible.push({ entry, x, y, width, height, opacity });
    }
    return visible;
  }

  focusedWorldRoads(): string | undefined {
    if (this.detail) return;
    const [x, y] = this.focus;
    return this.worldSheets.find(sheet => sheet.routeOpacity(this.scale) > 0
      && x >= sheet.origin[0] && x <= sheet.end[0] && y >= sheet.origin[1] && y <= sheet.end[1])?.id;
  }

  visibleWorldRoads(): string[] {
    if (this.detail) return [];
    return this.visibleWorldSheets().filter(sheet => sheet.routeOpacity(this.scale) > 0).map(sheet => sheet.id);
  }

  private visibleWorldSheets(): AtlasMap['worldSheets'] {
    const [width, height] = this.viewport;
    return this.worldSheets.filter(sheet => {
      const [left, top] = this.toScreen(sheet.origin);
      const [right, bottom] = this.toScreen(sheet.end);
      return left < width && top < height && right > 0 && bottom > 0;
    });
  }

  worldDetailVisible(id: string): boolean {
    return this.worldSheets.some(sheet => sheet.sheet.regions.includes(id) && sheet.cell * this.pixelsPerUnit >= 8);
  }

  focusRegion(point?: Point, closer = false): void {
    const placement = this.detail ? undefined : this.selected?.record.placement;
    if (!placement) return;
    const [x, y, width, height] = placement;
    const [screenWidth, screenHeight] = this.viewport;
    const gutter = Math.min(56, Math.min(screenWidth, screenHeight) * .1);
    const fit = Math.min((screenWidth - 2 * gutter) / width, (screenHeight - 2 * gutter) / height) / this.fit;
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
    return this.detail && !this.detail.coordinates ? this.detail.size : this.worldSize;
  }

  private get fit(): number {
    return cameraFit(this.viewport, this.logicalSize);
  }

  private get pixelsPerUnit(): number {
    return this.fit * this.scale;
  }

  private shows(id: string): boolean {
    return this.hooks.show?.(id) ?? (id !== 'terrain:unova-winter' && id !== 'terrain:vegetation');
  }

  renderedBaseFeatures(point: Point): string[] {
    const result = new Set<string>();
    const place = this.placeAt(point);
    if (place) result.add(place.key);
    const worldPoint = this.toWorld(point);
    const zoom = this.pixelsPerUnit;
    if (this.shows('routes')) {
      const segments = this.detail?.regional ? this.cachedSheet?.segments : undefined;
      if (segments && this.cachedSheet) this.hitRoutes(this.cachedSheet, segments, [worldPoint[0] / CELL_PIXELS - 0.5, worldPoint[1] / CELL_PIXELS - 0.5], CELL_PIXELS * zoom, result);
      if (!this.detail) for (const world of this.worldSheets) {
        if (world.routeOpacity(this.scale) < 0.5) continue;
        const [x, y] = worldPoint;
        const margin = 8 / zoom + world.cell;
        if (x < world.origin[0] - margin || y < world.origin[1] - margin
          || x > world.end[0] + margin || y > world.end[1] + margin) continue;
        this.hitRoutes(world, world.getSegments(), [(x - world.origin[0]) / world.cell - 0.5, (y - world.origin[1]) / world.cell - 0.5],
          world.cell * zoom, result);
      }
    }
    const region = this.regionAt(point);
    if (region) result.add(region.record.id);
    return [...result];
  }

  private hitRoutes(source: {id:string; sheet:RegionalSheet}, segments: RegionalSheet['segments'], point: Point, cellPixels: number, result: Set<string>): void {
    let cached = this.routeLines.get(segments);
    if (!cached) {
      cached = { lines: encodeRouteLines(segments), berths: ferryLandings(source.sheet) };
      this.routeLines.set(segments, cached);
    }
    const { lines, berths } = cached;
    if (berths.length && this.shows('route:ferry')) {
      for (const { feature, points: [shore, sea] } of berths) {
        if (distanceToLineSquared(point, shore, sea) <= Math.max(4 / cellPixels, .54) ** 2 ||
            (cellPixels >= 5 && Math.hypot(point[0]-sea[0],point[1]-sea[1]) <= .94)) result.add(feature);
      }
    }
    this.roads?.hit(source.id,source.sheet,segments,point,cellPixels,id => this.shows(id),result);
    const tolerances = lines.modes.map(mode => this.shows('route:' + mode)
      && !(this.roads && cellPixels >= 3 && ['walk','bike','trail'].includes(mode))
      ? Math.max(4, regionalRouteWidth(mode, cellPixels) / 2 + 1) / cellPixels : 0);
    this.geometryRender.hitRoutes(lines, tolerances, point, result);
  }

  toScreen(point: Point): Point {
    return projectPoint(point, this.focus, this.viewport, this.pixelsPerUnit);
  }

  toWorld(point: Point): Point {
    return unprojectPoint(point, this.focus, this.viewport, this.pixelsPerUnit);
  }

  private constrained(camera: Camera): Camera {
    return constrainCamera(camera, this.logicalSize, this.viewport, this.fit, this.maxCameraScale);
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
      ctx.lineCap = 'round';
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
    if (this.drawObserver) {
      const start = performance.now();
      this.draw();
      this.drawObserver(performance.now() - start);
    } else this.draw();
    if (this.hooks.minimap) this.drawMinimap(this.hooks.minimap);
    this.hooks.frame?.(Boolean(this.transition) || this.gestures.dragging, this.source);
  };

  private refreshOcean(): boolean {
    const ocean = this.shows('terrain:ocean');
    if (this.backgroundOcean === ocean) return ocean;
    const base = this.background.getContext('2d')!;
    const [width, height] = this.worldSize;
    base.setTransform(this.background.width / width, 0, 0, this.background.height / height, 0, 0);
    paintOcean(base, this.worldSize, this.oceanCoast, ocean);
    for (const ridge of this.ridges) drawRidge(base, ridge, terrainProfile(this.hooks.terrainStyle, 'world').contour);
    this.backgroundOcean = ocean;
    return ocean;
  }

  private drawOverviewTerrain(ctx: CanvasRenderingContext2D, origin: Point, zoom: number, sink?: TileSink): void {
    const ocean = this.refreshOcean();
    const textures = this.shows('terrain:textures');
    // Keep the dimmed background of registered details cheap. In the primary
    // world overview, paint raster sheets directly at the device resolution.
    const liveSheets = !this.detail && textures;
    if (this.overviewImage?.ocean !== ocean || this.overviewImage.textures !== textures ||
        this.overviewImage.liveSheets !== liveSheets) {
      const canvas = this.overviewImage?.canvas ?? document.createElement('canvas');
      const [width, height] = this.worldSize;
      const scale = Math.min(1.25, 1800 / Math.max(width, height));
      canvas.width = Math.ceil(width * scale);
      canvas.height = Math.ceil(height * scale);
      const base = canvas.getContext('2d')!;
      const viewport: Point = [canvas.width, canvas.height];
      this.drawWorldTerrain(base, [0, 0], scale, viewport, 1);
      for (const sheet of this.worldSheets) {
        if (liveSheets && sheet.texture) continue;
        sheet.paint(base, [sheet.origin[0] * scale, sheet.origin[1] * scale], scale, viewport, 0);
      }
      this.overviewImage = { canvas, ocean, textures, liveSheets };
    }
    // Continue offshore ripples into the margins. The cached map covers the land.
    if (ocean && (origin[0] > 0 || origin[1] > 0)) fillRipples(ctx, zoom, ...origin, ...this.viewport, .44);
    drawWorldImage(ctx, this.overviewImage.canvas, origin, [this.worldSize[0] * zoom, this.worldSize[1] * zoom], this.viewport);
    if (liveSheets) for (const sheet of this.visibleWorldSheets()) {
      if (sheet.texture) sheet.paint(ctx, this.toScreen(sheet.origin), zoom, this.viewport, 0, true, true, sink);
    }
  }

  private drawWorldSheet(ctx: CanvasRenderingContext2D, sheet: AtlasMap['worldSheets'][number],
    origin: Point, zoom: number, dpr: number, sink?: TileSink, foreground?: CanvasRenderingContext2D): void {
    const routes = sheet.routeOpacity(this.scale);
    const terrain = this.shows('terrain');
    const backing = 4;
    if (!terrain || sheet.texture || (sink && this.gpu?.waterEnabled) || zoom * dpr > backing * 1.12) {
      sheet.paint(ctx, origin, zoom, this.viewport, routes, true, false, sink, foreground);
      return;
    }
    const textures = this.shows('terrain:textures');
    const margin = 2;
    const width = sheet.end[0] - sheet.origin[0];
    const height = sheet.end[1] - sheet.origin[1];
    let image = this.sheetImages.get(sheet.id);
    if (!image || image.textures !== textures) {
      const canvas = image?.canvas ?? document.createElement('canvas');
      canvas.width = Math.ceil(width * backing) + 2 * margin;
      canvas.height = Math.ceil(height * backing) + 2 * margin;
      sheet.paint(canvas.getContext('2d')!, [margin, margin], backing, [canvas.width, canvas.height], 0);
      image = { canvas, textures };
    }
    this.sheetImages.delete(sheet.id);
    this.sheetImages.set(sheet.id, image);
    if (this.sheetImages.size > 2) {
      const oldest = this.sheetImages.keys().next().value!;
      this.sheetImages.get(oldest)!.canvas.width = 0;
      this.sheetImages.delete(oldest);
    }
    const factor = zoom / backing;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(image.canvas, origin[0] - margin * factor, origin[1] - margin * factor,
      image.canvas.width * factor, image.canvas.height * factor);
    sheet.paint(foreground ?? ctx, origin, zoom, this.viewport, routes, false);
  }

  private drawWorldTerrain(ctx: CanvasRenderingContext2D, origin: Point, zoom: number, viewport: Point, dpr: number): void {
    if (!this.shows('terrain')) return;
    const ocean = this.refreshOcean();
    drawWorldImage(ctx, this.background, origin, [this.worldSize[0] * zoom, this.worldSize[1] * zoom], viewport);
    if (ocean) fillRipples(ctx, zoom, ...origin, ...viewport, .56);
    if (ocean && zoom > 2.6 && dpr * zoom > 3) {
      fillRipples(ctx, zoom / 5, ...origin, ...viewport, Math.min(.86, (zoom - 2.6) / 3));
      if (zoom > 12) fillRipples(ctx, zoom / 25, ...origin, ...viewport, Math.min(.8, (zoom - 12) / 10));
    }
    ctx.save();
    ctx.translate(...origin);
    ctx.scale(zoom, zoom);
    const texture = this.shows('terrain:textures');
    for (const { record, paint } of this.regions) {
      if (!paint || !record.placement) continue;
      const [x, y, w, h] = record.placement;
      if (origin[0] + (x + w) * zoom < -10 || origin[1] + (y + h) * zoom < -10
        || origin[0] + x * zoom > viewport[0] + 10 || origin[1] + y * zoom > viewport[1] + 10) continue;
      paint(ctx, zoom, texture);
    }
    ctx.restore();
  }

  private minimapArea(): Placement {
    if (this.detail) return this.detailArea(this.detail);
    const [x, y] = this.focus;
    const inset = [...this.surfacePatches.values()].find(({ patch }) => patch.kind === 'inset' && containsWorld(patch.bounds, this.focus));
    if (inset) {
      const [left, top, right, bottom] = inset.patch.bounds;
      return [left, top, right - left, bottom - top];
    }
    const sheet = this.worldSheets.find(({ origin, end }) => x >= origin[0] && x <= end[0] && y >= origin[1] && y <= end[1]);
    if (sheet) return [...sheet.origin, sheet.end[0] - sheet.origin[0], sheet.end[1] - sheet.origin[1]];
    return this.regions.find(({ record }) => {
      const [left, top, width, height] = record.placement ?? [0, 0, 0, 0];
      return x >= left && x <= left + width && y >= top && y <= top + height;
    })?.record.placement ?? [0, 0, ...this.worldSize];
  }

  private detailArea(detail: DetailMap): Placement {
    const { coordinates, size } = detail;
    if (!coordinates) return [0, 0, ...size];
    return [...coordinates.origin, size[0] * coordinates.cell / CELL_PIXELS, size[1] * coordinates.cell / CELL_PIXELS];
  }

  private paintDetail(ctx: CanvasRenderingContext2D, detail: DetailMap, [x, y]: Point, zoom: number, viewport: Point): void {
    if (!detail.coordinates) {
      detail.paint(ctx, [x, y], zoom, viewport);
      return;
    }
    const [left, top, width, height] = this.detailArea(detail);
    const origin: Point = [x + left * zoom, y + top * zoom];
    ctx.save();
    ctx.beginPath();
    ctx.rect(...origin, width * zoom, height * zoom);
    ctx.clip();
    detail.paint(ctx, origin, zoom * detail.coordinates.cell / CELL_PIXELS, viewport);
    ctx.restore();
    if (this.shows('terrain')) {
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#c8c2a2a8';
      ctx.strokeRect(...origin, width * zoom, height * zoom);
    }
  }

  private drawMinimap(canvas: HTMLCanvasElement): void {
    this.minimap.draw(canvas, this.detail, this.scale, () => this.minimapArea(),
      () => [...this.toWorld([0, 0]), ...this.toWorld(this.viewport)],
      (base, origin, zoom, viewport, area) => this.paintMinimapBase(base, origin, zoom, viewport, area));
  }

  private paintMinimapBase(base: CanvasRenderingContext2D, origin: Point, zoom: number, viewport: Point, [x, y]: Placement): void {
  if (this.detail) this.paintDetail(base, this.detail, origin, zoom, viewport);
  else {
    this.drawWorldTerrain(base, origin, zoom, viewport, 1);
    for (const sheet of this.worldSheets) {
      const at: Point = [origin[0] + sheet.origin[0] * zoom, origin[1] + sheet.origin[1] * zoom];
      if (at[0] > viewport[0] || at[1] > viewport[1]
        || origin[0] + sheet.end[0] * zoom < 0 || origin[1] + sheet.end[1] * zoom < 0) continue;
      sheet.paint(base, at, zoom, viewport, 0.72, true, true);
    }
  }
  if (!this.detail && this.shows('terrain')) {
    base.strokeStyle = '#e6cd8b86';
    base.lineWidth = 1;
    for (const { patch } of this.surfacePatches.values()) {
      if (patch.kind !== 'inset') continue;
      const [left, top, right, bottom] = patch.bounds;
      const rect: [number, number, number, number] = [origin[0] + left * zoom, origin[1] + top * zoom,
        (right - left) * zoom, (bottom - top) * zoom];
      if (left === x && top === y) {
        const inset = this.surfacePatches.get(patch.sceneId)!;
        const layer = this.patchImages.image(patch, inset.scene);
        if (layer) {
          base.drawImage(layer, ...rect);
          this.diagnosedPatches?.add(patch.sceneId);
        }
      }
      base.strokeRect(...rect);
    }
  }
    const period = this.shows('terrain') ? this.hooks.lighting?.() : undefined;
    if (period) paintAtmosphere(base, period, viewport);
  }

  private gpuEligible(visible: AtlasMap['worldSheets']): boolean {
    if (this.detail || !this.shows('terrain') || !this.shows('terrain:textures') ||
        (!visible.some(sheet => sheet.texture) && !this.gpu?.waterEnabled) ||
        (this.hooks.lighting?.() && !this.gpu?.supportsEffects)) return false;
    // A split plane cannot preserve interleaved terrain and route order where
    // two sheet rectangles overlap. Use the original painter for those frames.
    return visible.every((sheet, i) => visible.slice(i + 1).every(other =>
      sheet.end[0] <= other.origin[0] || other.end[0] <= sheet.origin[0] ||
      sheet.end[1] <= other.origin[1] || other.end[1] <= sheet.origin[1]));
  }

  // Limit fill rate only during sustained motion on large HiDPI canvases.
  // Camera, labels and hit testing stay in CSS pixels. Tile arrivals and
  // hover redraws must neither start nor prolong the low-resolution pass.
  private frameDensity(width: number, height: number): number {
    const native = Math.min(window.devicePixelRatio || 1, 3);
    if (this.gpu || this.detail || native <= 1.25 || width * height * native ** 2 <= 2500000) {
      this.previousView = undefined;
      clearTimeout(this.sharpen);
      this.sharpen = undefined;
      return native;
    }
    const [x, y] = this.focus, scale = this.scale, last = this.previousView;
    if (!last || x !== last.x || y !== last.y || scale !== last.scale) {
      const now = performance.now();
      this.previousView = { x, y, scale, moved: last ? now : -Infinity };
      if (last && (this.sharpen !== undefined || now - last.moved < 80)) {
        clearTimeout(this.sharpen);
        this.sharpen = window.setTimeout(() => {
          this.sharpen = undefined;
          this.requestDraw();
        }, 100);
      }
    }
    return this.sharpen === undefined ? native : 1.25;
  }

  private draw(): void {
    const [width, height] = this.viewport;
    const dpr = this.frameDensity(width, height);
    const bufferWidth = Math.round(width * dpr);
    const bufferHeight = Math.round(height * dpr);
    if (this.canvas.width !== bufferWidth) this.canvas.width = bufferWidth;
    if (this.canvas.height !== bufferHeight) this.canvas.height = bufferHeight;
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(bufferWidth / width, bufferHeight / height);
    const visible = this.detail ? [] : this.visibleWorldSheets();
    const origin = this.toScreen([0, 0]);
    const zoom = this.pixelsPerUnit;
    const period = this.shows('terrain') ? this.hooks.lighting?.() : undefined;
    const ocean = this.shows('terrain:ocean');
    const gpuMode = this.gpu && this.gpuEligible(visible) && this.gpu.begin(bufferWidth, bufferHeight, width, height,
      `${origin}:${zoom}:${this.scale}:${bufferWidth}:${bufferHeight}:${width}:${height}:${ocean}:${this.terrainRevision}:${period}`,
      { period, ocean: ocean && this.gpu.waterEnabled ? { path: this.oceanCoast, size: this.worldSize,
        rect: [origin[0] * bufferWidth / width, origin[1] * bufferHeight / height,
          this.worldSize[0] * zoom * bufferWidth / width, this.worldSize[1] * zoom * bufferHeight / height] } : undefined });
    const gpu = gpuMode ? this.gpu : undefined;
    if (!gpu) this.gpu?.hide();
    const ground = gpuMode === 'reuse' ? undefined : gpu?.backing ?? ctx;
    if (gpu) {
      ctx.clearRect(0, 0, width, height);
      ground?.save();
      ground?.scale(bufferWidth / width, bufferHeight / height);
    }
    if (ground) {
      ground.fillStyle = WATER;
      ground.fillRect(0, 0, width, height);
    }
    this.placeLabels.clear();
    const visibleTowns = this.visibleTowns();
    const art = visibleTowns.length ? this.getArt() : undefined;
    const towns = (art ? visibleTowns : []).map(town => {
      const { plot } = town;
      const exteriors = this.effectiveTownBuildings(plot);
      for (const building of exteriors ?? plot.town.buildings) {
        const id = 'ref' in building ? building.style?.assetId : building.assetId ?? building.kind;
        const pending = id && art!.loadElevation(id);
        if (pending && !this.pendingArt.has(pending)) {
          this.pendingArt.add(pending);
          void pending.then(() => {
            if (this.pendingArt.delete(pending)) this.requestDraw();
          });
        }
      }
      const locations = exteriors ? exteriors.map(item => this.exteriorLocation(plot, item)) : plot.locations;
      return { ...town, exteriors, locations };
    }).filter(town => town.locations.length > 0);
    const roofMarkers = towns.length ? new Set(towns.filter(town => town.opacity >= .45)
      .flatMap(({ locations, plot }) => locations.flatMap(({ key }) =>
        key === plot.town.townId + '-exterior' ? [key, plot.town.townId] : [key]))) : undefined;
    const roofBounds: Bounds[] = [];
    for (const { plot, screen, cell, opacity, exteriors } of towns) {
      if (opacity < .45) continue;
      for (const { center, size } of exteriors ?? plot.town.buildings) {
        const dx = center[0] - (exteriors ? plot.town.center[0] : 0);
        const dy = center[1] - (exteriors ? plot.town.center[1] : 0);
        roofBounds.push({
          x: screen[0] + (dx - size[0] / 2) * cell,
          y: screen[1] + (dy - size[1] / 2) * cell,
          width: size[0] * cell, height: size[1] * cell,
        });
      }
    }
    const townLabels = () => towns.filter(town => town.opacity >= .72).flatMap(({ locations }) => locations);
    const paintTowns = () => {
      // Regional facility approaches remain navigable with roofs hidden.
      if (!this.shows('buildings') && this.shows('routes') && this.shows('route:walk')) {
        if (this.roads) {
          for (const {plot,screen,cell,opacity} of this.visibleTowns(true))
            this.roads.lanes(ctx,plot.town,screen,cell,opacity,undefined,this.shows('terrain') && this.shows('terrain:textures'));
          return;
        }
        ctx.save();
        for (const { town, origin, unit } of this.currentTowns()) {
          const cell = unit * zoom;
          if (cell <= 6 || town.sheetId !== 'hgss') continue;
          const [x, y] = this.toScreen(origin);
          ctx.globalAlpha = townBuildingOpacity(cell);
          for (const building of town.buildings) {
            if (!approachPads.has(building.id)) continue;
            const cx = x + building.center[0] * cell, cy = y + building.center[1] * cell;
            if (!this.visible([cx, cy], cell)) continue;
            ctx.fillStyle = '#aa956c';
            ctx.beginPath();
            ctx.roundRect(cx - cell * .82, cy - cell * .65, cell * 1.64, cell * 1.3, cell * .25);
            ctx.fill();
            ctx.fillStyle = '#e9d5a3';
            ctx.beginPath();
            ctx.roundRect(cx - cell * .74, cy - cell * .57, cell * 1.48, cell * 1.14, cell * .18);
            ctx.fill();
          }
        }
        ctx.restore();
      }
      for (const { plot, screen, cell, opacity, exteriors } of towns) {
        if (period) {
          ctx.save();
          ctx.filter = `brightness(${period === 'night' ? .53 : period === 'dusk' ? .8 : .95})`;
        }
        const lanes = this.roads;
        if (lanes && this.shows('routes') && this.shows('route:walk')) {
          this.roads!.lanes(ctx,plot.town,screen,cell,opacity,exteriors,this.shows('terrain') && this.shows('terrain:textures'));
        }
        art!.paintTownExterior(ctx, plot.town, screen, cell, opacity, this.selectedPlace, exteriors, plot.resolveCave, !lanes, this.hooks.roofBatch);
        if (period) ctx.restore();
        if (period && lightStrength(period)) art!.paintTownLights(ctx, plot.town, screen, cell, opacity * lightStrength(period), paintBeacon, exteriors,
          this.hooks.reflect?.() ? this.worldSheets.find(s=>s.id===plot.town.sheetId)?.sheet : undefined);
      }
    };

    if (this.detail) {
      for (const sheet of this.worldSheets) {
        if (!this.detail.regional || this.cachedSheet?.id !== sheet.id || !this.shows('terrain:textures')
          || !this.shows('terrain')) sheet.texture?.pause();
      }
      const { locations, coordinates, regional } = this.detail;
      const terrain = this.shows('terrain');
      if (coordinates && terrain) {
        this.drawOverviewTerrain(ctx, origin, zoom);
        ctx.fillStyle = '#202237c9';
        ctx.fillRect(0, 0, width, height);
      }
      this.paintDetail(ctx, this.detail, origin, zoom, this.viewport);
      if (terrain) {
        if (coordinates) {
          const [x, y, w, h] = this.detailArea(this.detail);
          this.drawCellGrid(ctx, [x, y], [x + w, y + h], coordinates.cell);
        } else this.drawCellGrid(ctx);
      }
      if (period) paintAtmosphere(ctx, period, this.viewport);
      if (period && this.shows('buildings') && this.cachedScene?.detail === this.detail) {
        const [x,y,w,h] = this.detailArea(this.detail);
        this.townArt?.districtLights(ctx,this.cachedScene.scene,origin[0]+x*zoom,origin[1]+y*zoom,
          w*zoom,h*zoom,lightStrength(period),paintBeacon);
      }
      paintTowns();
      const shown = locations.filter(place => !roofMarkers?.has(place.key) && this.placeVisible(place)
        && (!regional || this.scale >= 1.75 || place.record.kind === 'town' || place.key === this.selectedPlace));
      if (this.shows('places')) {
        for (const place of shown) this.drawPlace(ctx, place, 3);
        this.drawLocationLabels(ctx, towns.length ? [...townLabels(), ...shown] : shown, [...this.hudBounds, ...this.headerBounds, ...roofBounds]);
      }
      this.hooks.draw?.(ctx);
      ctx.restore();
      return;
    }

    const overview = this.scale <= 2.1;
    const terrain = this.shows('terrain');
    if (terrain && ground) {
      if (overview) this.drawOverviewTerrain(ground, origin, zoom, gpu);
      else this.drawWorldTerrain(ground, origin, zoom, this.viewport, dpr);
    }

    const patches = this.visibleSurfacePatches();
    for (const sheet of this.worldSheets) {
      if (sheet.texture && (!terrain || !this.shows('terrain:textures') || !visible.includes(sheet))) {
        sheet.texture.pause();
      }
    }
    if (!overview && ground) for (const sheet of visible) {
      this.drawWorldSheet(ground, sheet, this.toScreen(sheet.origin), zoom, dpr, gpu, gpu ? ctx : undefined);
    }
    if (gpu) {
      if (ground && period) paintAtmosphere(ground, period, this.viewport);
      ground?.restore();
      if (!gpu.finish()) {
        ctx.restore();
        // The backing and foreground were separated. Repaint synchronously
        // using the intact Canvas2D path so an incomplete GL frame never shows.
        this.draw();
        return;
      }
      if (!overview && !ground) for (const sheet of visible) {
        sheet.paint(ctx, this.toScreen(sheet.origin), zoom, this.viewport, sheet.routeOpacity(this.scale), false);
      }
      // The terrain shader cannot see roads on the transparent foreground.
      // Tint only its existing pixels, before insets, lamps and labels. These
      // blends approximate the atmosphere on stone and sand without a copy.
      if (period && period !== 'day' && !overview) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = period === 'night' ? '#081c559f' : period === 'dusk' ? '#73374f40' : '#b7cce419';
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
    }

    if (terrain || this.shows('routes') || this.shows('buildings')) for (const { entry: { patch, scene }, x, y, width, height, opacity } of patches) {
      ctx.save();
      ctx.globalAlpha = opacity;
      ctx.imageSmoothingEnabled = true;
      if (period && gpu) ctx.filter = `brightness(${period === 'night' ? .55 : period === 'dusk' ? .8 : .95})`;
      if (!this.patchImages.draw(ctx, patch, scene, [x, y, width, height], this.viewport, dpr)) {
        ctx.restore();
        continue;
      }
      this.diagnosedPatches?.add(patch.sceneId);
      if (terrain && scene.id !== 'za-lumiose-districts') {
        ctx.strokeStyle = '#cfbd92';
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(x, y, width, height);
      }
      ctx.restore();
    }

    if (!overview) for (const sheet of visible) {
      if (terrain) this.drawCellGrid(ctx, sheet.origin, sheet.end, sheet.cell);
    }

    ctx.save();
    ctx.translate(...origin);
    ctx.scale(zoom, zoom);
    if (this.shows('routes')) this.drawLinks(ctx, this.links.filter(link => this.shows('route:' + link.kind)));
    const outlineOpacity = worldRegionOutlineOpacity(this.scale);
    if (terrain && outlineOpacity > 0) {
      ctx.globalAlpha = outlineOpacity;
      if (this.hover && this.hover !== this.selected) {
        this.drawRegionOutline(ctx, this.hover, zoom, '#d4cfab', 2);
      }
      if (this.selected) {
        this.drawRegionOutline(ctx, this.selected, zoom, '#23494a', 5);
        this.drawRegionOutline(ctx, this.selected, zoom, '#f4cd81', 2.5);
      }
    }
    ctx.restore();

    if (period && !gpu) paintAtmosphere(ctx, period, this.viewport);
    if (period === 'night' && overview && this.shows('terrain:ocean')) {
      if (!this.moonWater) {
        this.moonWater = new Path2D(this.oceanCoast);
        this.moonWater.rect(0,0,...this.worldSize);
      }
      paintMoonlight(ctx,this.moonWater,this.worldSize,origin,zoom,1);
    }
    if (period && this.shows('buildings')) for (const {entry:{scene},x,y,width,height,opacity} of patches)
      this.townArt?.districtLights(ctx,scene,x,y,width,height,opacity*lightStrength(period),paintBeacon);
    paintTowns();
    if (this.shows('places')) {
      const townOpacity = worldTownMarkerOpacity(this.scale);
      for (const region of this.regions) {
        if (this.detailedRegions.has(region.record.id)) continue;
        const markerSize = (region === this.selected ? 3.2 : 2.35) * Math.max(0.8, Math.min(zoom, 1.25));
        for (const place of region.locations) this.drawPlace(ctx, place, markerSize, townOpacity);
      }
      this.drawRegionLabels(ctx);
      const labels = [...this.labels.values(), ...this.hudBounds, ...this.headerBounds];
      if (towns.length) {
        labels.push(...roofBounds);
        this.drawLocationLabels(ctx, townLabels(), labels);
      }
      for (const sheet of visible) {
        const labelsVisible = sheet.routeOpacity(this.scale) > 0.28;
        if (!labelsVisible && townOpacity === 0 && sheet.cell * zoom < 1.25 && !this.selectedPlace) continue;
        const places = this.visibleWorldPlaces(sheet);
        if (roofMarkers) for (let i = places.length - 1; i >= 0; i--) if (roofMarkers.has(places[i].key)) places.splice(i, 1);
        for (const place of places) this.drawPlace(ctx, place, 3, townOpacity);
        if (labelsVisible) this.drawLocationLabels(ctx, places, labels);
      }
      for (const { entry, opacity } of patches) if (opacity >= 0.55) {
        for (const place of entry.places) this.drawPlace(ctx, place, 3, townOpacity);
        this.drawLocationLabels(ctx, entry.places, labels);
      }
      if (this.selected && !this.detailedRegions.has(this.selected.record.id)) this.drawLocationLabels(ctx, this.selected.locations, labels);
    }
    this.hooks.draw?.(ctx);
    ctx.restore();
  }

  private drawRegionOutline(ctx: CanvasRenderingContext2D, region: PlottedRegion, zoom: number, color: string, width: number): void {
    const border = region.border;
    ctx.save();
    ctx.lineJoin = 'round';
    if (border?.clip) ctx.clip(border.clip);
    stroke(ctx, border?.land ?? region.path, color, width / zoom);
    if (border?.clip) {
      ctx.clip(border.land);
      stroke(ctx, border.seam, color, width * 2 / zoom);
    }
    ctx.restore();
  }

  private drawPlace(ctx: CanvasRenderingContext2D, place: PlottedLocation, size: number, townOpacity = 1): void {
    const town = isTown(place);
    const opacity = town ? townOpacity : 1;
    if (opacity <= 0) return;
    const screen = this.toScreen(place.point);
    if (!this.visible(screen, 9)) return;
    const alpha = opacity < 1 ? ctx.globalAlpha : undefined;
    if (alpha !== undefined) ctx.globalAlpha = alpha * opacity;
    const period = this.shows('terrain') && this.hooks.lighting?.();
    if (period && lightStrength(period)) {
      const portal = this.hooks.portalLights?.()?.has(place.key);
      if (portal || town || place.key.endsWith('-station'))
        paintBeacon(ctx, screen, portal ? 14 : 16, lightStrength(period)*.55, portal ? 'portal' : 'warm');
    }
    drawMarker(ctx, screen, size, town ? 'town' : place.record.kind);
    if (place.key === this.selectedPlace) {
      ctx.beginPath();
      ctx.arc(...screen, size + 4, 0, 2 * Math.PI);
      ctx.strokeStyle = "#f4cd81";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (alpha !== undefined) ctx.globalAlpha = alpha;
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
    ctx.font = `750 ${textSize}px ${this.labelFont('regions')}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    const regions = this.selected
      ? [this.selected, ...this.regions.filter(region => region !== this.selected)]
      : this.regions;
    const placed: Bounds[] = [];
    for (const region of regions) {
      const [anchorX, anchorY] = this.toScreen(region.label);
      if (anchorX < -4 || anchorX > viewWidth + 4 || anchorY < -textSize || anchorY > viewHeight) continue;
      const name = this.hooks.label?.(region.record.id, region.record, 'regions') ?? region.record.name;
      const width = Math.min(viewWidth - 8, this.textWidth(ctx, name) + 12);
      const x = Math.min(viewWidth - width / 2 - 4, Math.max(width / 2 + 4, anchorX));
      const y = Math.min(viewHeight - textSize - 5, Math.max(3, anchorY));
      const height = textSize + 8;
      const bounds = regionLabel({x:x-width/2, y:y-3, width, height}, viewHeight,
        this.scale <= 1.05, placed, this.hudBounds);
      if (!bounds) continue;
      ctx.lineJoin = "round";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#24494a";
      ctx.strokeText(name, bounds.x + width / 2, bounds.y + 3, width - 12);
      ctx.fillStyle = region === this.selected ? "#ffdb88" : "#f2e6be";
      ctx.fillText(name, bounds.x + width / 2, bounds.y + 3, width - 12);
      this.labels.set(region, bounds);
      placed.push(bounds);
    }
  }

  private drawLocationLabels(ctx: CanvasRenderingContext2D, locations: readonly PlottedLocation[], occupied: Bounds[]): void {
    const [viewWidth] = this.viewport;
    const textSize = Math.max(10, Math.min(13, viewWidth / 65));
    const height = textSize + 5;
    const maxWidth = Math.floor(viewWidth * .65);
    const anchors: LabelAnchor[] = [];
    const visible: { place: PlottedLocation; name: string; font: string }[] = [];
    let face = '';
    const styles = new Map<string, { language?: string; font: string }>();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (const place of locations) {
      const screen = this.toScreen(place.labelPoint ?? place.point);
      if (!this.visible(screen, 8)) continue;
      const route = place.record.kind === 'route';
      const layer = route ? place.layers?.find(layer => this.shows(layer)) ?? 'routes' : place.record.kind === 'building' ? 'buildings' : 'places';
      let style = styles.get(layer);
      if (!style) {
        style = { language: this.hooks.language?.(layer), font: `600 ${textSize}px ${this.labelFont(layer)}` };
        styles.set(layer, style);
      }
      const { language, font } = style;
      let label = this.placeText.get(place);
      if (!label || label.language !== language || label.font !== font) {
        if (face !== font) ctx.font = face = font;
        const text = this.hooks.label?.(place.key, place.record, layer) ?? place.record.name;
        const name = route ? text.split(/[（(]/)[0] : text;
        label = { language, font, name, width: Math.ceil(this.textWidth(ctx, name)) + 9 };
        this.placeText.set(place, label);
      }
      // Keep the paired suspension towers clear even when the translated
      // bridge name extends beyond the distance between the two piers.
      let y = screen[1];
      if (this.roads && place.key === 'unova/skyarrow-bridge') {
        const px = (this.detail?.regional ? CELL_PIXELS : this.worldSheets.find(s => s.id === 'black-white')?.cell ?? 0) * this.pixelsPerUnit;
        if (px > 4) {
          const reach = 2.1 * px + 2;
          occupied.push({ x: screen[0] - 23*px, y: y-reach, width: 46*px, height: 2*reach });
          y -= reach + height/2 + 3;
        }
      }
      anchors.push([screen[0], y, Math.min(maxWidth, label.width)]);
      visible.push({ place, name: label.name, font });
    }
    if (!anchors.length) return;
    const layout = this.geometryRender.layout(anchors, occupied, this.viewport, height);
    for (const [x, y] of anchors) occupied.push({ x: x - 6, y: y - 6, width: 12, height: 12 });
    for (const [i, bounds] of layout.entries()) {
      if (!bounds) continue;
      occupied.push(bounds);
      const { place, name, font } = visible[i];
      if (face !== font) ctx.font = face = font;
      this.placeLabels.set(place, bounds);
      const selected = place.key === this.selectedPlace;
      ctx.fillStyle = selected ? '#345b52' : '#294d4b';
      ctx.fillRect(bounds.x, bounds.y, bounds.width, height);
      ctx.strokeStyle = selected ? '#f4cd81' : '#acc0a0';
      ctx.lineWidth = 1;
      ctx.strokeRect(bounds.x + 0.5, bounds.y + 0.5, bounds.width - 1, height - 1);
      ctx.fillStyle = "#f6e9c3";
      ctx.fillText(name, bounds.x + 4, bounds.y + height / 2, bounds.width - 9);
    }
  }

  private labelFont(layer: string): string {
    return this.hooks.language?.(layer) === 'ja' ? '"Hiragino Sans", "Yu Gothic", ' + SANS : SANS;
  }

  private textWidth(ctx: CanvasRenderingContext2D, label: string): number {
    const key = ctx.font + '\n' + label;
    let width = this.textWidths.get(key);
    if (width === undefined) {
      if (this.textWidths.size === 2048) this.textWidths.clear();
      width = ctx.measureText(label).width;
      this.textWidths.set(key, width);
    }
    return width;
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
    const [left, top] = this.toWorld([-8, -8]);
    const [right, bottom] = this.toWorld([this.viewport[0] + 8, this.viewport[1] + 8]);
    return sheet.locations.filter(place => (pixels >= 1.25 || isTown(place) || place.key === this.selectedPlace)
      && place.point[0] >= left && place.point[0] <= right && place.point[1] >= top && place.point[1] <= bottom
      && this.placeVisible(place));
  }

  private placeVisible(place: PlottedLocation): boolean {
    return this.shows('places') && (!place.layers || (this.shows('routes') && place.layers.some(layer => this.shows(layer))));
  }

  private placeAt(screen: Point): PlottedLocation | undefined {
    const building = this.buildingAt(screen);
    if (building) return building;
    if (!this.shows('places')) return;
    for (const [place, box] of this.placeLabels) {
      if (containsPoint(box, screen) && this.placeVisible(place) && (place.record.kind !== 'building' || this.shows('buildings'))) return place;
    }
    const selected = this.selected;
    const [x, y] = this.toWorld(screen);
    const zoom = this.pixelsPerUnit;
    const radius = 8 / zoom;
    let hit: PlaceHit<PlottedLocation> = { distance: radius * radius };
    const townsClickable = Boolean(this.detail) || worldTownMarkerOpacity(this.scale) >= 0.25;
    const [left, top] = this.toWorld([-8, -8]);
    const [right, bottom] = this.toWorld([this.viewport[0] + 8, this.viewport[1] + 8]);
    const visible = (place: PlottedLocation) => this.placeVisible(place);
    const visit = (places: readonly PlottedLocation[], sheet?: AtlasMap['worldSheets'][number]) => {
      const townsOnly = Boolean(sheet && sheet.cell * zoom < 1.25 || this.detail?.regional && this.scale < 1.75);
      hit = nearestPlace(places, [x, y], radius, hit, visible, townsClickable, townsOnly, this.selectedPlace,
        sheet ? [left, top, right, bottom] : undefined);
    };
    if (this.detail) visit(this.detail.locations);
    else {
      for (const { patch, places } of this.surfacePatches.values()) {
        if (patch.kind === 'inset' && containsWorld(patch.bounds, [x, y])
          && surfacePatchOpacity(patch.bounds, this.viewport, zoom) >= 0.55) visit(places);
      }
      for (const sheet of this.worldSheets) {
        if (x + radius < sheet.origin[0] || x - radius > sheet.end[0]
          || y + radius < sheet.origin[1] || y - radius > sheet.end[1]) continue;
        visit(sheet.locations, sheet);
      }
      if (selected && !this.detailedRegions.has(selected.record.id)) visit(selected.locations);
    }
    return hit.place;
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
