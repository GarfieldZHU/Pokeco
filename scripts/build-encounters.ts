import { encounterTime } from '../typescript/encounter-time.ts';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Atlas } from '../typescript/map.ts';
import { viewKey, type AtlasFeature, type AtlasNames } from '../typescript/atlas-types.ts';
import { encounterPlacementMatches, type EncounterCoverage, type Encounter, type EncounterIndex, type EncounterLocation, type EncounterOption } from '../typescript/encounter-data.ts';
import { readTable, type CsvRow } from './pokeapi-csv.ts';
import { floorNames, itemCondition, numericalCondition, resolveEncounterNames, speciesCondition, type ReviewedNames } from './encounter-terminology.ts';

export async function writeEncounters(snapshot: URL, output: string, atlas: Atlas): Promise<void> {
  const [encounters, areas, areaProse, locations, locationNames, regions, regionNames, pokemon, speciesNames, versions,
    versionNames, slots, methods, methodNames, flags, conditions, conditionNames, languages, nationalSpecies, items, itemNames] = await Promise.all([
    'encounters', 'location_areas', 'location_area_prose', 'locations', 'location_names', 'regions', 'region_names',
    'pokemon', 'pokemon_species_names', 'versions', 'version_names', 'encounter_slots', 'encounter_methods',
    'encounter_method_prose', 'encounter_condition_value_map', 'encounter_condition_values',
    'encounter_condition_value_prose', 'languages', 'pokemon_species', 'items', 'item_names',
  ].map(name => readTable(snapshot, name)));
  const manifest = JSON.parse(await readFile(new URL('manifest.json', snapshot), 'utf8')) as {
    source_repository: string; source_commit: string;
  };
  const catalog = JSON.parse(await readFile(join(output, 'catalog.json'), 'utf8')) as AtlasFeature[];
  const byFeature = new Map(catalog.filter(feature => feature.placements.length).map(feature => [feature.ref.id, feature]));
  const regionSlug = new Map(regions.map(region => [region.id, region.identifier]));
  const explicitFeatures = new Map(atlas.regions.flatMap(region => region.locations.flatMap(location =>
    location.upstream_id ? [[String(location.upstream_id), region.id + '/' + location.id] as const] : [])));
  const aliases = JSON.parse(await readFile(new URL('../data/world/encounter-location-aliases.json', import.meta.url),
    'utf8')) as Record<string, string>;
  const locationsBySlug = new Map(locations.map(location => [location.identifier, location]));
  for (const [slug, featureId] of Object.entries(aliases)) {
    const location = locationsBySlug.get(slug);
    if (!location || explicitFeatures.has(location.id) || !featureId.startsWith(regionSlug.get(location.region_id) + '/')
      || !byFeature.get(featureId)?.sources.length) {
      throw new Error('Invalid encounter location alias ' + slug + ' → ' + featureId);
    }
  }
  const languageIds = new Map(languages.map(item => [item.identifier, item.id]));
  const localized = (rows: CsvRow[], key: string) => {
    const grouped = Map.groupBy(rows, row => row[key]);
    return (id: string, fallback: string, keepMissing = false): AtlasNames => {
      const records = grouped.get(id);
      const pick = (...tags: string[]) => tags.map(tag => records?.find(row => row.local_language_id === languageIds.get(tag))?.name?.trim()).find(Boolean);
      const en = pick('en') ?? fallback;
      return { en, zh: pick('zh-hans', 'zh-hant') ?? (keepMissing ? '' : en), ja: pick('ja', 'ja-hrkt') };
    };
  };
  const labelLocation = localized(locationNames, 'location_id');
  const labelArea = localized(areaProse, 'location_area_id');
  const labelRegion = localized(regionNames, 'region_id');
  const labelSpecies = localized(speciesNames, 'pokemon_species_id');
  const labelVersion = localized(versionNames, 'version_id');
  const labelMethod = localized(methodNames, 'encounter_method_id');
  const labelCondition = localized(conditionNames, 'encounter_condition_value_id');
  const labelItem = localized(itemNames, 'item_id');
  const terms = JSON.parse(await readFile(new URL('../data/world/encounter-terminology.json', import.meta.url), 'utf8')) as {
    references: string[]; methods: Record<string, ReviewedNames>; conditions: Record<string, ReviewedNames>; versions: Record<string, ReviewedNames>;
  };
  for (const [table, rows] of [[terms.methods, methods], [terms.conditions, conditions], [terms.versions, versions]] as const) {
    const keys = new Set(rows.map(row => row.identifier));
    for (const [id, value] of Object.entries(table)) {
      if (!keys.has(id) || !value.zh?.trim() || !value.ja?.trim()) throw new Error('Invalid reviewed encounter term ' + id);
    }
  }
  if (!terms.references.length || terms.references.some(url => !url.startsWith('https://'))) throw new Error('Missing encounter terminology references');
  const methodLabels = resolveEncounterNames(methods, row => labelMethod(row.id, '', true), row => terms.methods[row.identifier]);
  const speciesBySlug = new Map(nationalSpecies.map(row => [row.identifier, labelSpecies(row.id, '', true)]));
  const itemsBySlug = new Map(items.map(row => [row.identifier, labelItem(row.id, '', true)]));
  const conditionLabels = resolveEncounterNames(conditions, row => labelCondition(row.id, '', true),
    row => terms.conditions[row.identifier] ?? numericalCondition(row.identifier) ?? speciesCondition(row.identifier, speciesBySlug)
      ?? itemCondition(row.identifier, itemsBySlug));
  const versionLabels = resolveEncounterNames(versions, row => labelVersion(row.id, '', true), row => terms.versions[row.identifier]);
  const areasById = new Map(areas.map(area => [area.id, area]));
  const areasByLocation = Map.groupBy(areas, area => area.location_id);
  const anchors = JSON.parse(await readFile(new URL('../data/world/encounter-anchors.json', import.meta.url), 'utf8')) as {
    location: string; area: string; feature: string; scene: string;
  }[];
  const areaFeatures = new Map<string, AtlasFeature>();
  for (const anchor of anchors) {
    const location = locations.find(row => row.identifier === anchor.location);
    const area = location && areasByLocation.get(location.id)?.find(row => row.identifier === anchor.area);
    const feature = byFeature.get(anchor.feature);
    const placements = feature?.placements.filter(({ view }) => view.kind === 'scene' && view.sceneId === anchor.scene);
    if (!area || !location || !feature || !placements?.length || !anchor.feature.startsWith(regionSlug.get(location.region_id) + '/') || areaFeatures.has(area.id)) {
      throw new Error('Invalid encounter area anchor ' + anchor.location + '/' + anchor.area);
    }
    areaFeatures.set(area.id, { ...feature, placements });
  }
  const areaLabels = resolveEncounterNames(areas, row => areaFeatures.get(row.id)?.names ?? labelArea(row.id, '', true),
    row => floorNames(row.identifier));
  const speciesByVariety = new Map(pokemon.map(row => [row.id, row.species_id]));
  const varietySlug = new Map(pokemon.map(row => [row.id, row.identifier]));
  const methodBySlot = new Map(slots.map(row => [row.id, row.encounter_method_id]));
  const flagsByEncounter = Map.groupBy(flags, flag => flag.encounter_id);
  const locationIds = new Set(locations.map(row => row.id));
  const versionIds = new Set(versions.map(row => row.id));
  const methodIds = new Set(methods.map(row => row.id));
  const conditionIds = new Set(conditions.map(row => row.id));
  const serialized: Encounter[] = [];
  const encounterIds = new Set<string>();
  for (const row of encounters) {
    const area = areasById.get(row.location_area_id);
    const species = speciesByVariety.get(row.pokemon_id);
    const method = methodBySlot.get(row.encounter_slot_id);
    const values = [...new Set(flagsByEncounter.get(row.id)?.map(flag => flag.encounter_condition_value_id) ?? [])];
    if (!area || !locationIds.has(area.location_id) || !species || !method || !methodIds.has(method)
      || !versionIds.has(row.version_id) || values.some(value => !conditionIds.has(value)) || encounterIds.has(row.id)) {
      throw new Error('Unresolved PokéAPI encounter record ' + row.id);
    }
    encounterIds.add(row.id);
    serialized.push([+row.id, +area.location_id, +area.id, +row.version_id, +species, +row.pokemon_id,
      +method, +row.min_level, +row.max_level, ...values.map(Number).sort((a, b) => a - b)]);
  }
  if (flags.some(flag => !encounterIds.has(flag.encounter_id))) throw new Error('Unknown encounter condition owner');

  const timeConditions = new Map(conditions.filter(row => row.identifier.startsWith('time-'))
    .map(row => [+row.id, row.identifier]));
  const duskCondition = conditions.find(row => row.identifier === 'time-dusk');
  const duskVersions = new Set(duskCondition ? serialized.filter(row => row.includes(+duskCondition.id, 9)).map(row => row[3]) : []);
  const timeByLocation = new Map<number, Record<number, number>>();
  for (const row of serialized) {
    const record = timeByLocation.get(row[1]) ?? {};
    record[row[3]] = (record[row[3]] ?? 0) | encounterTime(row, timeConditions, duskVersions.has(row[3])).mask;
    timeByLocation.set(row[1], record);
  }
  const byLocation = Map.groupBy(serialized, row => row[1]);
  const bySpecies = Map.groupBy(serialized, row => row[4]);
  const scoped = JSON.parse(await readFile(new URL('../data/world/encounter-location-placements.json', import.meta.url), 'utf8')) as
    Record<string, { feature: string; source: string; views: Record<string, string[]> }>;
  const gameIds = new Map(versions.map(version => [version.identifier, +version.id]));
  const scopedLocations = new Map<number, { featureId: string; placements: EncounterLocation['placements']; placementSource: string }>();
  for (const [slug, { feature, source, views }] of Object.entries(scoped)) {
    const location = locationsBySlug.get(slug);
    const target = byFeature.get(feature);
    if (!location || !target || aliases[slug] || explicitFeatures.has(location.id) || !source.startsWith('https:') || !Object.keys(views).length) {
      throw new Error('Invalid edition-scoped encounter location ' + slug);
    }
    const games = new Set(byLocation.get(+location.id)?.map(row => row[3]));
    const targetViews = new Map(target.placements.map(placement => [viewKey(placement.view), placement]));
    const placements = Object.entries(views).map(([key, slugs]) => {
      const placement = targetViews.get(key);
      const versionIds = slugs.map(game => gameIds.get(game) ?? -1);
      if (!placement || !versionIds.length || new Set(versionIds).size !== versionIds.length || versionIds.some(id => !games.has(id))) {
        throw new Error('Invalid edition-scoped encounter placement ' + slug + '/' + key);
      }
      const { view, anchor, bounds } = placement;
      return { view, anchor, bounds, versionIds };
    });
    scopedLocations.set(+location.id, { placements, featureId: feature, placementSource: source });
  }
  const mapped: EncounterLocation[] = locations.map(location => {
    const region = regionSlug.get(location.region_id) ?? null;
    const identifier = region && location.identifier.startsWith(region + '-')
      ? location.identifier.slice(region.length + 1) : location.identifier;
    const exactId = region ? region + '/' + identifier : '';
    const feature = byFeature.get(explicitFeatures.get(location.id) ?? aliases[location.identifier] ?? exactId);
    const scopedLocation = scopedLocations.get(+location.id);
    const locationAreas = areasByLocation.get(location.id) ?? [];
    const areaAnchors = Object.fromEntries(locationAreas.flatMap(area => {
      const anchor = areaFeatures.get(area.id);
      return anchor ? [[+area.id, { featureId: anchor.ref.id, placements: anchor.placements.map(({ view, anchor: point }) => ({ view, anchor: point })) }]] : [];
    }));
    const names = (scopedLocation && byFeature.get(scopedLocation.featureId)?.names) ?? feature?.names ?? labelLocation(location.id, location.identifier.replaceAll('-', ' '));
    const areaNames = Object.fromEntries(locationAreas.map(area => [
      +area.id, areaLabels.labels.get(area.id)!,
    ]));
    return {
      id: +location.id, region, name: names.zh, names, areaNames,
      featureId: feature?.ref.id,
      placements: feature?.placements.map(({ view, anchor, bounds }) => ({ view, anchor, bounds })) ?? [],
      areaAnchors: Object.keys(areaAnchors).length ? areaAnchors : undefined,
      areas: Object.fromEntries(Object.entries(areaNames).map(([area, names]) => [area, names.zh])),
      ...scopedLocation,
      versions: [...new Set((byLocation.get(+location.id) ?? []).map(row => row[3]))].sort((a, b) => a - b),
      ...(timeByLocation.has(+location.id) ? { timeByVersion: timeByLocation.get(+location.id) } : {}),
    };
  });
  const options = (rows: CsvRow[], label: (id: string, fallback: string) => AtlasNames): EncounterOption[] =>
    rows.map(row => {
      const names = label(row.id, row.identifier.replaceAll('-', ' '));
      return { id: +row.id, slug: row.identifier, name: names.zh, names };
    });
  const translatedRegions = Object.fromEntries(regions.map(row => [row.identifier, labelRegion(row.id, row.identifier)]));
  const translatedSpecies = Object.fromEntries([...new Set(speciesByVariety.values())].map(id => [id, labelSpecies(id, id)]));
  const varieties = [...new Set(serialized.map(row => row[5]))];
  const index: EncounterIndex = {
    schemaVersion: 1, source: { repository: manifest.source_repository, commit: manifest.source_commit },
    locations: mapped,
    regions: Object.fromEntries(Object.entries(translatedRegions).map(([id, names]) => [id, names.zh])), regionNames: translatedRegions,
    versions: options(versions, id => versionLabels.labels.get(id)!), methods: options(methods, id => methodLabels.labels.get(id)!),
    conditions: options(conditions, id => conditionLabels.labels.get(id)!),
    species: Object.fromEntries(Object.entries(translatedSpecies).map(([id, names]) => [id, names.zh])), speciesNames: translatedSpecies,
    speciesAvailable: [...bySpecies.keys()].sort((a, b) => a - b),
    varieties: Object.fromEntries(varieties.map(id => [id, varietySlug.get(String(id))!])),
    recordCount: serialized.length,
    duskVersions: [...duskVersions].sort((a, b) => a - b),
  };
  const locationById = new Map(mapped.map(location => [location.id, location]));
  const byVersion = Map.groupBy(serialized, row => row[3]);
  const coverage: EncounterCoverage = {
    schemaVersion: 1,
    source: index.source,
    speciesWithoutRecords: nationalSpecies.map(row => +row.id).filter(id => !bySpecies.has(id)),
    versions: versions.map(version => {
      const id = +version.id;
      const rows = byVersion.get(id) ?? [];
      const locations = new Set(rows.map(row => row[1]));
      return {
        id, slug: version.identifier, name: versionLabels.labels.get(version.id)!.zh,
        status: rows.length ? 'source_records' : 'no_source_data',
        rows: rows.length, species: new Set(rows.map(row => row[4])).size,
        locations: locations.size, mappedLocations: [...locations].filter(location => locationById.get(location)?.placements.some(spot => encounterPlacementMatches(spot, id))).length,
        methods: [...Map.groupBy(rows, row => row[6])].sort(([a], [b]) => a - b)
          .map(([id, records]) => ({ id, rows: records.length })),
      };
    }),
  };
  const root = join(output, 'encounters');
  await Promise.all(['places', 'species'].map(dir => mkdir(join(root, dir), { recursive: true })));
  await Promise.all([writeFile(join(root, 'index.json'), JSON.stringify(index)),
    writeFile(join(root, 'coverage.json'), JSON.stringify(coverage)),
    writeFile(join(root, 'locale-coverage.json'), JSON.stringify({
      schemaVersion: 1, source: index.source, references: terms.references,
      methods: methodLabels.counts, conditions: conditionLabels.counts, areas: areaLabels.counts, versions: versionLabels.counts,
    }))]);
  // Bounded write fan-out keeps the build under small runner descriptor limits.
  for (const [kind, groups] of [['places', byLocation], ['species', bySpecies]] as const) {
    const rows = [...groups];
    for (let offset = 0; offset < rows.length; offset += 64) {
      await Promise.all(rows.slice(offset, offset + 64).map(([id, rows]) =>
        writeFile(join(root, kind, id + '.json'), JSON.stringify(rows))));
    }
  }
  console.log(`Indexed ${serialized.length} encounter rows, ${bySpecies.size} species, and ${byLocation.size} locations.`);
}
