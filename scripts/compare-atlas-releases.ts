import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { withMapData } from './analyze-map-data.ts';

type Row = Record<string, unknown>;
type ReleaseId = { id: string; commit: string | null };
type Snapshot = {
  release: ReleaseId;
  features: Row[];
  views: Row[];
  transfers: Row[];
  placements: Row[];
  sources: Row[];
  coverage: Row[];
};
type Changed = { key: string[]; before: Row; after: Row };
type Changes = { added: Row[]; removed: Row[]; changed: Changed[] };
const queryVersion = 1;

function keyFor(row: Row, keys: readonly string[]): string {
  const id = keys.map(key => row[key]);
  if (id.some(part => typeof part !== 'string' || !part.length)) throw new Error('Map data row has an invalid key');
  return JSON.stringify(id);
}

function indexBy(rows: readonly Row[], keys: readonly string[]): Map<string, Row> {
  const entries = rows.map(row => [keyFor(row, keys), row] as const);
  const index = new Map(entries);
  if (index.size !== entries.length) throw new Error('Duplicate map data identity: ' + keys.join(', '));
  return index;
}

function compareRows(before: readonly Row[], after: readonly Row[], identity: readonly string[]): Changes {
  const a = indexBy(before, identity);
  const b = indexBy(after, identity);
  const result: Changes = { added: [], removed: [], changed: [] };
  for (const id of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const previous = a.get(id);
    const next = b.get(id);
    if (!previous) result.added.push(next!);
    else if (!next) result.removed.push(previous);
    else if (JSON.stringify(previous) !== JSON.stringify(next)) {
      result.changed.push({ key: JSON.parse(id) as string[], before: previous, after: next });
    }
  }
  return result;
}

function grouped(rows: readonly Row[], identity: readonly string[], field: string): Row[] {
  const records = Map.groupBy(rows, row => keyFor(row, identity));
  return [...records.values()].map(values => {
    const head = values[0];
    const id = Object.fromEntries(identity.map(key => [key, head[key]]));
    const ordered = values.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => !identity.includes(key))))
      .map(row => JSON.stringify(row)).sort().map(row => JSON.parse(row) as Row);
    return { ...id, [field]: ordered };
  });
}

function evidenceTotals(rows: readonly Row[]): Row[] {
  return grouped(rows.map(({ status, basis }) => ({ status, basis })), ['status', 'basis'], 'claims')
    .map(({ status, basis, claims }) => ({ status, basis, claims: (claims as Row[]).length }))
    .sort((a, b) => {
      const left = String(a.status) + '/' + String(a.basis);
      const right = String(b.status) + '/' + String(b.basis);
      return left < right ? -1 : Number(left > right);
    });
}

export function compareAtlasReleases(before: Snapshot, after: Snapshot) {
  const views = compareRows(before.views, after.views, ['id']);
  const beforeViews = indexBy(before.views, ['id']);
  const afterViews = indexBy(after.views, ['id']);
  const frame = (view: Row | undefined): Row => {
    if (!view) throw new Error('A placement references an unknown view');
    return { space: view.space, registeredSheet: view.registered_sheet, origin: [view.origin_x, view.origin_y],
      worldUnitsPerCell: view.world_units_per_cell };
  };
  const from = grouped(before.placements, ['view_id', 'feature_id'], 'positions');
  const to = grouped(after.placements, ['view_id', 'feature_id'], 'positions');
  const positions = compareRows(
    from.map(row => ({ ...row, frame: frame(beforeViews.get(keyFor({ id: row.view_id }, ['id']))) })),
    to.map(row => ({ ...row, frame: frame(afterViews.get(keyFor({ id: row.view_id }, ['id']))) })),
    ['view_id', 'feature_id'],
  );
  const movements = positions.changed.map(({ key, before, after }) => {
    const a = before.positions as Row[];
    const b = after.positions as Row[];
    const comparable = JSON.stringify(before.frame) === JSON.stringify(after.frame);
    const dx = (b[0].x as number) - (a[0].x as number);
    const dy = (b[0].y as number) - (a[0].y as number);
    return { key, before, after, comparable, delta: comparable && a.length === 1 && b.length === 1
      && (dx !== 0 || dy !== 0) ? [dx, dy] : null };
  });
  const coverage = compareRows(before.coverage, after.coverage, ['id']);
  const dynamic = (row: Row): boolean => row.status === 'dynamic';
  return {
    queryVersion,
    before: before.release,
    after: after.release,
    features: compareRows(before.features, after.features, ['id']),
    views,
    transfers: compareRows(before.transfers, after.transfers, ['id', 'from_view']),
    sources: compareRows(grouped(before.sources, ['subject', 'relatesTo'], 'references'),
      grouped(after.sources, ['subject', 'relatesTo'], 'references'), ['subject', 'relatesTo']),
    placements: { added: positions.added, removed: positions.removed, changed: movements },
    coverage: {
      before: evidenceTotals(before.coverage), after: evidenceTotals(after.coverage),
      ...coverage,
      dynamicChanges: {
        added: coverage.added.filter(dynamic),
        removed: coverage.removed.filter(dynamic),
        changed: coverage.changed.filter(change => dynamic(change.before) || dynamic(change.after)),
      },
    },
  };
}

type Report = ReturnType<typeof compareAtlasReleases>;

export function reportMarkdown(report: Report): string {
  const code = (value: unknown) => '`' + String(value).replaceAll('`', 'ˋ').replaceAll('\n', ' ') + '`';
  const pair = (row: Row, keys: readonly string[]) => keys.map(key => code(row[key])).join(' / ');
  const lines = [
    '# Atlas release comparison',
    '',
    `Base release ${code(report.before.id)} at ${code(report.before.commit ?? 'local build')}`,
    '',
    `Compared release ${code(report.after.id)} at ${code(report.after.commit ?? 'local build')}`,
    '',
    `Query version ${report.queryVersion}`,
    '',
    '| Records | Added | Removed | Changed |',
    '| --- | ---: | ---: | ---: |',
  ];
  const sections = [
    ['Features', report.features, ['id']], ['Views', report.views, ['id']],
    ['Transfers', report.transfers, ['id', 'from_view']], ['Evidence sources', report.sources, ['subject', 'relatesTo']],
    ['Placements', report.placements, ['view_id', 'feature_id']], ['Coverage', report.coverage, ['id']],
    ['Dynamic coverage', report.coverage.dynamicChanges, ['id']],
  ] as const;
  for (const [label, data] of sections) lines.push(`| ${label} | ${data.added.length} | ${data.removed.length} | ${data.changed.length} |`);
  for (const [label, data, identity] of sections) {
    lines.push('', '## ' + label, '');
    for (const row of data.added) lines.push('- Added ' + pair(row, identity));
    for (const row of data.removed) lines.push('- Removed ' + pair(row, identity));
    for (const { key, before, after } of data.changed) {
      const entry = key.map(code).join(' / ');
      if (label === 'Coverage' || label === 'Dynamic coverage') {
        lines.push(`- ${entry} went from ${code(before.status)} with ${code(before.basis)} evidence to ${code(after.status)} with ${code(after.basis)} evidence.`);
        continue;
      }
      if (label === 'Evidence sources') {
        const urls = (value: unknown) => (value as Row[]).map(row => code(row.url)).join(', ');
        lines.push(`- ${entry} references changed from ${urls(before.references)} to ${urls(after.references)}.`);
        continue;
      }
      const changed = Object.keys(before).filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
      lines.push('- ' + entry + ' changed ' + changed.map(code).join(', '));
    }
  }
  lines.push('', '## Coordinate changes', '');
  for (const move of report.placements.changed) {
    const previous = move.before.frame as Row;
    const next = move.after.frame as Row;
    const name = move.key.map(code).join(' / ');
    if (!move.comparable) lines.push(`- ${name} changed coordinate frame from ${code(previous.space)} to ${code(next.space)}.`);
    else if (move.delta) lines.push(`- ${name} moved by ${code(JSON.stringify(move.delta))} in ${code(next.space)}.`);
    else lines.push(`- ${name} changed the placement bounds or set in ${code(next.space)}.`);
  }
  lines.push('', '## Coverage status and evidence', '',
    '| Status | Evidence basis | Before | After |', '| --- | --- | ---: | ---: |');
  const quality = (rows: Row[]) => new Map(rows.map(row => [keyFor(row, ['status', 'basis']), row.claims]));
  const a = quality(report.coverage.before);
  const b = quality(report.coverage.after);
  for (const id of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const [status, basis] = JSON.parse(id) as string[];
    lines.push(`| ${code(status)} | ${code(basis)} | ${a.get(id) ?? 0} | ${b.get(id) ?? 0} |`);
  }
  return lines.join('\n') + '\n';
}

export async function readAtlasSnapshot(dist: string): Promise<Snapshot> {
  const record = JSON.parse(await readFile(join(dist, 'release.json'), 'utf8')) as { commit: string | null; assets: string };
  const id = /^assets\/([a-f0-9]{24})$/.exec(record.assets)?.[1];
  const manifest = JSON.parse(await readFile(join(dist, 'api/v1/manifest.json'), 'utf8')) as { releaseId: string };
  if (!id || id !== manifest.releaseId || (record.commit !== null && !/^[a-f0-9]{40}$/.test(record.commit))) {
    throw new Error('The release and API manifests do not identify the same build');
  }

  return withMapData(dist, async connection => {
    const rows = async (query: string) => {
      const result = await connection.runAndReadAll(query);
      try { return result.getRowObjectsJson(); } finally { result.closeSync(); }
    };
    return {
      release: { id, commit: record.commit },
      features: await rows('select * from features'),
      views: await rows('select * from views'),
      transfers: await rows('select * from transfers'),
      placements: await rows('select * exclude (ordinal) from placements'),
      sources: await rows('select * from sources'),
      coverage: await rows('select * from coverage'),
    };
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    format: { type: 'string', default: 'json' }, output: { type: 'string' },
  } });
  const [from, to, extra] = positionals;
  if (!from || !to || extra || !['json', 'markdown'].includes(values.format)) {
    throw new Error('Use compare-atlas-releases.ts FROM_DIST TO_DIST [--format json|markdown] [--output FILE]');
  }
  const [a, b] = await Promise.all([readAtlasSnapshot(resolve(from)), readAtlasSnapshot(resolve(to))]);
  const report = compareAtlasReleases(a, b);
  const body = values.format === 'markdown' ? reportMarkdown(report) : JSON.stringify(report, null, 2) + '\n';
  if (values.output) await writeFile(resolve(values.output), body);
  else process.stdout.write(body);
}
