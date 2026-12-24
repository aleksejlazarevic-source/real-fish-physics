// node --test. Shark Tune: the defaults, ?shark=, and three sliders that are safe and do what they say.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.js';
import { SHARK_DEFAULT, SHARK_RANGE, sharksFromURL, tuneSharks } from '../src/sharks.js';
import { margin, wrap } from '../src/math.js';

const sharksOf = (world) => world.swimmers.filter((f) => ['leopard', 'blacktip'].includes(f.species));

test('the shark tune is the chosen one, and a world starts with it', () => {
  assert.deepEqual({ ...SHARK_DEFAULT }, { power: 0.8, wave: 0.95, glide: 1.1 });
  const world = createWorld({ seed: 's' });
  assert.deepEqual(world.sharkTune, { ...SHARK_DEFAULT });
  assert.deepEqual(world.tuneSharks(), { ...SHARK_DEFAULT });
});

test('the shark tune is held to its range, steps of .05, and ignores nonsense', () => {
  const world = createWorld({ seed: 's', sharkTune: { power: 99, wave: '0.88' } });
  assert.deepEqual(world.sharkTune, { power: 1.3, wave: 0.9, glide: 1.1 });
  assert.deepEqual(world.tuneSharks({ glide: -3, wave: 'big', other: 1 }), { power: 1.3, wave: 0.9, glide: 0.5 });
  assert.deepEqual(world.koi, createWorld({ seed: 's' }).koi);
});

test('?shark= takes three numbers or the copied values', () => {
  const read = (shark) => {
    globalThis.location = { search: '?' + new URLSearchParams({ shark }) };
    try { return tuneSharks({ ...SHARK_DEFAULT }, sharksFromURL()); } finally { delete globalThis.location; }
  };
  const other = { power: 1.2, wave: 0.9, glide: 0.7 };
  assert.deepEqual(read('1.2,0.9,0.7'), other);
  assert.deepEqual(read(JSON.stringify(other)), other);
  assert.deepEqual(read('{broken'), { ...SHARK_DEFAULT });
  assert.equal(sharksFromURL(), null);
});

test('every corner of the sliders keeps the sharks in the water, finite and unkinked', () => {
  for (let corner = 0; corner < 8; corner++) {
    const sharkTune = Object.fromEntries(Object.entries(SHARK_RANGE).map(([k, r], i) => [k, r[(corner >> i) & 1]]));
    const world = createWorld({ seed: 'corner' + corner, activity: 'lively', sharkTune });
    const was = new Map();
    for (let i = 0; i < 15 * 120; i++) {
      world.step();
      for (const f of sharksOf(world)) {
        const angle = f.points.slice(1).map((p, k) => Math.atan2(f.points[k].y - p.y, f.points[k].x - p.x));
        for (const p of f.points) assert.ok(margin(p.x, p.y) > 0, `${f.species} left the lagoon with ${JSON.stringify(sharkTune)}`);
        was.get(f)?.forEach((a, k) => assert.ok(Math.abs(wrap(angle[k] - a)) < 0.25, `${f.species} joint ${k} snapped`));
        was.set(f, angle);
      }
    }
  }
});

test('power makes them faster, wave bends them more, glide makes coasts longer', () => {
  const run = (sharkTune) => {
    const world = createWorld({ seed: 'dial', sharkTune }), out = { speed: 0, bend: 0, coast: 0 };
    let surges = 1;
    const was = new Map();
    for (let i = 0; i < 60 * 120; i++) {
      world.step();
      for (const f of sharksOf(world)) {
        const p = f.points;
        out.speed += f.speed;
        if (!f.turn) out.bend += Math.abs(wrap(Math.atan2(p[16].y - p[24].y, p[16].x - p[24].x) - Math.atan2(p[24].y - p[32].y, p[24].x - p[32].x)));
        if (!f.pushing) out.coast++;
        if (f.pushing && was.get(f) === false) surges++;
        was.set(f, f.pushing);
      }
    }
    out.coast /= surges;
    return out;
  };
  assert.ok(run({ power: 1.3 }).speed > 1.2 * run({ power: 0.7 }).speed);
  assert.ok(run({ wave: 1.3 }).bend > 1.2 * run({ wave: 0.7 }).bend);
  assert.ok(run({ glide: 2 }).coast > 1.2 * run({ glide: 0.5 }).coast);
});
