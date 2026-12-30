import assert from 'node:assert/strict';

type Segment = {
  key: string;
  feature: string;
  mode: string;
  points: number[][];
  route?: { requires: string[] };
  runs: { fallback: boolean; points: number[][]; start: number; end: number; width: number; shoulder: number }[];
};

// An approach to Surf may have a short unpaved tail, never a paved road across water.
export function auditRoadRuns(segments: Segment[]) {
  const shore = new Set<string>();
  const unique = new Map<string, Segment>();
  const paired = new Set<string>();
  for (const s of segments) {
    if (s.mode === 'surf') {
      shore.add(s.points[0].join());
      shore.add(s.points.at(-1)!.join());
    }
  }
  for (const segment of segments) {
    const {key, runs, points} = segment;
    const other = unique.get(key);
    if (other) {
      assert.ok(!paired.has(key), "Duplicate road " + key);
      paired.add(key);
      // Black City and White Forest occupy the same cell but never coexist.
      assert.deepEqual(other.points, points, 'Conflicting geometry ' + key);
      const pair = [other, segment].map(s => s.route?.requires.filter(c => c === 'black-only' || c === 'white-only'));
      assert.deepEqual(pair.sort(), [['black-only'], ['white-only']], 'Duplicate road ' + key);
      assert.equal(other.feature, segment.feature);
      assert.equal(other.mode, segment.mode);
    }
    unique.set(key, segment);
    if (!runs.length) continue;
    // Road geometry may start at a door instead of the graph node beneath the roof.
    let last = runs[0].points[0], distance = 0;
    const total = runs.at(-1)!.end;
    for (const run of runs) {
      assert.ok(run.points.length >= 2 && run.end > run.start, 'Empty road ' + key);
      assert.ok(Math.abs(run.start - distance) < 1e-6, 'Texture phase jump ' + key);
      assert.ok(Math.hypot(last[0]-run.points[0][0],last[1]-run.points[0][1]) < 1e-6, 'Detached material ' + key);
      if (run.fallback) {
        assert.ok(run.width === .45 && run.shoulder === 0, 'Paved crossing ' + key);
        const from = run.end <= 2.000001 && shore.has(points[0].join());
        const to = total - run.start <= 2.000001 && shore.has(points.at(-1)!.join());
        assert.ok(from || to, 'Unregistered water crossing ' + key);
      }
      last = run.points.at(-1)!;
      distance = run.end;
    }
  }
}
