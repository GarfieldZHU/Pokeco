import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type { RenderGeometry, QueryBounds } from '../typescript/render-geometry.ts';
import type { RegionalSheet } from '../typescript/regional.ts';
import type { AtlasFeature } from '../typescript/atlas-types.ts';
const root = new URL('../dist/', import.meta.url);
const release = JSON.parse(await readFile(new URL('release.json', root), 'utf8'));
const base = new URL(release.assets + '/', root);
const { wasmRenderGeometry, jsRenderGeometry, encodeRouteLines } = await import(new URL('render-geometry.js', base).href) as typeof import('../typescript/render-geometry.ts');
const bytes = await readFile(new URL('world.wasm', base));
const { instance } = await WebAssembly.instantiate(bytes);
const modern = wasmRenderGeometry(instance.exports)!;
assert.ok(instance.exports.atlas_route_index_build && instance.exports.atlas_bounds_index_build);
const legacyExports = { ...instance.exports };
for (const key of ['atlas_route_index_build', 'atlas_route_index_hits', 'atlas_bounds_index_build', 'atlas_bounds_index_query'])
    delete legacyExports[key];
const legacy = wasmRenderGeometry(legacyExports)!;
let seed = 8721;
function random() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; }
function stats(fn: () => void) { fn(); const values = []; for (let i = 0; i < 5; i++) {
    const start = performance.now();
    fn();
    values.push(performance.now() - start);
} values.sort((a, b) => a - b); return Number(values[2].toFixed(3)); }
const sheets = JSON.parse(await readFile(new URL('world-sheets.json', base), 'utf8')) as {
    id: string;
    sheet: RegionalSheet;
}[];
for (const { id, sheet } of sheets) {
    const routes = encodeRouteLines(sheet.segments);
    const tolerance = routes.modes.map((_, i) => i % 3 === 0 ? 0 : 1.5);
    const targets = Array.from({ length: 3000 }, () => [random() * sheet.size[0], random() * sheet.size[1]] as const);
    function hit(g: RenderGeometry, p: readonly [
        number,
        number
    ]) { const result = new Set<string>(); g.hitRoutes(routes, tolerance, p, result); return [...result]; }
    for (const p of targets.slice(0, 300))
        assert.deepEqual(hit(modern, p), hit(legacy, p), id);
    const run = (g: RenderGeometry) => () => { for (const p of targets)
        hit(g, p); };
    console.log(JSON.stringify({ sheet: id, segments: routes.data.length / 6, queries: targets.length, linearMs: stats(run(legacy)), indexedMs: stats(run(modern)) }));
}
const catalog = JSON.parse(await readFile(new URL('catalog.json', base), 'utf8')) as AtlasFeature[];
const placementBounds = catalog.flatMap(feature => feature.placements.filter(placement => placement.view.kind === 'world').map(placement => placement.bounds ?? [...placement.anchor, ...placement.anchor]));
const data = new Float64Array(placementBounds.flat());
const queries: QueryBounds[] = Array.from({ length: 5000 }, () => { const x = random() * 1440, y = random() * 900; return [x, y, x + 15, y + 15]; });
for (const bounds of queries.slice(0, 500))
    assert.deepEqual(modern.queryBounds(data, bounds), jsRenderGeometry.queryBounds(data, bounds));
// Evict the first handle, then query it again to verify lazy rebuilding.
for (let i = 0; i < 16; i++)
    modern.queryBounds(new Float64Array([i, i, i + 1, i + 1]), [0, 0, 16, 16]);
assert.deepEqual(modern.queryBounds(data, [0, 0, 1440, 900]), jsRenderGeometry.queryBounds(data, [0, 0, 1440, 900]));
const runBounds = (g: RenderGeometry) => () => { for (const bounds of queries)
    g.queryBounds(data, bounds); };
console.log(JSON.stringify({ scope: 'world placements', placements: data.length / 4, queries: queries.length, linearMs: stats(runBounds(legacy)), indexedMs: stats(runBounds(modern)) }));
// Dense synthetic stress: all candidates also run on the unindexed oracle.
const dense = new Float64Array(20000 * 4);
for (let i = 0; i < 20000; i++) {
    const x = random() * 1440, y = random() * 900;
    dense.set([x, y, x + 4, y + 4], i * 4);
}
for (const bounds of queries.slice(0, 200))
    assert.deepEqual(modern.queryBounds(dense, bounds), jsRenderGeometry.queryBounds(dense, bounds));
const denseRun = (g: RenderGeometry) => () => { for (const bounds of queries.slice(0, 2000))
    g.queryBounds(dense, bounds); };
console.log(JSON.stringify({ scope: '20k dense placements', placements: 20000, queries: 2000, linearMs: stats(denseRun(legacy)), indexedMs: stats(denseRun(modern)) }));
