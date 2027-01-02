import { packRenderer } from '../typescript/renderer-columns.ts';
import { createHash } from 'node:crypto';
import type { TerrainAssetsManifest } from './sync-terrain.ts';
import { buildTownBuildings } from './build-town-buildings.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';
import { EditorWasmEngine } from '../typescript/editor-wasm.ts';
import type { MapOverrideV1 } from '../typescript/map-override.ts';
import { ensureEditorWasm } from './vector-editor.ts';
import { buildSurfaceDetails } from './build-surface-details.ts';
import { projectSurfacePatch } from '../typescript/surface-detail.ts';
import { mapLocaleSource } from './build-map-locales.ts';
import { bakedSheetIds, sheetInput } from './sheet-input.ts';
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { closeupCoverage } from '../typescript/sheet-texture.ts';
import { hasErrorCode } from './node-error.ts';
import type { Atlas, Terrain } from '../typescript/map.ts';
import { validateTerrainStyle, type TerrainStyle } from '../typescript/terrain-style.ts';
import { TERRAIN_MOTIFS } from '../typescript/terrain-motifs.ts';
import { worldSheetTransform } from '../typescript/world-projection.ts';
import type { WorldSheetData } from '../typescript/world-sheets.ts';
import type { TileScene } from '../typescript/scene.ts';
import type { RegionalSheet } from '../typescript/regional.ts';
import type { AtlasFeature, AtlasLayer, AtlasManifestV1, AtlasTransfer, Bounds, Point, ViewMetadata, ViewRef } from '../typescript/atlas-types.ts';
import type { RouteGraph } from '../typescript/route-planning.ts';

type PublishedView = ViewMetadata & { sheet?: string; tiles?: string; transfers?: AtlasTransfer[] };
type Feature = Omit<AtlasFeature, 'placements' | 'sources'> & {
  placements: AtlasFeature['placements'][number][];
  sources: string[];
};

type Edition = Omit<RouteGraph, 'transfers' | 'places'> & {
  edition: string;
  regions: string[];
  places: readonly { id: string; en: string; name: string; kind: string; source: string }[];
  indexed?: readonly { id: string; en: string; name: string; source: string }[];
};
type Endpoint = { view: ViewRef; feature: string; node: string };
type Transfer = { id: string; editionId: string; edge: string; from: Endpoint; to: Endpoint; reverseId: string; names?: AtlasTransfer['names'] };
type LayerEndpoint = Pick<Endpoint, 'view' | 'feature'>;
type LayerPassage = {
  id: string;
  mode: string;
  names: NonNullable<AtlasTransfer['names']>;
  from: LayerEndpoint;
  to: LayerEndpoint;
  returnNames?: NonNullable<AtlasTransfer['names']>;
  returnMode?: string;
  returnFrom?: string;
  source: string;
  requires: string[];
  returnRequires?: string[];
};

const CORE_LAYERS: AtlasLayer[] = [
  { id: 'terrain', names: { en: 'Terrain', zh: '地形' } },
  { id: 'terrain:textures', parent: 'terrain', names: { en: 'Textures', zh: '地形纹理' } },
  { id: 'places', names: { en: 'Places', zh: '地点' } },
  { id: 'routes', names: { en: 'Routes', zh: '线路' } },
  { id: 'annotations', names: { en: 'Annotations', zh: '注记' } },
];

const MODE_NAMES: Record<string, [string, string]> = {
  land: ['Land', '陆路'], walk: ['Walk', '步行'], trail: ['Mountain trail', '山路'], surf: ['Surf', '冲浪'],
  bike: ['Cycle', '自行车'], cave: ['Cave', '洞内'], rail: ['Rail', '铁路'], ferry: ['Ferry', '渡船'],
  portal: ['Portal', '传送'], air: ['Air', '空路'], cable_car: ['Cable car', '缆车'],
  dive: ['Dive', '潜水'], underwater: ['Underwater', '水下'],
  dig: ['Explorer Kit', '探险套装'], descent: ['Descent', '下行通道'], elevator: ['Elevator', '电梯'],
};

function mapLayers(modes: string[]): AtlasLayer[] {
  return [...CORE_LAYERS, ...[...new Set(modes)].sort().map(mode => {
    const [en, zh] = MODE_NAMES[mode] ?? [mode, mode];
    return { id: 'route:' + mode, parent: 'routes', names: { en, zh } };
  })];
}

const viewId = (view: ViewRef) => view.kind === 'world' ? 'world' : view.kind === 'region' ? view.sheetId : view.sceneId;
const sameView = (a: ViewRef, b: ViewRef) => a.kind === b.kind && viewId(a) === viewId(b);
const encodeEndpoint = (end: LayerEndpoint) => ({ view: end.view, feature: { namespace: 'pokeco', id: end.feature } });

async function publishSheetPyramid(
  assets: string,
  pyramid: URL,
  worldSheets: readonly WorldSheetData[],
  style: TerrainStyle,
  townBuildings: readonly TownExterior[],
  sheetId: string,
): Promise<void> {
  const input = sheetInput(worldSheets, style, townBuildings, sheetId);
  if (input.review) {
    const { places, segments, layers, size } = worldSheets.find(s => s.id === sheetId)!.sheet;
    await writeFile(join(assets, 'platinum-review.json'), JSON.stringify({
      ...input.review, places, segments, layers, size,
    }));
  }
  const manifestText = await readFile(new URL('manifest.json', pyramid), 'utf8')
    .catch(error => { if (!hasErrorCode(error, 'ENOENT')) throw error; });
  if (!manifestText) {
    const message = `Missing ${sheetId} terrain assets. Run node scripts/sync-terrain.ts --restore.`;
    if (process.env.CI) throw new Error(message);
    console.warn(message + ' Using vectors locally.');
    return;
  }
  const { version, tile, pad, hash, levels } = JSON.parse(manifestText);
  if (version !== 1 || tile !== 512 || pad !== 16 || JSON.stringify(levels) !== '[1,2,4,8]') {
    throw new Error(`Unsupported ${sheetId} texture format`);
  }
  // A legacy archive can be re-keyed only for its exact immutable metadata.
  // The next pack writes the paint-only hash directly and drops this migration.
  let expectedHash = hash;
  if (sheetId === 'emerald' && input.hash !== hash) {
    const text = await readFile(new URL('../assets-manifest.json', pyramid), 'utf8')
      .catch(error => { if (!hasErrorCode(error, 'ENOENT')) throw error; });
    const index: TerrainAssetsManifest | undefined = text ? JSON.parse(text) : undefined;
    const digest = createHash('sha256').update(manifestText).digest('hex');
    const pack = index?.packages.find(pkg => pkg.target === sheetId && pkg.files['manifest.json']?.sha256 === digest);
    if (pack?.paintHash) expectedHash = pack.paintHash;
  }
  if (input.hash !== expectedHash) {
    const message = `Stale ${sheetId} imagery. Run node scripts/bake-hgss.ts --sheet ${sheetId} and rebuild.`;
    if (process.env.CI) throw new Error(message);
    console.warn(message + ' Using vectors locally.');
    return;
  }
  const sheet = worldSheets.find(item => item.id === sheetId)!;
  sheet.pyramid = { version, tile, pad, levels };
  const destination = join(assets, 'terrain', sheetId);
  await cp(pyramid, destination, { recursive: true, filter: source => basename(source) !== 'closeup' });
  if (sheetId !== 'hgss' && sheetId !== 'platinum') return;
  const closeup = await readFile(new URL('closeup/manifest.json', pyramid), 'utf8')
    .catch(error => { if (!hasErrorCode(error, 'ENOENT')) throw error; });
  if (!closeup) {
    if (process.env.CI) throw new Error('Missing ' + sheetId + ' close-up package');
    return;
  }
  const coverage = closeupCoverage(JSON.parse(closeup), sheet.sheet.size, input.hash);
  if (!coverage) {
    const message = `Stale or invalid ${sheetId} close-up coverage.`;
    if (process.env.CI) throw new Error(message);
    console.warn(message + ' Keeping v1 tiles.');
    return;
  }
  const output = join(destination, 'closeup');
  for (const density of [16, 32]) {
    const folder = join(output, String(density));
    await mkdir(folder, { recursive: true });
    for (const { x, y, size } of coverage.patches) {
      for (let row = y * density; row < (y + size) * density; row += tile) {
        for (let col = x * density; col < (x + size) * density; col += tile) {
          const file = col + '-' + row + '.webp';
          await cp(new URL('closeup/' + density + '/' + file, pyramid), join(folder, file));
        }
      }
    }
  }
  await writeFile(join(output, 'manifest.json'), closeup);
  sheet.pyramid.closeup = coverage;
}

export async function loadSheetOverrides(
  worldDirectory: URL,
  options: { applyOverrides?: boolean; isCI?: boolean } = {},
): Promise<{ overrides: Map<string, MapOverrideV1>; engine: EditorWasmEngine | null }> {
  const overridesDir = new URL('../overrides/', worldDirectory);
  const overrideFiles = (await readdir(overridesDir).catch(error => {
    if (hasErrorCode(error, 'ENOENT')) return [] as string[];
    throw error;
  })).filter(file => file.endsWith('.override.json')).sort();
  if ((options.isCI ?? Boolean(process.env.CI)) && overrideFiles.length > 0) {
    throw new Error(`Unexpected local map overrides in CI: ${overrideFiles.join(', ')}`);
  }
  const overrides = new Map<string, MapOverrideV1>();
  if (!options.applyOverrides || overrideFiles.length === 0) {
    return { overrides, engine: null };
  }
  const wasmPath = await ensureEditorWasm();
  const buf = await readFile(wasmPath);
  const engine = await EditorWasmEngine.fromBytes(
    new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
  );
  for (const file of overrideFiles) {
    const sheetId = file.slice(0, -'.override.json'.length);
    const parsed = JSON.parse(await readFile(new URL(file, overridesDir), 'utf8'));
    if (!engine.validateOverride(parsed) || parsed.sheetId !== sheetId) {
      throw new Error(`Invalid override file data/overrides/${file}`);
    }
    overrides.set(sheetId, parsed);
  }
  return { overrides, engine };
}

export async function buildAtlasCatalog(
  assets: string,
  atlas: Atlas,
  scenes: readonly TileScene[],
  worldDirectory: URL,
  terrainDirectory?: URL,
  options: { applyOverrides?: boolean } = {},
): Promise<void> {
  const { overrides: overrideBySheet, engine: editorEngine } = await loadSheetOverrides(worldDirectory, options);
  const locales = await mapLocaleSource(worldDirectory, atlas);
  const world: ViewRef = { kind: 'world' };
  const views: PublishedView[] = [{
    view: world, names: { en: 'World atlas', zh: '世界总览' }, regions: atlas.regions.map(region => region.id),
    bounds: [0, 0, ...atlas.logical_size], coverage: 'schematic', layers: mapLayers(atlas.links.map(link => link.kind)),
  }];
  const features = new Map<string, Feature>();
  const terrain = JSON.parse(await readFile(join(assets, 'terrain.json'), 'utf8')) as Terrain;
  const regionNames = new Map(atlas.regions.map(region => [region.id, { en: region.en, zh: region.name }]));
  function record(id: string, en: string, zh: string, kind: string, source: string, coverage: string): Feature {
    const feature = features.get(id) ?? {
      ref: { namespace: 'pokeco', id }, names: { en, zh }, kind, sources: [], coverage, placements: [],
    };
    if (source && !feature.sources.includes(source)) feature.sources.push(source);
    features.set(id, feature);
    return feature;
  }
  for (const region of atlas.regions) {
    const root = record(region.id, region.en, region.name, region.role, region.source, region.coverage);
    if (region.placement) {
      const [x, y, w, h] = region.placement;
      const [u, v] = terrain[region.id]?.label ?? [0.5, 0.5];
      root.placements.push({ view: world, anchor: [x + w * u, y + h * v], bounds: [x, y, x + w, y + h] });
    }
    for (const location of region.locations) {
      const entry = record(region.id + '/' + location.id, location.en, location.name, location.kind, region.source, region.coverage);
      if (region.placement) {
        const [x, y, w, h] = region.placement;
        entry.placements.push({ view: world, anchor: [x + w * location.point[0], y + h * location.point[1]] });
      }
    }
  }
  const editionDirectory = new URL('editions/', worldDirectory);
  const editions = await Promise.all((await readdir(editionDirectory)).filter(file => file.endsWith('.json')).sort().map(async file =>
    JSON.parse(await readFile(new URL(file, editionDirectory), 'utf8')) as Edition));
  for (const edition of editions) {
    for (const place of edition.places) record(place.id, place.en, place.name, place.kind, edition.sources[place.source], 'catalogued');
    for (const note of edition.indexed ?? []) record(note.id, note.en, note.name, 'landmark', edition.sources[note.source], 'catalogued');
  }
  const worldSheetConfig = JSON.parse(await readFile(new URL('world-sheets.json', worldDirectory), 'utf8')) as Record<string, { cuts: number[] }>;
  const worldSheets: WorldSheetData[] = [];
  for (const filename of (await readdir(join(assets, 'regions'))).filter(file => file.endsWith('.json')).sort()) {
    const path = 'regions/' + filename;
    const sheetId = filename.slice(0, -5);
    const view: ViewRef = { kind: 'region', sheetId };
    let sheet = JSON.parse(await readFile(join(assets, path), 'utf8')) as RegionalSheet;
    const sheetOverride = overrideBySheet.get(sheetId);
    if (sheetOverride && editorEngine) {
      // Apply place & route overrides BEFORE building views, catalog features, and coverage
      const merged = editorEngine.loadSession(sheetId, sheet, [], { ...sheetOverride, buildings: [] });
      sheet = merged.sheet;
      await writeFile(join(assets, path), JSON.stringify(sheet));
    }
    const config = worldSheetConfig[sheetId];
    const registration = config && worldSheetTransform(sheet, atlas.regions);
    if (registration) {
      const { cuts } = config;
      if (!Array.isArray(cuts) || cuts.length !== sheet.regions.length - 1 || cuts.some((x, i) =>
        !Number.isInteger(x) || x <= (cuts[i - 1] ?? 0) || x >= sheet.size[0])
        || sheet.regions.some(id => !atlas.regions.find(region => region.id === id)?.placement)
        || sheet.regions.some(id => worldSheets.some(item => item.sheet.regions.includes(id)))) {
        throw new Error('Invalid continuous world sheet: ' + sheetId);
      }
      const [left, top] = registration.project([0, 0]);
      const [right, bottom] = registration.project(sheet.size);
      if (left < 0 || top < 0 || right > atlas.logical_size[0] || bottom > atlas.logical_size[1]) {
        throw new Error('Continuous sheet exceeds the world bounds: ' + sheetId);
      }
      worldSheets.push({ id: sheetId, cuts, sheet });
      for (const [index, id] of sheet.regions.entries()) {
        const [west] = registration.project([cuts[index - 1] ?? 0, 0]);
        const [east] = registration.project([cuts[index] ?? sheet.size[0], 0]);
        features.get(id)!.placements[0].bounds = [west, top, east, bottom];
      }
      for (const feature of features.values()) {
        const region = feature.ref.id.split('/')[0];
        if (feature.ref.id.includes('/') && sheet.regions.includes(region)) {
          feature.placements = feature.placements.filter(({ view }) => view.kind !== 'world');
        }
      }
    }
    const names = {
      en: sheet.regions.map(id => regionNames.get(id)?.en ?? id).join(' – '),
      zh: sheet.regions.map(id => regionNames.get(id)?.zh ?? id).join('—'),
    };
    views.push({ view, edition: sheet.edition, regions: sheet.regions, names, bounds: [0, 0, ...sheet.size],
      coverage: 'schematic', layers: mapLayers([...sheet.segments.map(segment => segment.mode), ...(sheet.dive_points.length ? ['dive'] : [])]), sheet: path, tiles: 'regions/' + sheetId + '/' });
    for (const item of sheet.places) {
      const feature = record(item.id, item.en, item.name, item.kind, item.url, 'schematic');
      const segments = sheet.segments.filter(segment => segment.feature === item.id);
      const points = segments.flatMap(segment => segment.points.map(cellCenter));
      if (points.length) points.push(cellCenter(item.cell));
      const bounds: Bounds | undefined = points.length
        ? [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])),
          Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))] : undefined;
      const layers = [...new Set(segments.map(segment => 'route:' + segment.mode))];
      if (item.kind === 'connector' && sheet.dive_points.some(point => point[0] === item.cell[0] && point[1] === item.cell[1])) layers.push('route:dive');
      feature.placements.push({ view, anchor: cellCenter(item.cell), bounds, layers: layers.length ? layers : ['places'] });
      if (registration) {
        const anchor = registration.project(cellCenter(item.cell));
        const projected: Bounds | undefined = bounds && [
          ...registration.project([bounds[0], bounds[1]]), ...registration.project([bounds[2], bounds[3]]),
        ];
        feature.placements.push({ view: world, anchor, bounds: projected, layers: layers.length ? layers : ['places'] });
        if (item.overview && item.overview !== item.id) {
          features.get(item.overview)?.placements.push({ view: world, anchor });
        }
      }
      if (item.overview && item.overview !== item.id) {
        features.get(item.overview)?.placements.push({ view, anchor: cellCenter(item.cell) });
      }
    }
  }
  const style = JSON.parse(await readFile(new URL('terrain-style.json', worldDirectory), 'utf8')) as TerrainStyle;
  let { towns: townBuildings, coverage: townCoverage } = await buildTownBuildings(worldDirectory, atlas, worldSheets, style);
  if (editorEngine && overrideBySheet.size > 0) {
    for (const worldSheet of worldSheets) {
      const sheetOverride = overrideBySheet.get(worldSheet.id);
      if (!sheetOverride?.buildings?.length) continue;
      const merged = editorEngine.loadSession(worldSheet.id, worldSheet.sheet, townBuildings, {
        schemaVersion: 1,
        sheetId: worldSheet.id,
        buildingTypes: sheetOverride.buildingTypes,
        buildings: sheetOverride.buildings,
      });
      townBuildings = merged.towns;
    }
  }
  if (terrainDirectory) {
    for (const id of bakedSheetIds) {
      await publishSheetPyramid(assets, new URL(id + '/', terrainDirectory), worldSheets, style, townBuildings, id);
    }
  }
  const buildingLayer = { id: 'buildings', names: { en: 'Town buildings', zh: '城镇建筑', ja: '町の建物' } };
  for (const town of townBuildings) {
    const regional: ViewRef = { kind: 'region', sheetId: town.sheetId };
    const regionalMetadata = views.find(({ view }) => sameView(view, regional))!;
    if (!regionalMetadata.layers?.some(layer => layer.id === buildingLayer.id)) {
      regionalMetadata.layers = [...(regionalMetadata.layers ?? []), buildingLayer];
    }
    for (const building of town.buildings) {
      const feature = record(building.id, building.names.en, building.names.zh, 'building', building.source, 'schematic');
      feature.names = { ...feature.names, ja: building.names.ja };
      for (const [view, center, unit] of [[regional, town.center, 1], [world, town.world, town.cell]] as const) {
        const anchor: Point = [center[0] + building.center[0] * unit, center[1] + building.center[1] * unit];
        const halfWidth = building.size[0] * unit / 2;
        const halfHeight = building.size[1] * unit / 2;
        const bounds: Bounds = [anchor[0] - halfWidth, anchor[1] - halfHeight, anchor[0] + halfWidth, anchor[1] + halfHeight];
        const placement = feature.placements.find(spot => sameView(spot.view, view));
        if (placement) {
          placement.bounds = bounds;
          placement.layers = [...new Set([...(placement.layers ?? ['places']), 'buildings'])];
        } else feature.placements.push({ view, anchor, bounds, layers: ['buildings'] });
      }
    }
  }
  const surfacePatches = await buildSurfaceDetails(worldDirectory, atlas, scenes, worldSheets);
  const patches = new Map(surfacePatches.map(patch => [patch.sceneId, patch]));
  for (const scene of scenes) {
    const view: ViewRef = { kind: 'scene', sceneId: scene.id };
    let bounds: Bounds = [0, 0, ...scene.size];
    let coordinates: ViewMetadata['coordinates'];
    if (scene.grid) {
      const { origin, sheetId } = scene.grid;
      const registered = worldSheets.find(sheet => sheet.id === sheetId);
      if (!registered || scene.edition !== registered.sheet.edition
        || !scene.regions.every(region => registered.sheet.regions.includes(region))
        || origin.some((coordinate, axis) => !Number.isInteger(coordinate) || coordinate < 0
          || coordinate + scene.size[axis] > registered.sheet.size[axis])) {
        throw new Error('Invalid scene grid registration: ' + scene.id);
      }
      const { project, cell } = worldSheetTransform(registered.sheet, atlas.regions);
      const start = project(origin);
      bounds = [...start, ...project([origin[0] + scene.size[0], origin[1] + scene.size[1]])];
      coordinates = { kind: 'world', sheetId, origin: start, cell };
    }
    const patch = patches.get(scene.id);
    const surfaceDetail = patch && { kind: patch.kind, bounds: patch.bounds, sheetId: patch.sheetId };
    if (patch?.kind === 'inset') {
      features.get(scene.regions[0])!.placements.push({ view: world, bounds: patch.bounds, anchor: projectSurfacePatch(patch, [0.5, 0.5]) });
    }
    const layers = mapLayers(scene.routes.map(route => route.kind));
    if (scene.layers.some(layer => layer.terrain === 'roof')) layers.push(buildingLayer);
    views.push({ view, edition: scene.edition, regions: scene.regions, names: { en: scene.en, zh: scene.name }, bounds,
      coverage: 'schematic', layer: scene.layer, coordinates, surfaceDetail, layers });
    for (const spot of scene.places) {
      const feature = features.get(spot.location)!;
      const [x, y] = cellCenter(spot.cell);
      const anchor: Point = coordinates ? [bounds[0] + x * coordinates.cell, bounds[1] + y * coordinates.cell] : [x, y];
      feature.placements.push({ view, anchor });
      if (patch?.kind === 'inset') {
        feature.placements.push({ view: world, anchor: projectSurfacePatch(patch, [x / scene.size[0], y / scene.size[1]]), layers: ['places'] });
      }
      if (feature.coverage === 'catalogued') feature.coverage = 'schematic';
      for (const source of scene.sources) if (!feature.sources.includes(source)) feature.sources.push(source);
    }
  }
  const transfers = await registerAtlasTransfers(worldDirectory, editions, views, features, world);
  if (worldSheets.length !== Object.keys(worldSheetConfig).length) {
    throw new Error('Continuous world sheet configuration refers to an unknown compiled sheet');
  }
  views[0].transfers = views.flatMap(record => (record.view.kind === 'region' && worldSheets.some(sheet => sheet.id === viewId(record.view)))
    || record.surfaceDetail?.kind === 'inset'
    ? (record.transfers ?? []).map(transfer => ({ ...transfer, from: { ...transfer.from, view: world } })) : []);
  const worldLayers = mapLayers([
    ...atlas.links.map(link => link.kind),
    ...worldSheets.flatMap(({ sheet }) => [
      ...sheet.segments.map(segment => segment.mode), ...(sheet.dive_points.length ? ['dive'] : []),
    ]),
    ...views[0].transfers.map(transfer => transfer.mode),
    ...scenes.filter(scene => !scene.layer).flatMap(scene => scene.routes.map(({ kind }) => kind === 'land' ? 'walk' : kind)),
  ]);
  for (const view of views.slice(1)) {
    for (const transfer of view.transfers ?? []) {
      if (!view.layers?.some(layer => layer.id === 'route:' + transfer.mode)) {
        view.layers = [...view.layers ?? [], ...mapLayers([transfer.mode]).slice(CORE_LAYERS.length)];
      }
    }
  }
  worldLayers.splice(2, 0, {
    id: 'terrain:ocean', parent: 'terrain', names: { en: 'Ocean texture', zh: '海洋纹理' },
  });
  views[0].layers = townBuildings.length ? [...worldLayers, buildingLayer] : worldLayers;
  const habitats = JSON.parse(await readFile(new URL('vegetation.json', worldDirectory), 'utf8')) as {sheet:string}[];
  const sheetsWithGrass = new Set(habitats.map(r => r.sheet));
  const vegetation = { id: 'terrain:vegetation', parent: 'terrain', visible: false,
    names: { zh: '草丛与花田', en: 'Grass & flowers', ja: '草むらと花畑' } };
  const winter = { id: 'terrain:unova-winter', parent: 'terrain', visible: false,
    names: { zh: '雪花湿地与8号道路 · 冬季', en: 'Icirrus Moor & Route 8 · Winter', ja: 'セッカの湿原・8番道路の冬' } };
  for (const record of views) {
    if (record.view.kind === 'world' || (record.view.kind === 'region' && sheetsWithGrass.has(record.view.sheetId)))
      record.layers = [...record.layers ?? [], vegetation];
    if (record.view.kind === 'world' || (record.view.kind === 'region' && record.view.sheetId === 'black-white'))
      record.layers = [...record.layers ?? [], winter];
  }
  validateTerrainStyle(style, [
    'world',
    ...atlas.regions.filter(region => region.placement).map(region => 'region:' + region.id),
    ...views.flatMap(({ view }) => view.kind === 'region' ? ['sheet:' + view.sheetId]
      : view.kind === 'scene' ? ['scene:' + view.sceneId] : []),
  ], TERRAIN_MOTIFS);
  const { japanese, nameSources, unresolvedViews, unresolved } = localizeAtlasCatalog(locales, views, features);
  const labeledScenes = scenes.map(scene => {
    const featureLabels = Object.fromEntries(scene.places.map(({ location }) => {
      const { names, kind } = features.get(location)!;
      return [location, { name: names.zh, en: names.en, kind }];
    }));
    return { ...scene, featureLabels };
  });
  await writeRouteGraphs(assets, editions, transfers);
  const patchedScenes = new Set(surfacePatches.map(patch => patch.sceneId));
  const rendererScenes = labeledScenes.map(scene => patchedScenes.has(scene.id)
    ? scene : { ...scene, layers: [], routes: [], sources: [] });
  await mkdir(join(assets, 'compact'), { recursive: true });
  // Region labels must paint even while the full Japanese dictionary is in flight.
  const regionNamesJa = Object.fromEntries(atlas.regions.filter(region => region.placement)
    .map(({ id }) => [id, japanese[id]]));
  const bootstrap = { atlas, regionNamesJa, terrain, scenes: rendererScenes, worldSheets, surfacePatches, townBuildings, terrainStyle: style, views };
  await Promise.all([
    writeFile(join(assets, 'compact/renderer.json'), JSON.stringify(packRenderer(bootstrap))),
    writeFile(join(assets, 'terrain-style.json'), JSON.stringify(style)),
    writeFile(join(assets, 'world-sheets.json'), JSON.stringify(worldSheets)),
    writeFile(join(assets, 'views.json'), JSON.stringify(views)),
    writeFile(join(assets, 'scenes.json'), JSON.stringify(labeledScenes)),
    writeFile(join(assets, 'japanese.json'), JSON.stringify(japanese)),
    writeFile(join(assets, 'renderer.json'),
      JSON.stringify(bootstrap)),
    writeFile(join(assets, 'map-language-coverage.json'), JSON.stringify({ nameSources, unresolvedViews, unresolved })),
    writeFile(join(assets, 'town-building-coverage.json'), JSON.stringify(townCoverage)),
    // Off the renderer's fetch path. Keep schematic anchors distinct from
    // an independently verified count of doors in the original game.
    writeFile(join(assets, 'exterior-audit.json'), JSON.stringify({
      unmappedSettlements: townCoverage.filter(row => !row.mappedExteriors).map(row => row.sheetId + '/' + row.townId),
      sites: townBuildings.map(({sheetId, townId, center, buildings}) => ({
        sheetId, townId, center,
        scope: townCoverage.some(row => row.sheetId === sheetId && row.townId === townId) ? 'settlement' : 'field',
        expectedInGame: null,
        buildings: buildings.map(({id, kind, center: [dx, dy], size, source}) => ({
          id, kind, source, size, center: [center[0] + dx, center[1] + dy],
          schematicThreshold: [center[0] + dx, center[1] + dy + size[1] / 2],
        })),
      })),
    })),
    writeFile(join(assets, 'catalog.json'), JSON.stringify([...features.values()])),
  ]);
}

async function registerAtlasTransfers(worldDirectory: URL, editions: readonly Edition[], views: PublishedView[],
  features: ReadonlyMap<string, Feature>, world: ViewRef): Promise<Transfer[]> {
  const transfers = JSON.parse(await readFile(new URL('view-transfers.json', worldDirectory), 'utf8')) as Transfer[];
  const ids = new Set<string>();
  for (const transfer of transfers) {
    const { id, reverseId, from, to, names } = transfer;
    const edition = editions.find(item => item.id === transfer.editionId);
    const way = edition?.ways.find(item => item.feature === transfer.edge);
    const path = way?.paths.find(path => path.nodes.some((node, index) => index > 0
      && ((node === to.node && path.nodes[index - 1] === from.node && path.direction !== 'unreviewed')
        || (node === from.node && path.nodes[index - 1] === to.node && path.direction === 'both'))));
    const sourceId = edition?.places.find(place => place.id === transfer.edge)?.source;
    const source = sourceId && edition?.sources[sourceId];
    const start = views.find(view => sameView(view.view, from.view));
    const reverse = transfers.find(item => item.id === reverseId);
    const finish = views.find(view => sameView(view.view, to.view));
    const anchor = (endpoint: Endpoint, view?: PublishedView) => features.get(endpoint.feature)?.placements
      .find(spot => sameView(spot.view, view?.coordinates ? endpoint.view : world))?.anchor;
    function endpointMatches(endpoint: Endpoint): boolean {
      const node = edition?.nodes.find(item => item.id === endpoint.node);
      const target = views.find(view => sameView(view.view, endpoint.view));
      return Boolean(node && target
        && (node.layer ?? 'surface') === (target.layer ?? 'surface')
        && (node.place ?? transfer.edge) === endpoint.feature
        && features.get(endpoint.feature)?.placements.some(spot => sameView(spot.view, endpoint.view)));
    }
    if (ids.has(id) || !start || path?.mode !== 'dive' || !source || !reverse || sameView(from.view, to.view)
      || reverse.reverseId !== id || reverse.from.feature !== to.feature || reverse.to.feature !== from.feature
      || !sameView(reverse.from.view, to.view) || !sameView(reverse.to.view, from.view)
      || reverse.from.node !== to.node || reverse.to.node !== from.node || reverse.edge !== transfer.edge
      || ![from, to].every(endpointMatches)) {
      throw new Error('Invalid atlas transfer: ' + id);
    }
    if (start.coordinates || finish?.coordinates) {
      const a = anchor(from, start);
      const b = anchor(to, finish);
      if (!a || !b || Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-8) {
        throw new Error('Atlas transfer does not meet on the shared surface grid: ' + id);
      }
    }
    ids.add(id);
    (start.transfers ??= []).push({ id, reverseId, names, from: encodeEndpoint(from), to: encodeEndpoint(to), mode: path.mode,
      requires: path.requires ?? [], source });
  }
  const passages = JSON.parse(await readFile(new URL('layer-transfers.json', worldDirectory), 'utf8')) as LayerPassage[];
  for (const passage of passages) {
    const reverseId = passage.returnNames ? passage.id + '-exit' : undefined;
    const directions = [{ ...passage, reverseId }];
    if (reverseId && passage.returnNames) {
      directions.push({ ...passage, id: reverseId, reverseId: passage.id, names: passage.returnNames, mode: passage.returnMode ?? passage.mode,
        from: { ...passage.to, feature: passage.returnFrom ?? passage.to.feature }, to: passage.from,
        requires: passage.returnRequires ?? passage.requires });
    } else if (passage.returnMode || passage.returnFrom || passage.returnRequires) {
      throw new Error('Return fields require a named return passage: ' + passage.id);
    }
    for (const { id, reverseId, names, mode, from, to, requires, source } of directions) {
      const start = views.find(view => sameView(view.view, from.view));
      const finish = views.find(view => sameView(view.view, to.view));
      const placement = (end: LayerEndpoint) => features.get(end.feature)?.placements.find(spot => sameView(spot.view, end.view));
      const worldAnchor = (end: LayerEndpoint, view: PublishedView) => view.coordinates ? placement(end)?.anchor
        : features.get(end.feature)?.placements.find(spot => spot.view.kind === 'world')?.anchor;
      const independentElevator = mode === 'elevator' && start?.surfaceDetail?.kind === 'inset' && finish?.surfaceDetail?.kind === 'inset';
      if (!start || !finish || !placement(from) || !placement(to) || sameView(from.view, to.view) || ids.has(id)
        || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || !['cave', 'dive', 'dig', 'descent', 'portal', 'elevator'].includes(mode)
        || !source.startsWith('https://') || !names.en.trim() || !names.zh.trim()
        || !requires.every(value => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value))
        || (mode === 'elevator' ? !independentElevator : ![start, finish].some(view => view.layer))
        || ((start.layer === 'otherworld' || finish.layer === 'otherworld') && mode !== 'portal')) {
        throw new Error('Invalid layer passage: ' + id);
      }
      if (mode !== 'portal' && !independentElevator) {
        const a = worldAnchor(from, start);
        const b = worldAnchor(to, finish);
        if (!a || !b || Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-8) {
          throw new Error('Layer passage does not meet on the shared surface grid: ' + id);
        }
      }
      ids.add(id);
      (start.transfers ??= []).push({ id, reverseId, names, from: encodeEndpoint(from), to: encodeEndpoint(to), mode, requires, source });
    }
  }
  return transfers;
}

function localizeAtlasCatalog(locales: Awaited<ReturnType<typeof mapLocaleSource>>, views: PublishedView[],
  features: ReadonlyMap<string, Feature>) {
  const japanese: Record<string, string> = Object.create(null);
  for (const [id, name] of Object.entries(locales.terrain)) japanese['terrain:' + id] = name;
  const nameSources = { pokeapi: 0, reviewed: 0, composed: 0 };
  const unresolved: { id: string; en: string; zh: string; mapped: boolean }[] = [];
  for (const feature of features.values()) {
    if (feature.names.ja) {
      japanese[feature.ref.id] = feature.names.ja;
      nameSources.reviewed++;
      continue;
    }
    const { name, source } = locales.nameFor(feature);
    if (name && (source === 'pokeapi' || source === 'reviewed')) {
      japanese[feature.ref.id] = name;
      feature.names = { ...feature.names, ja: name };
      nameSources[source]++;
    }
  }
  const reviewed = { ...japanese };
  for (const feature of features.values()) {
    if (feature.names.ja || !feature.placements.length) continue;
    const name = locales.compose(feature, reviewed, features);
    if (name) {
      japanese[feature.ref.id] = name;
      feature.names = { ...feature.names, ja: name };
      nameSources.composed++;
    } else {
      unresolved.push({ id: feature.ref.id, en: feature.names.en, zh: feature.names.zh, mapped: true });
    }
  }
  const unresolvedViews: string[] = [];
  const layerJapanese: Record<string, string> = {
    terrain: '地形', 'terrain:textures': '地形の質感', 'terrain:ocean': '海の質感', places: '地点', routes: 'ルート',
    annotations: '注記', land: '陸路', walk: '徒歩', trail: '山道', surf: 'なみのり', bike: '自転車',
    cave: '洞窟', rail: '鉄道', ferry: '船', portal: '転送', air: '空路', cable_car: 'ロープウェイ',
    dive: 'ダイビング', underwater: '水中', dig: '探検セット', descent: '下り道', elevator: 'エレベーター',
  };
  for (const view of views) {
    const id = viewId(view.view);
    const parts = view.regions.map(locales.regionName);
    const title = view.view.kind === 'region' && parts.every(Boolean) ? parts.join('・') : locales.views[id];
    if (title) view.names = { ...view.names, ja: title };
    else unresolvedViews.push(id);
    view.layers = view.layers?.map(layer => ({
      ...layer, names: { ...layer.names, ja: layer.names.ja ?? layerJapanese[layer.id] ?? layerJapanese[layer.id.replace(/^route:/, '')] },
    }));
    view.transfers = view.transfers?.map(transfer => {
      const destination = japanese[transfer.to.feature.id];
      const origin = japanese[transfer.from.feature.id];
      if (!transfer.names || !destination) return transfer;
      const from = origin && origin !== destination ? origin + ' → ' : '';
      const role = transfer.id.includes('exit') ? 'へ戻る' : 'へ';
      return { ...transfer, names: { ...transfer.names, ja: from + destination + role } };
    });
  }
  return { japanese, nameSources, unresolvedViews, unresolved };
}

async function writeRouteGraphs(assets: string, editions: readonly Edition[], transfers: readonly Transfer[]): Promise<void> {
  await mkdir(join(assets, 'routing'), { recursive: true });
  await Promise.all([
    writeFile(join(assets, 'routing/index.json'), JSON.stringify(editions.map(({ id, edition: name, regions }) => ({ id, name, regions })))),
    ...editions.map(({ id, sources, places, nodes, ways, conditions }) => {
      const graph: RouteGraph = { id, sources, places: places.map(({ id, source }) => ({ id, source })), nodes, ways, conditions,
        transfers: transfers.filter(transfer => transfer.editionId === id)
          .map(transfer => ({ id: transfer.id, from: transfer.from.node, to: transfer.to.node, edge: transfer.edge })) };
      return writeFile(join(assets, 'routing', id + '.json'), JSON.stringify(graph));
    }),
  ]);
}

function cellCenter([x, y]: Point): Point { return [x + 0.5, y + 0.5]; }

export async function writeAtlasDiscovery(directory: string, assetRoot: string): Promise<void> {
  const manifest: AtlasManifestV1 = {
    apiVersion: '1.14.0', schemaVersion: 1, geometryAbi: 1, releaseId: assetRoot.split('/').at(-1)!,
    assetBase: '../../' + assetRoot + '/', entry: 'api.js', types: 'types/api.d.ts', wasm: 'world.wasm',
    catalog: 'catalog.json', views: 'views.json', data: 'map-data/index.json', capabilities: ['overlays.v1', 'geometry.v1', 'layers.v1', 'spatial.v1',
      'transfers.v1', 'iframe.v1', 'continuous-world.v1', 'terrain-style.v1', 'world-ocean.v1', 'renderer-bootstrap.v1',
      'registered-layers.v1', 'directed-layer-transfers.v1', 'route-planning.v1', 'map-locales.v1', 'surface-details.v1', 'town-buildings.v1', 'building-controls.v1', 'atlas-data.v1', 'gpu-terrain.v1', 'terrain-effects.v1', 'time-of-day.v1', 'exterior-lights.v1', 'encounter-time.v1', 'road-style.v1'],
  };
  const destination = join(directory, 'api', 'v1');
  await mkdir(destination, { recursive: true });
  await writeFile(join(destination, 'manifest.json'), JSON.stringify(manifest) + '\n');
}
