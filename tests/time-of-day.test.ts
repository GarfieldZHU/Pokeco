import assert from 'node:assert/strict';
import test from 'node:test';
import { TimeClock, localTimePeriod, type TimeState } from '../typescript/time-of-day.ts';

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
