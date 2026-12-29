import assert from 'node:assert/strict';
import test from 'node:test';
import { readWildSlots } from '../scripts/build-pkhex-encounters.ts';

test('PKHeX bin linker retains actual/met locations, species, form, level and restriction masks', () => {
  const bytes = Buffer.alloc(24);
  bytes.write('sv');
  bytes.writeUInt16LE(1, 2);
  bytes.writeUInt32LE(12, 4);
  bytes.writeUInt32LE(24, 8);
  bytes[12] = 6; bytes[14] = 8;
  bytes.writeUInt16LE(915, 16);
  bytes.set([1, 255, 4, 7, 9, 15], 18);
  assert.deepEqual(readWildSlots(bytes), [{ sourceId: 16, metLocation: 6, location: 8, species: 915,
    form: 1, gender: 255, min: 4, max: 7, time: 9, weather: 15 }]);
  const invalid = Buffer.from(bytes);
  invalid.writeUInt32LE(23, 8);
  assert.throws(() => readWildSlots(invalid), /bounds/);
  const invalidLevels = Buffer.from(bytes);
  invalidLevels[21] = 3;
  assert.throws(() => readWildSlots(invalidLevels), /wild slot/);
});
