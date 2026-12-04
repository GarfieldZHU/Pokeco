import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Atlas } from '../typescript/map.ts';
import type { TileScene } from '../typescript/scene.ts';
import type { RegionalSheet } from '../typescript/regional.ts';
import type { AtlasFeature, AtlasManifestV1, Point, ViewMetadata, ViewRef } from '../typescript/atlas-types.ts';

type PublishedView = ViewMetadata & { sheet?: string; tiles?: string };
type Feature = Omit<AtlasFeature, 'placements' | 'sources'> & {
  placements: AtlasFeature['placements'][number][];
  sources: string[];
};

export async function buildAtlasCatalog(assets: string, atlas: Atlas, scenes: readonly TileScene[]): Promise<void> {
  const world: ViewRef = { kind: 'world' };
  const views: PublishedView[] = [{
    view: world, names: { en: 'World atlas', zh: '世界总览' }, regions: atlas.regions.map(region => region.id),
    bounds: [0, 0, ...atlas.logical_size], coverage: 'schematic',
  }];
  const features = new Map<string, Feature>();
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
      root.placements.push({ view: world, anchor: [x + w / 2, y + h / 2], bounds: [x, y, x + w, y + h] });
    }
    for (const location of region.locations) {
      const entry = record(region.id + '/' + location.id, location.en, location.name, location.kind, region.source, region.coverage);
      if (region.placement) {
        const [x, y, w, h] = region.placement;
        entry.placements.push({ view: world, anchor: [x + w * location.point[0], y + h * location.point[1]] });
      }
    }
  }
  for (const scene of scenes) {
    const view: ViewRef = { kind: 'scene', sceneId: scene.id };
    views.push({ view, edition: scene.edition, regions: scene.regions, names: { en: scene.en, zh: scene.name }, bounds: [0, 0, ...scene.size], coverage: 'schematic' });
    for (const spot of scene.places) {
      const feature = features.get(spot.location);
      feature?.placements.push({ view, anchor: cellCenter(spot.cell) });
      for (const source of scene.sources) if (feature && !feature.sources.includes(source)) feature.sources.push(source);
    }
  }
  for (const filename of (await readdir(join(assets, 'regions'))).filter(file => file.endsWith('.json')).sort()) {
    const path = 'regions/' + filename;
    const sheetId = filename.slice(0, -5);
    const view: ViewRef = { kind: 'region', sheetId };
    const sheet = JSON.parse(await readFile(join(assets, path), 'utf8')) as RegionalSheet;
    const names = {
      en: sheet.regions.map(id => regionNames.get(id)?.en ?? id).join(' – '),
      zh: sheet.regions.map(id => regionNames.get(id)?.zh ?? id).join('—'),
    };
    views.push({ view, edition: sheet.edition, regions: sheet.regions, names, bounds: [0, 0, ...sheet.size],
      coverage: 'schematic', sheet: path, tiles: 'regions/' + sheetId + '/' });
    for (const item of sheet.places) {
      const feature = record(item.id, item.en, item.name, item.kind, item.url, 'schematic');
      feature.placements.push({ view, anchor: cellCenter(item.cell) });
      if (item.overview && item.overview !== item.id) {
        features.get(item.overview)?.placements.push({ view, anchor: cellCenter(item.cell) });
      }
    }
  }
  await Promise.all([
    writeFile(join(assets, 'views.json'), JSON.stringify(views)),
    writeFile(join(assets, 'catalog.json'), JSON.stringify([...features.values()])),
  ]);
}

function cellCenter([x, y]: Point): Point { return [x + 0.5, y + 0.5]; }

export async function writeAtlasDiscovery(directory: string, assetRoot: string): Promise<void> {
  const manifest: AtlasManifestV1 = {
    apiVersion: '1.0.0', schemaVersion: 1, geometryAbi: 1, releaseId: assetRoot.split('/').at(-1)!,
    assetBase: '../../' + assetRoot + '/', entry: 'api.js', types: 'types/api.d.ts', wasm: 'world.wasm',
    catalog: 'catalog.json', views: 'views.json', capabilities: ['overlays.v1', 'geometry.v1'],
  };
  const destination = join(directory, 'api', 'v1');
  await mkdir(destination, { recursive: true });
  await writeFile(join(destination, 'manifest.json'), JSON.stringify(manifest) + '\n');
}
