import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { encounterTime } from '../typescript/encounter-time.ts';
import { join } from 'node:path';
import type { Atlas } from '../typescript/map.ts';
import { viewKey, type AtlasFeature, type AtlasNames } from '../typescript/atlas-types.ts';
import { encounterPlacementMatches, type EncounterCoverage, type Encounter, type EncounterIndex, type EncounterLocation, type EncounterOption } from '../typescript/encounter-data.ts';
import { readTable, type CsvRow } from './pokeapi-csv.ts';
import { areaTerm, itemCondition, numericalCondition, resolveEncounterNames, speciesCondition, type ReviewedNames } from './encounter-terminology.ts';
import { PKHEX_SOURCE, readSupplementalEncounters } from './build-pkhex-encounters.ts';
import { EVENTS_SOURCE, readReviewedEncounters } from './build-reviewed-encounters.ts';

export async function writeEncounters(snapshot: URL, output: string, atlas: Atlas): Promise<void> {
  const [encounters, areas, areaProse, locations, locationNames, regions, regionNames, pokemon, speciesNames, versions,
    versionNames, slots, methods, methodNames, flags, conditions, conditionNames, languages, nationalSpecies, items, itemNames, types, typeNames] = await Promise.all([
    'encounters', 'location_areas', 'location_area_prose', 'locations', 'location_names', 'regions', 'region_names',
    'pokemon', 'pokemon_species_names', 'versions', 'version_names', 'encounter_slots', 'encounter_methods',
    'encounter_method_prose', 'encounter_condition_value_map', 'encounter_condition_values',
    'encounter_condition_value_prose', 'languages', 'pokemon_species', 'items', 'item_names', 'types', 'type_names',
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
    location: string; area: string; feature: string; scene: string; useFeatureName?: boolean;
  }[];
  const namedAreas = new Set<string>();
  const areaFeatures = new Map<string, AtlasFeature>();
  for (const anchor of anchors) {
    const location = locations.find(row => row.identifier === anchor.location);
    const area = location && areasByLocation.get(location.id)?.find(row => row.identifier === anchor.area);
    const feature = byFeature.get(anchor.feature);
    const placements = feature?.placements.filter(({ view }) => view.kind === 'scene' && view.sceneId === anchor.scene);
    if (!area || !location || !feature || !placements?.length || !anchor.feature.startsWith(regionSlug.get(location.region_id) + '/') || areaFeatures.has(area.id)) {
      throw new Error('Invalid encounter area anchor ' + anchor.location + '/' + anchor.area);
    }
    if (anchor.useFeatureName) namedAreas.add(area.id);
    areaFeatures.set(area.id, { ...feature, placements });
  }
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

  const [pkhex, events] = await Promise.all([readSupplementalEncounters(pokemon, locations), readReviewedEncounters(pokemon, versions)]);
  const supplemental = { ...pkhex, rows: [...pkhex.rows, ...events.rows], methods: [...pkhex.methods, events.method],
    conditions: [...pkhex.conditions, events.condition], areas: new Map([...pkhex.areas, [events.area.location, [events.area]]]) };
  const sources = [pkhex.source, events.source];
  if (supplemental.rows.some(row => encounterIds.has(String(row[0])))) throw new Error('Supplemental encounter ID collides with PokéAPI');
  for (const [options, upstream] of [[supplemental.versions, versionIds], [supplemental.methods, methodIds], [supplemental.conditions, conditionIds]] as const) {
    if (options.some(option => upstream.has(String(option.id)))) throw new Error('Supplemental option ID collides with PokéAPI');
  }
  if (supplemental.rows.some(row => areasById.has(String(row[2])))) throw new Error('Supplemental area ID collides with PokéAPI');
  serialized.push(...supplemental.rows);

  const timeConditions = new Map(conditions.filter(row => row.identifier.startsWith('time-'))
    .map(row => [+row.id, row.identifier]));
  for (const option of supplemental.conditions)
    if (option.slug?.startsWith('time-')) timeConditions.set(option.id, option.slug);
  const duskCondition = conditions.find(row => row.identifier === 'time-dusk');
  const duskVersions = new Set(duskCondition ? serialized.filter(row => row.includes(+duskCondition.id, 9)).map(row => row[3]) : []);
  const dayFallbackVersions = new Set<number>();
  const timedVersions = new Set<number>();
  const timeByLocation = new Map<number, Record<number, number>>();
  for (const row of serialized) {
    const record = timeByLocation.get(row[1]) ?? {};
    const time = encounterTime(row, timeConditions, duskVersions.has(row[3]));
    if (!duskVersions.has(row[3]) && row.some((id,i) => i >= 9 && timeConditions.get(id) === 'time-day'))
      dayFallbackVersions.add(row[3]);
    if (time.evidence !== 'unrestricted') timedVersions.add(row[3]);
    record[row[3]] = (record[row[3]] ?? 0) | time.mask;
    timeByLocation.set(row[1], record);
  }
  const byLocation = Map.groupBy(serialized, row => row[1]);
  const bySpecies = Map.groupBy(serialized, row => row[4]);
  const scoped = JSON.parse(await readFile(new URL('../data/world/encounter-location-placements.json', import.meta.url), 'utf8')) as
    Record<string, { feature: string; source: string; region?: string; interiorZh?: string; interiorJa?: string; views: Record<string, string[]> }>;
  const gameIds = new Map(versions.map(version => [version.identifier, +version.id]));
  const scopedLocations = new Map<number, { featureId: string; placements: EncounterLocation['placements']; placementSource: string; region?: string }>();
  for (const [slug, { feature, source, region, views }] of Object.entries(scoped)) {
    const location = locationsBySlug.get(slug);
    const target = byFeature.get(feature);
    if (!location || !target || aliases[slug] || explicitFeatures.has(location.id) || !source.startsWith('https:') || !Object.keys(views).length
      || (region && (!atlas.regions.some(item => item.id === region) || !feature.startsWith(region + '/')))) {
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
      // A room marker must not light up the entire parent route.
      return { view, anchor, bounds: scoped[slug].interiorZh ? undefined : bounds, versionIds };
    });
    scopedLocations.set(+location.id, { placements, featureId: feature, placementSource: source, ...(region ? { region } : {}) });
  }
  // Resolve each location once. Empty area identifiers may borrow the reviewed
  // parent name only when the source confirms the same English label.
  const parents = new Map(locations.map(location => {
    const region = regionSlug.get(location.region_id) ?? null;
    const identifier = region && location.identifier.startsWith(region + '-')
      ? location.identifier.slice(region.length + 1) : location.identifier;
    const exactId = region ? region + '/' + identifier : '';
    const feature = byFeature.get(explicitFeatures.get(location.id) ?? aliases[location.identifier] ?? exactId);
    const scopedLocation = scopedLocations.get(+location.id);
    // A surface access point can represent an interior. Keep the room's
    // source identity in all three locales instead of relabelling it as the road.
    const { interiorZh, interiorJa } = scoped[location.identifier] ?? {};
    const interior = interiorZh && labelLocation(location.id, location.identifier, true);
    const names = interior ? { ...interior, zh: interior.zh || interiorZh!, ja: interior.ja || interiorJa }
      : (scopedLocation && byFeature.get(scopedLocation.featureId)?.names) ?? feature?.names ?? labelLocation(location.id, location.identifier.replaceAll('-', ' '));
    return [location.id, { region, feature, scopedLocation, names }] as const;
  }));
  const labelType = localized(typeNames, 'type_id');
  const safariTypes = new Map(types.map(type => [type.identifier, labelType(type.id, '', true)]));
  const areaLabels = resolveEncounterNames(areas, row => namedAreas.has(row.id) ? areaFeatures.get(row.id)!.names : labelArea(row.id, '', true),
    row => {
      const parent = parents.get(row.location_id)!;
      const english = labelArea(row.id, '', true).en;
      const type = safariTypes.get(row.identifier);
      if (type?.ja && type.zh && english === 'Friend Safari (' + type.en + ')')
        return { zh: type.zh + '属性', ja: type.ja + 'タイプ' };
      return areaTerm(row.identifier, english, parent.names, id => byFeature.get(parent.region + '/' + id)?.names);
    });
  const mapped: EncounterLocation[] = locations.map(location => {
    const { region, feature, scopedLocation, names } = parents.get(location.id)!;
    const locationAreas = areasByLocation.get(location.id) ?? [];
    const areaAnchors = Object.fromEntries(locationAreas.flatMap(area => {
      const anchor = areaFeatures.get(area.id);
      return anchor ? [[+area.id, { featureId: anchor.ref.id, placements: anchor.placements.map(({ view, anchor: point }) => ({ view, anchor: point })) }]] : [];
    }));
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
  const mappedById = new Map(mapped.map(location => [location.id, location]));
  const sourceAreas = new Set(supplemental.rows.map(row => row[2]));
  const regionOverrides: Record<string, AtlasNames> = {};
  for (const [locationId, areas] of supplemental.areas) {
    const active = areas.filter(area => sourceAreas.has(area.area));
    if (!active.length) continue;
    const first = active[0];
    const rows = byLocation.get(locationId) ?? [];
    let place = mappedById.get(locationId);
    const target = first.feature ? byFeature.get(first.feature) : undefined;
    if (first.feature && !target) throw new Error('Supplemental placement feature missing: ' + first.feature);
    if (!place) {
      if (!first.names) throw new Error('Supplemental location is missing localized names: ' + locationId);
      place = { id: locationId, name: first.names.zh, names: first.names, region: first.region ?? 'paldea', placements: [], areas: {}, areaNames: {}, versions: [] };
      place.timeByVersion = timeByLocation.get(locationId);
      mapped.push(place);
      mappedById.set(locationId, place);
    }
    if (first.region) {
      place.region = first.region;
      const region = catalog.find(feature => feature.ref.id === first.region);
      if (!region) throw new Error('Unknown supplemental region ' + first.region);
      regionOverrides[first.region] = region.names;
    }
    if (target) {
      place.featureId = target.ref.id;
      place.names = target.names;
      place.name = target.names.zh;
      place.placements = target.placements.map(({ view, anchor, bounds }) => ({ view, anchor, bounds }));
      place.placementSource = supplemental.source.url;
    }
    for (const area of active) {
      const names = area.names ?? (locationIds.has(String(locationId)) ? labelLocation(String(locationId), area.sourceName) : place.names)
        ?? { en: area.sourceName, zh: area.sourceName };
      place.areaNames ??= {};
      place.areaNames[area.area] = names;
      place.areas[area.area] = names.zh;
    }
    place.versions = [...new Set(rows.map(row => row[3]))].sort((a, b) => a - b);
  }
  const options = (rows: CsvRow[], label: (id: string, fallback: string) => AtlasNames): EncounterOption[] =>
    rows.map(row => {
      const names = label(row.id, row.identifier.replaceAll('-', ' '));
      return { id: +row.id, slug: row.identifier, name: names.zh, names };
    });
  const translatedRegions = { ...Object.fromEntries(regions.map(row => [row.identifier, labelRegion(row.id, row.identifier)])), ...regionOverrides };
  const translatedSpecies = Object.fromEntries([...new Set(speciesByVariety.values())].map(id => [id, labelSpecies(id, id)]));
  const varieties = [...new Set(serialized.map(row => row[5]))];
  const missingSpeciesEvidence = nationalSpecies.filter(row => !bySpecies.has(+row.id)).map(row => ({
    id: +row.id, slug: row.identifier, predecessor: row.evolves_from_species_id ? +row.evolves_from_species_id : undefined,
    mythical: row.is_mythical === '1', legendary: row.is_legendary === '1',
  }));
  const index: EncounterIndex = {
    schemaVersion: 1, source: { repository: manifest.source_repository, commit: manifest.source_commit },
    locations: mapped,
    regions: Object.fromEntries(Object.entries(translatedRegions).map(([id, names]) => [id, names.zh])), regionNames: translatedRegions,
    versions: [...options(versions, id => versionLabels.labels.get(id)!), ...supplemental.versions],
    methods: [...options(methods, id => methodLabels.labels.get(id)!), ...supplemental.methods],
    conditions: [...options(conditions, id => conditionLabels.labels.get(id)!), ...supplemental.conditions],
    species: Object.fromEntries(Object.entries(translatedSpecies).map(([id, names]) => [id, names.zh])), speciesNames: translatedSpecies,
    speciesAvailable: [...bySpecies.keys()].sort((a, b) => a - b),
    varieties: Object.fromEntries(varieties.map(id => [id, varietySlug.get(String(id))!])),
    recordCount: serialized.length,
    supplementalSources: sources,
    missingSpeciesEvidence,
    dayFallbackVersions: [...dayFallbackVersions].sort((a,b) => a-b),
    timedVersions: [...timedVersions].sort((a,b) => a-b),
    duskVersions: [...duskVersions].sort((a, b) => a - b),
  };
  const locationById = new Map(mapped.map(location => [location.id, location]));
  const byVersion = Map.groupBy(serialized, row => row[3]);
  const coverage: EncounterCoverage = {
    schemaVersion: 1,
    source: index.source,
    supplementalSources: index.supplementalSources,
    speciesWithoutRecords: nationalSpecies.map(row => +row.id).filter(id => !bySpecies.has(id)),
    missingSpeciesEvidence,
    missingPlacements: mapped.flatMap(location => {
      const versions = location.versions.filter(version => !location.placements.some(spot => encounterPlacementMatches(spot, version)));
      return versions.length ? [{ location: location.id, region: location.region, versions }] : [];
    }),
    versions: index.versions.map(version => {
      const id = version.id;
      const rows = byVersion.get(id) ?? [];
      const locations = new Set(rows.map(row => row[1]));
      return {
        id, slug: version.slug!, name: version.name, scope: version.scope, versionIds: version.versionIds,
        status: rows.length ? 'source_records' : 'no_source_data',
        rows: rows.length, species: new Set(rows.map(row => row[4])).size,
        locations: locations.size, mappedLocations: [...locations].filter(location => locationById.get(location)?.placements.some(spot => encounterPlacementMatches(spot, id))).length,
        sourceRows: { pokeapi: rows.filter(row => row[0] < pkhex.source.recordIdStart).length,
          ...Object.fromEntries(sources.map(source => [source.id, rows.filter(row => row[0] >= source.recordIdStart && row[0] < source.recordIdEnd).length])) },
        methods: [...Map.groupBy(rows, row => row[6])].sort(([a], [b]) => a - b)
          .map(([id, records]) => ({ id, rows: records.length })),
      };
    }),
  };
  const root = join(output, 'encounters');
  await Promise.all(['places', 'species'].map(dir => mkdir(join(root, dir), { recursive: true })));
  const sourceRoot = join(root, 'sources', supplemental.source.id);
  await mkdir(sourceRoot, { recursive: true });
  await Promise.all(['manifest.json', 'LICENSE', 'crosswalk.json'].map(file => copyFile(new URL(file, PKHEX_SOURCE), join(sourceRoot, file))));
  const eventsRoot = join(root, 'sources', events.source.id);
  await mkdir(eventsRoot, { recursive: true });
  await Promise.all([copyFile(new URL('manifest.json', EVENTS_SOURCE), join(eventsRoot, 'manifest.json')),
    copyFile(new URL('../LICENSE', import.meta.url), join(eventsRoot, 'LICENSE'))]);
  await Promise.all([writeFile(join(root, 'index.json'), JSON.stringify(index)),
    writeFile(join(root, 'coverage.json'), JSON.stringify(coverage)),
    writeFile(join(sourceRoot, 'audit.json'), JSON.stringify(supplemental.audit)),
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
