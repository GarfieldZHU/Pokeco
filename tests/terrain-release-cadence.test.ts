import assert from 'node:assert/strict';
import test from 'node:test';
import { BASELINE_RELEASE, checkTerrainReleaseCadence, type TerrainReleaseRecord } from '../scripts/check-terrain-release-cadence.ts';

const release = (tag_name: string, published_at: string, extra: Partial<TerrainReleaseRecord> = {}): TerrainReleaseRecord => ({
  tag_name, published_at, draft: false, prerelease: false, assets: [{}], ...extra,
});
const baseline = release(BASELINE_RELEASE, '2026-12-18T06:59:02Z');
const at = (value: string) => new Date(value);

test('starts cadence after the v14 cleanup baseline and permits the first release', () => {
  const releases = [
    release('terrain-assets-v1', '2026-12-17T02:33:55Z'),
    release('terrain-assets-v12', '2026-12-18T06:47:47Z'),
    release('terrain-assets-v13', '2026-12-18T06:52:19Z'),
    baseline,
  ];
  assert.equal(checkTerrainReleaseCadence(releases, at('2026-12-21T02:00:00Z')).ok, true);
});

test('Monday through Thursday allow at most one release combined', () => {
  const releases = [baseline, release('terrain-assets-v15', '2026-12-21T02:00:00Z')];
  const result = checkTerrainReleaseCadence(releases, at('2026-12-21T10:30:00Z'));
  assert.equal(result.ok, false);
  assert.match(result.reason!, /Monday through Thursday/);
  assert.equal(checkTerrainReleaseCadence(releases, at('2026-12-24T15:59:59Z')).ok, false);
  assert.equal(checkTerrainReleaseCadence(releases, at('2026-12-24T16:00:00Z')).ok, true);
});

test('blocks a third release even on the weekend', () => {
  const releases = [
    baseline,
    release('terrain-assets-v15', '2026-12-21T02:00:00Z'),
    release('terrain-assets-v16', '2026-12-25T02:00:00Z'),
  ];
  const result = checkTerrainReleaseCadence(releases, at('2026-12-26T02:00:00Z'));
  assert.equal(result.ok, false);
  assert.match(result.reason!, /weekly limit of 2/);
});

test('Friday through Sunday have no daily cap while the weekly cap still applies', () => {
  assert.equal(checkTerrainReleaseCadence([
    baseline, release('terrain-assets-v15', '2026-12-25T02:00:00Z'),
  ], at('2026-12-25T10:00:00Z')).ok, true);
  assert.equal(checkTerrainReleaseCadence([
    baseline, release('terrain-assets-v15', '2026-12-25T02:00:00Z'),
    release('terrain-assets-v16', '2026-12-25T10:00:00Z'),
  ], at('2026-12-26T02:00:00Z')).ok, false);
});

test('drafts, releases without assets and unrelated tags do not consume cadence', () => {
  const releases = [
    baseline,
    release('terrain-assets-v15', '2026-12-21T02:00:00Z', { draft: true }),
    release('terrain-assets-v16', '2026-12-21T03:00:00Z', { assets: [] }),
    release('other-assets-v17', '2026-12-21T04:00:00Z'),
  ];
  assert.equal(checkTerrainReleaseCadence(releases, at('2026-12-21T10:30:00Z')).ok, true);
});

test('requires the retained v14 policy baseline', () => {
  assert.throws(() => checkTerrainReleaseCadence([], at('2026-12-21T02:00:00Z')), /terrain-assets-v14/);
});
