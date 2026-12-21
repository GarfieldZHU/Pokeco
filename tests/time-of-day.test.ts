import assert from 'node:assert/strict';
import test from 'node:test';
import { TimeClock, localTimePeriod, type TimeState } from '../typescript/time-of-day.ts';
import { encounterTime, periodMask } from '../typescript/encounter-time.ts';
import { encounterHref, encounterLink, type Encounter } from '../typescript/encounter-data.ts';

const at = (hour: number, minute = 0) => new Date(2026, 11, 19, hour, minute);

test('local time windows use the device timezone and include boundary minutes', () => {
  assert.deepEqual([at(3, 59), at(4), at(9, 59), at(10), at(16, 59), at(17), at(19, 59), at(20), at(0)].map(localTimePeriod),
    ['night', 'morning', 'morning', 'day', 'day', 'dusk', 'dusk', 'night', 'night']);
});

test('clock and lighting switch are independent and isolated between instances', () => {
  const changes: TimeState[] = [];
  const clock = new TimeClock('day', false, next => changes.push(next));
  const other = new TimeClock('day', false, () => assert.fail('unrelated instance changed'));
  try {
    clock.set('night');
    assert.equal(clock.activePeriod(), undefined);
    clock.set('night', true);
    assert.equal(clock.activePeriod(), 'night');
    clock.set('day');
    assert.equal(clock.activePeriod(), undefined);
    clock.set('auto');
    clock.refresh(at(3));
    assert.equal(clock.activePeriod(), 'night');
    const before = changes.length;
    clock.refresh(at(3, 50));
    assert.equal(changes.length, before);
    clock.refresh(at(4));
    assert.equal(clock.activePeriod(), 'morning');
    assert.deepEqual(other.get(), { mode: 'day', resolved: 'day', enabled: false });
  } finally { clock.destroy(); other.destroy(); }
});

test('source time masks keep open and minute-specific evidence and use edition-aware dusk', () => {
  const conditions = new Map([[1, 'time-morning'], [2, 'time-day'], [3, 'time-night'], [4, 'time-dusk'], [5, 'time-04-00-to-19-59'], [6, 'swarm-yes']]);
  const row = (...ids: number[]): Encounter => [1, 2, 3, 4, 25, 25, 6, 8, 12, ...ids];
  assert.deepEqual(encounterTime(row(6), conditions), { mask: 15, evidence: 'unrestricted' });
  assert.deepEqual(encounterTime(row(5), conditions), { mask: 15, evidence: 'detailed' });
  assert.equal(encounterTime(row(2), conditions).mask, periodMask('day') | periodMask('dusk'));
  assert.equal(encounterTime(row(2), conditions, true).mask, periodMask('day'));
  assert.equal(encounterTime(row(4), conditions, true).mask, periodMask('dusk'));
  assert.equal(encounterTime(row(1, 3), conditions).mask, periodMask('morning') | periodMask('night'));
});

test('map and distribution links preserve explicit disabled lighting and opt-in time matching', () => {
  const link = { species: 163, time: 'night' as const, lighting: false, matchTime: true };
  for (const kind of ['map', 'dex'] as const) {
    const decoded = encounterLink(encounterHref(kind, link));
    assert.equal(decoded?.time, 'night');
    assert.equal(decoded?.lighting, false);
    assert.equal(decoded?.matchTime, true);
  }
  assert.equal(encounterLink('#map/ecology?time=invalid')?.time, undefined);
});
