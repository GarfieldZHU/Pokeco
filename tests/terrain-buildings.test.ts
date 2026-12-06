import assert from 'node:assert/strict';
import test from 'node:test';
import { TERRAIN_MOTIFS, terrainTextureResolution } from '../typescript/terrain-motifs.ts';
import { townBuildingOpacity } from '../typescript/town-buildings.ts';

test('terrain detail density uses three bounded resolution tiers', () => {
  assert.equal(Object.keys(TERRAIN_MOTIFS).length, 11);
  assert.equal(terrainTextureResolution(.5), 1);
  assert.equal(terrainTextureResolution(1.25), 2);
  assert.equal(terrainTextureResolution(2.4), 4);
  assert.equal(terrainTextureResolution(40), 4);
});

test('town exteriors fade in within one readable zoom band', () => {
  assert.equal(townBuildingOpacity(1.5), 0);
  assert.equal(townBuildingOpacity(6), 0);
  assert.equal(townBuildingOpacity(8), .5);
  assert.equal(townBuildingOpacity(10), 1);
  assert.equal(townBuildingOpacity(28), 1);
});
