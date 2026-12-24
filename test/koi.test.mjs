// node --test. What the koi promise: a lab stroke that never stops, one smooth back, and four safe sliders.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.js';
import { KOI_DEFAULT, KOI_RANGE, koiFromURL, tuneKoi } from '../src/koi.js';
import { TROUT_MIDLINES } from '../src/data/trout-midlines.js';
import { margin, wrap } from '../src/math.js';

const KOI = ['sanke', 'kohaku', 'yamabuki'];
const koiOf = (world) => world.swimmers.filter((f) => KOI.includes(f.species));
const bends = (f) => Array.from({ length: 7 }, (_, k) => {
  const [a, b, c] = [0, 4, 8].map((d) => f.points[k * 4 + d]);
  return wrap(Math.atan2(a.y - b.y, a.x - b.x) - Math.atan2(b.y - c.y, b.x - c.x));
});

test('the tune is the chosen one, and a world starts with it', () => {
  assert.deepEqual({ ...KOI_DEFAULT }, { headFlex: 1.25, tailWave: 1.15, speed: 1.05, curiosity: 1.5 });
  assert.deepEqual(createWorld({ seed: 'k' }).koi, { ...KOI_DEFAULT });
});

test('the tune is held to its range, steps of .05, and ignores nonsense', () => {
  const tune = tuneKoi({ ...KOI_DEFAULT }, { headFlex: 99, tailWave: -3, speed: '1.12', curiosity: 'fast', other: 1 });
  assert.deepEqual(tune, { headFlex: 1.75, tailWave: 0.75, speed: 1.1, curiosity: 1.5 });
  assert.deepEqual(tuneKoi({ ...KOI_DEFAULT }, null), { ...KOI_DEFAULT });
});

test('?koi= takes four numbers or the copied values', () => {
  const read = (koi) => {
    globalThis.location = { search: '?' + new URLSearchParams({ koi }) };
    try { return tuneKoi({ ...KOI_DEFAULT }, koiFromURL()); } finally { delete globalThis.location; }
  };
  const other = { headFlex: 0.9, tailWave: 1.3, speed: 0.7, curiosity: 0.6 };
  assert.deepEqual(read('0.9,1.3,0.7,0.6'), other);
  assert.deepEqual(read(JSON.stringify(other)), other);
  assert.deepEqual(read('{broken'), { ...KOI_DEFAULT });
  assert.equal(koiFromURL(), null);
});

test('three trials, slowest first, 32 segments each', () => {
  assert.deepEqual(TROUT_MIDLINES.map((d) => d.clip), [220, 227, 88]);
  assert.ok(TROUT_MIDLINES.every((d, i) => !i || d.u > TROUT_MIDLINES[i - 1].u));
  for (const d of TROUT_MIDLINES) assert.ok(d.bend.length === 32 && [d.com, ...d.bend].every((q) => q.length === 4 && q.every(Number.isFinite)));
});

test('koi never glide: the tail always beats, and speed always matches the beats', () => {
  const world = createWorld({ seed: 'beat' });
  for (let i = 0; i < 60 * 120; i++) {
    world.step();
    for (const f of koiOf(world)) {
      const v = f.speed / f.L, stride = v / f.hz;
      assert.ok(v > 0.5 && v < 1.65, `${f.species} at ${v} lengths/s`);
      assert.ok(f.hz > 1.1, `${f.species} idles at ${f.hz} beats/s`);
      assert.ok(stride > 0.45 && stride < 0.62, `${f.species} covers ${stride} of its length a beat`);
    }
  }
});

for (const [name, koi] of [['the chosen tune', null], ['the strongest tune', Object.fromEntries(Object.entries(KOI_RANGE).map(([k, r]) => [k, r[1]]))]])
  test(`the back stays smooth and in the water with ${name}`, () => {
    const world = createWorld({ seed: 'smooth', koi }), kept = new Map();
    let jolt = 0;
    for (let i = 0; i < 40 * 120; i++) {
      world.step();
      for (const f of koiOf(world)) {
        const past = kept.get(f) ?? kept.set(f, []).get(f);
        past.push(bends(f));
        // Third difference of every bend, in radians: a kink in motion shows here long before the eye sees it. Measured over 120 s:
        // .0017 at most with the chosen tune, .0032 with the strongest, .0058 for the sharks, .023 for the earlier spring-driven koi.
        if (past.length > 4) past.shift();
        if (past.length === 4) for (let k = 0; k < 7; k++) jolt = Math.max(jolt, Math.abs(past[3][k] - 3 * past[2][k] + 3 * past[1][k] - past[0][k]));
        for (const p of f.points) assert.ok(margin(p.x, p.y) > 0, `${f.species} left the lagoon`);
      }
    }
    assert.ok(jolt < 0.004, `bend jolts by ${jolt}`);
  });

test('moving a slider changes the bend without a jump', () => {
  const world = createWorld({ seed: 'slide' });
  const step = () => {
    const was = koiOf(world).map(bends);
    world.step();
    return Math.max(...koiOf(world).flatMap((f, i) => bends(f).map((b, k) => Math.abs(b - was[i][k]))));
  };
  for (let i = 0; i < 600; i++) step();
  let calm = 0, moved = 0;
  for (let i = 0; i < 240; i++) calm = Math.max(calm, step());
  assert.deepEqual(world.tuneKoi({ headFlex: 1.75, tailWave: 1.45 }), { ...KOI_DEFAULT, headFlex: 1.75, tailWave: 1.45 });
  for (let i = 0; i < 240; i++) moved = Math.max(moved, step());
  assert.ok(moved < 2.2 * calm, `${moved} against ${calm}`);
});

test('headFlex bends the shoulders, tailWave the tail', () => {
  const swing = (koi, k) => {
    const world = createWorld({ seed: 'dial', koi });
    let sum = 0;
    for (let i = 0; i < 1200; i++) { world.step(); for (const f of koiOf(world)) sum += Math.abs(bends(f)[k]); }
    return sum;
  };
  assert.ok(swing({ headFlex: 1.75 }, 1) > swing({ headFlex: 0.75 }, 1));
  assert.ok(swing({ tailWave: 1.45 }, 6) > swing({ tailWave: 0.75 }, 6));
});
