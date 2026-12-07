import assert from 'node:assert/strict';
import test from 'node:test';
import { compareAtlasReleases, reportMarkdown } from '../scripts/compare-atlas-releases.ts';

const snapshot = {
  release: { id: 'base', commit: null },
  features: [{ id: 'test/town', coverage: 'schematic' }, { id: 'test/old' }],
  views: [{ id: 'world', space: 'world-logical' }, { id: 'scene/test', space: 'scene-cells' }],
  transfers: [{ id: 'cave', from_view: 'world', source: 'old' }],
  placements: [{ view_id: 'world', feature_id: 'test/town', x: 10, y: 8 }, { view_id: 'scene/test', feature_id: 'test/town', x: 2, y: 2 }],
  sources: [{ subject: 'test/town', relatesTo: 'feature-metadata', url: 'example/b' },
    { subject: 'test/town', relatesTo: 'feature-metadata', url: 'example/a' }],
  coverage: [{ id: 'test-town', status: 'dynamic', basis: 'game-reference' }],
};

test('release diffs preserve identity, evidence and coordinate spaces', () => {
  const after = {
    release: { id: 'changed', commit: null },
    features: [{ id: 'test/new' }, { id: 'test/town', coverage: 'schematic' }],
    views: [{ id: 'world', space: 'world-logical' }, { id: 'scene/test', space: 'world-logical' }],
    transfers: [{ id: 'cave', from_view: 'world', source: 'new' }],
    placements: [{ view_id: 'scene/test', feature_id: 'test/town', x: 3, y: 3 }, { view_id: 'world', feature_id: 'test/town', x: 9, y: 12 }],
    sources: [{ subject: 'test/town', relatesTo: 'feature-metadata', url: 'example/c' }],
    coverage: [{ id: 'test-town', status: 'mapped', basis: 'official' }],
  };
  const report = compareAtlasReleases(snapshot, after);
  assert.deepEqual(report.features.added, [{ id: 'test/new' }]);
  assert.deepEqual(report.features.removed, [{ id: 'test/old' }]);
  assert.deepEqual(report.transfers.changed.map(change => change.key), [['cave', 'world']]);
  assert.equal(report.sources.changed.length, 1);
  assert.deepEqual(report.placements.changed.map(change => [change.comparable, change.delta]), [
    [false, null], [true, [-1, 4]],
  ]);
  assert.equal(report.coverage.dynamicChanges.changed[0].before.status, 'dynamic');
  const markdown = reportMarkdown(report);
  assert.match(markdown, /changed coordinate frame from `scene-cells` to `world-logical`/);
  assert.match(markdown, /references changed from `example\/a`, `example\/b` to `example\/c`/);
  const sorted = { ...snapshot, sources: [...snapshot.sources].reverse(), features: [...snapshot.features].reverse() };
  assert.equal(reportMarkdown(compareAtlasReleases(sorted, after)), markdown);
  assert.deepEqual(compareAtlasReleases(sorted, snapshot).sources.changed, []);
});
