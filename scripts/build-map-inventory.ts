import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Atlas } from '../typescript/map.ts';
import { readTable } from './pokeapi-csv.ts';

export async function writeMapInventory(snapshot: URL, output: string, atlas: Atlas): Promise<void> {
  const tables = ['regions', 'locations', 'location_names', 'location_areas', 'languages', 'version_groups', 'version_group_regions'];
  const [regions, locations, names, areas, languages, editions, editionRegions] = await Promise.all(
    tables.map(table => readTable(snapshot, table)),
  );
  const manifest = JSON.parse(await readFile(new URL('manifest.json', snapshot), 'utf8')) as {
    source_repository: string;
    source_commit: string;
  };
  const regionIds = new Map(regions.map(region => [region.id, region.identifier]));
  const languageIds = new Map(languages.map(language => [language.id, language.identifier]));
  const editionIds = new Map(editions.map(edition => [edition.id, edition.identifier]));
  const locationsByRegion = Map.groupBy(locations, location => location.region_id);
  const namesByLocation = Map.groupBy(names, row => row.location_id);
  const areasByLocation = Map.groupBy(areas, row => row.location_id);
  const groupsByRegion = Map.groupBy(editionRegions, row => row.region_id);
  const mappedIds = new Set(atlas.regions.flatMap(region => region.locations.map(place => place.upstream_id).filter(Boolean)));
  const projectRegions = new Set(atlas.regions.filter(region => region.role === 'region').map(region => region.id));
  if ([...projectRegions].some(id => !regions.some(region => region.identifier === id))) {
    throw new Error('Core atlas region missing from the PokéAPI map inventory');
  }

  function inventory(id: string) {
    return (locationsByRegion.get(id) ?? []).map(row => ({
      id: Number(row.id),
      identifier: row.identifier,
      names: Object.fromEntries((namesByLocation.get(row.id) ?? [])
        .filter(item => ['en', 'zh-hans', 'zh-hant', 'ja'].includes(languageIds.get(item.local_language_id) ?? ''))
        .map(item => [languageIds.get(item.local_language_id), item.name])),
      areas: (areasByLocation.get(row.id) ?? []).map(area => ({
        id: Number(area.id), identifier: area.identifier, gameIndex: Number(area.game_index),
      })),
      overviewMarker: mappedIds.has(row.id),
    }));
  }

  if (locations.some(location => location.region_id && !regionIds.has(location.region_id))) {
    throw new Error('PokéAPI location references an unknown region');
  }
  const coverage = regions.map(row => ({
    id: Number(row.id),
    region: row.identifier,
    core: projectRegions.has(row.identifier),
    regionVersionGroups: (groupsByRegion.get(row.id) ?? []).map(item => ({
      id: Number(item.version_group_id), identifier: editionIds.get(item.version_group_id),
    })),
    locations: inventory(row.id),
  }));

  await writeFile(join(output, 'map-inventory.json'), JSON.stringify({
    schemaVersion: 1,
    source: { repository: manifest.source_repository, commit: manifest.source_commit },
    regions: coverage,
    unassignedLocations: inventory(''),
  }) + '\n');
}
