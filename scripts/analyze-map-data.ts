import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { mapDataTables, type MapDataTable } from './build-map-data.ts';
import type { AtlasManifestV1 } from '../typescript/atlas-types.ts';

const schemas: Record<MapDataTable, string> = {
  features: "id:'VARCHAR', kind:'VARCHAR', coverage:'VARCHAR', en:'VARCHAR', zh:'VARCHAR', ja:'VARCHAR'",
  placements: "feature_id:'VARCHAR', view_id:'VARCHAR', ordinal:'INTEGER', x:'DOUBLE', y:'DOUBLE', min_x:'DOUBLE', min_y:'DOUBLE', max_x:'DOUBLE', max_y:'DOUBLE', layers:'VARCHAR[]'",
  views: "id:'VARCHAR', en:'VARCHAR', zh:'VARCHAR', ja:'VARCHAR', edition:'VARCHAR', layer:'VARCHAR', coverage:'VARCHAR', regions:'VARCHAR[]', min_x:'DOUBLE', min_y:'DOUBLE', max_x:'DOUBLE', max_y:'DOUBLE', space:'VARCHAR', registered_sheet:'VARCHAR', origin_x:'DOUBLE', origin_y:'DOUBLE', world_units_per_cell:'DOUBLE', surface_kind:'VARCHAR', surface_bounds:'DOUBLE[]'",
  transfers: "id:'VARCHAR', from_view:'VARCHAR', to_view:'VARCHAR', from_feature:'VARCHAR', to_feature:'VARCHAR', mode:'VARCHAR', reverse_id:'VARCHAR', requires:'VARCHAR[]', source:'VARCHAR'",
  geometry: "view_id:'VARCHAR', space:'VARCHAR', kind:'VARCHAR', subtype:'VARCHAR', feature_id:'VARCHAR', points:'DOUBLE[][]'",
  sources: "url:'VARCHAR', subject:'VARCHAR', relatesTo:'VARCHAR', title:'VARCHAR', basis:'VARCHAR'",
  routing_editions: "id:'VARCHAR', name:'VARCHAR', regions:'VARCHAR[]'",
  route_nodes: "edition_id:'VARCHAR', id:'VARCHAR', feature_id:'VARCHAR', layer:'VARCHAR'",
  route_ways: "edition_id:'VARCHAR', feature_id:'VARCHAR', ordinal:'INTEGER', mode:'VARCHAR', direction:'VARCHAR', nodes:'VARCHAR[]', requires:'VARCHAR[]', source:'VARCHAR'",
  route_conditions: "edition_id:'VARCHAR', id:'VARCHAR', en:'VARCHAR', zh:'VARCHAR', source:'VARCHAR'",
  world_links: "'from':'VARCHAR', 'to':'VARCHAR', kind:'VARCHAR', source:'VARCHAR'",
  coverage: "id:'VARCHAR', issue:'INTEGER', edition:'VARCHAR', subject:'VARCHAR', status:'VARCHAR', basis:'VARCHAR', source:'VARCHAR', claim:'VARCHAR', limitation:'VARCHAR', views:'VARCHAR[]', features:'VARCHAR[]'",
};
type MapDataIndex = { schemaVersion: number; tables: Record<MapDataTable, { path: string; rows: number }> };

const sqlPath = (path: string) => "'" + path.replaceAll("'", "''") + "'";
const presets = {
  summary: `select v.id, v.edition, v.space, count(p.feature_id)::integer as placements
    from views v left join placements p on v.id = p.view_id group by all order by v.id`,
  coverage: `select issue, edition, status, count(*)::integer as claims from coverage group by all order by all`,
  transfers: `select id, from_view, to_view, mode, requires, reverse_id from transfers
    where from_view <> 'world' order by from_view, id`,
  unmapped: `select id, en, zh, ja, coverage from features f
    where not exists (select 1 from placements p where p.feature_id = f.id) order by id`,
};
const validate = `
  select 'placement reference/coordinates' as problem from placements p
  left join features f on f.id = p.feature_id left join views v on v.id = p.view_id
  where f.id is null or v.id is null or not isfinite(p.x) or not isfinite(p.y)
  union all
  select 'geometry reference' from geometry g left join views v on v.id = g.view_id
  left join features f on f.id = g.feature_id where v.id is null or (g.feature_id is not null and f.id is null)
  union all
  select 'transfer reference' from transfers t
  where not exists (select 1 from placements p where p.feature_id = t.from_feature and p.view_id = t.from_view)
     or not exists (select 1 from placements p where p.feature_id = t.to_feature and p.view_id = t.to_view)
     or (t.reverse_id is not null and not exists (select 1 from transfers r
       where r.id = t.reverse_id and r.reverse_id = t.id and r.from_view = t.to_view
         and (r.to_view = t.from_view or t.from_view = 'world')))
  union all
  select 'coverage source missing' from coverage c where not exists (
    select 1 from sources s where s.url = c.source and s.subject = c.id and s.relatesTo = 'coverage-claim')
  union all
  select 'mapped coverage has no view' from coverage c where c.status = 'mapped' and len(c.views) = 0
  union all
  select 'coverage view missing' from coverage c, unnest(c.views) u(id)
    where not exists (select 1 from views v where v.id = u.id)
  union all
  select 'coverage feature missing' from coverage c, unnest(c.features) u(id)
    where not exists (select 1 from features f where f.id = u.id)
  union all
  select 'mapped coverage feature has no placement' from coverage c, unnest(c.features) u(id)
    where c.status = 'mapped' and not exists (
      select 1 from placements p where p.feature_id = u.id and list_contains(c.views, p.view_id))
  union all
  select 'route node missing' from route_ways w, unnest(w.nodes) u(id) where not exists (
    select 1 from route_nodes n where n.edition_id = w.edition_id and n.id = u.id
  )
  union all
  select 'route source missing' from route_ways w where not exists (
    select 1 from sources s where s.url = w.source and s.subject = w.edition_id || '/' || w.feature_id and s.relatesTo = 'route-topology'
  )
  union all
  select 'route condition missing' from route_ways w, unnest(w.requires) u(id) where not exists (
    select 1 from route_conditions c where c.edition_id = w.edition_id and c.id = u.id
  )
  union all
  select 'duplicate feature' from features group by id having count(*) > 1
  union all
  select 'duplicate view' from views group by id having count(*) > 1
  union all
  select 'duplicate transfer in view' from transfers group by id, from_view having count(*) > 1
  limit 20`;

export async function withMapData<T>(dist: string, action: (connection: DuckDBConnection, index: MapDataIndex) => Promise<T>): Promise<T> {
  const manifest: AtlasManifestV1 = JSON.parse(await readFile(join(dist, 'api/v1/manifest.json'), 'utf8'));
  if (!/^[0-9a-f]{24}$/.test(manifest.releaseId) || manifest.data !== 'map-data/index.json') {
    throw new Error('Build an atlas release with map data before analyzing it');
  }
  const assets = join(dist, 'assets', manifest.releaseId);
  const index: MapDataIndex = JSON.parse(await readFile(join(assets, manifest.data), 'utf8'));
  if (index.schemaVersion !== 1) throw new Error('Unsupported map data schema');
  const db = await DuckDBInstance.create(':memory:', {
    autoinstall_known_extensions: 'false', autoload_known_extensions: 'false',
  });
  try {
    const connection = await db.connect();
    try {
      for (const table of mapDataTables) {
        const path = 'map-data/' + table + '.ndjson';
        if (index.tables[table]?.path !== path) throw new Error('Invalid map data table: ' + table);
        const from = `read_ndjson(${sqlPath(join(assets, path))}, columns = {${schemas[table]}})`;
        await connection.run(`create view ${table} as select * from ${from}`);
      }
      return await action(connection, index);
    } finally {
      connection.disconnectSync();
    }
  } finally {
    db.closeSync();
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { dist: { type: 'string', default: 'dist' }, 'sql-file': { type: 'string' }, help: { type: 'boolean' } },
  });
  const [command] = positionals;
  if (values.help || (!command && !values['sql-file'])) {
    console.log('pnpm run data:analyze [--dist path] <summary|coverage|transfers|unmapped|validate>');
    console.log('pnpm run data:analyze [--dist path] --sql-file query.sql');
    return;
  }
  if (positionals.length > 1 || (command && values['sql-file']) || (command && command !== 'validate' && !Object.hasOwn(presets, command))) {
    throw new Error('Select a single listed analysis preset or a local SQL file');
  }
  const output = await withMapData(resolve(values.dist), async (connection, index) => {
    const rows = async (sql: string) => {
      const reader = await connection.runAndReadAll(sql);
      try { return reader.getRowObjectsJson(); } finally { reader.closeSync(); }
    };
    if (command === 'validate') {
      const violations = await rows(validate);
      if (violations.length) throw new Error('Invalid map data: ' + JSON.stringify(violations));
      for (const table of mapDataTables) {
        const [row] = await rows(`select count(*)::integer as rows from ${table}`);
        if (row.rows !== index.tables[table].rows) throw new Error('Map data row count mismatch: ' + table);
      }
      return { schemaVersion: index.schemaVersion, tables: index.tables };
    }
    const sql = values['sql-file'] ? await readFile(values['sql-file'], 'utf8') : presets[command as keyof typeof presets];
    return rows(sql);
  });
  console.log(JSON.stringify(output, null, 2));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
