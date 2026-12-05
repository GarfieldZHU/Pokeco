import assert from 'node:assert/strict';
import test from 'node:test';
import { encounterHref, encounterLink, matchesEncounter, type Encounter } from '../typescript/encounter-data.ts';

test('map-to-dex navigation preserves location, area, version, method and condition', () => {
  const state = { location: 155, area: 417, species: 25, version: 44, method: 1, condition: 4 };
  assert.deepEqual(encounterLink(encounterHref('map', state)), state);
  assert.deepEqual(encounterLink(encounterHref('dex', state)), state);
  assert.equal(encounterLink('#pokedex/25'), undefined);
  assert.equal(encounterLink('#map/ecology?location=-2')?.location, undefined);
});

test('encounter filters match only the appropriate version, method and condition positions', () => {
  const row: Encounter = [1, 2, 3, 4, 25, 25, 6, 8, 12, 42, 43];
  assert.equal(matchesEncounter(row, { version: 4, method: 6, condition: 42 }), true);
  assert.equal(matchesEncounter(row, { version: 4, method: 6, condition: 25 }), false);
  assert.equal(matchesEncounter(row, { version: 5 }), false);
  assert.equal(matchesEncounter(row, { method: 12 }), false);
  assert.equal(matchesEncounter(row, {}), true);
});
