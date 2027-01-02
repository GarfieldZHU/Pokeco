import assert from 'node:assert/strict';
import test from 'node:test';
import { encounterPlacementMatches, dexResearchLink, encounterCamera, encounterHref, encounterLink, matchesEncounter, type Encounter } from '../typescript/encounter-data.ts';

test('map-to-dex navigation preserves location, area, version, method and condition', () => {
  const state = { location: 155, area: 417, species: 25, version: 44, method: 1, condition: 4 };
  assert.deepEqual(encounterLink(encounterHref('map', state)), state);
  assert.deepEqual(encounterLink(encounterHref('dex', state)), state);
  assert.equal(encounterLink('#pokedex/25'), undefined);
  assert.equal(encounterLink('#map/ecology?location=-2')?.location, undefined);
});

test('research links keep the explicit variety and game selection across tabs', () => {
  const state = { species: 52, variety: 10107, version: 29 };
  for (const tab of ['profile', 'moves', 'distribution'] as const) {
    const result = dexResearchLink(encounterHref('dex', state, tab));
    assert.equal(result.tab, tab);
    assert.equal(result.link.variety, 10107);
    assert.equal(result.link.version, 29);
    assert.equal(result.link.species, 52);
  }
  assert.equal(encounterLink(encounterHref('map', state))?.variety, 10107);
});

test('encounter filters match only the appropriate version, method and condition positions', () => {
  const row: Encounter = [1, 2, 3, 4, 25, 25, 6, 8, 12, 42, 43];
  assert.equal(matchesEncounter(row, { version: 4, method: 6, condition: 42 }), true);
  assert.equal(matchesEncounter(row, { version: 4, method: 6, condition: 25 }), false);
  assert.equal(matchesEncounter(row, { version: 5 }), false);
  assert.equal(matchesEncounter(row, { method: 12 }), false);
  assert.equal(matchesEncounter(row, {}), true);
});

test('encounter focus fits a long route with context across desktop and portrait layouts', () => {
  const spot = { view: { kind: 'world' as const }, anchor: [100, 82] as const, bounds: [30, 80, 110, 90] as const };
  for (const viewport of [[820, 500], [340, 500]] as const) {
    const unitScale = .5;
    const camera = encounterCamera(spot, viewport, unitScale, 30, 50);
    assert.deepEqual(camera.center, [70, 85]);
    assert.ok(camera.scale < 50);
    assert.ok(80 * unitScale * camera.scale <= viewport[0] - 110);
  }
});

test('a point keeps a closer view, and a world focus exits the region cluster band', () => {
  const view = { kind: 'scene' as const, sceneId: 'seabed' };
  assert.deepEqual(encounterCamera({ view, anchor: [125, 72] }, [360, 240], 1, 22, 18), {
    center: [125, 72], scale: 18,
  });
  assert.equal(encounterCamera({ view: { kind: 'world' }, anchor: [10, 10] }, [360, 240], 1, 100, 1, 2.75).scale, 2.75);
});

test('mixed-version locations cannot lend an XY marker to a roaming BW species', () => {
  const spot = {view: {kind: 'world'}, anchor: [1,2], versionIds: [23,24]} as const;
  assert.equal(encounterPlacementMatches(spot, undefined, new Set([17,18])), false);
  assert.equal(encounterPlacementMatches(spot, undefined, new Set([23])), true);
  assert.equal(encounterPlacementMatches(spot, 24, new Set([23])), false);
  assert.equal(encounterPlacementMatches(spot, 23, new Set([23])), true);
});
