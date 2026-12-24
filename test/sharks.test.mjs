// node --test. What the sharks promise: surge and glide instead of a fixed speed, and no stall in a turn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVITIES, createWorld } from '../src/world.js';

const sharksOf = (world) => world.swimmers.filter((f) => ['leopard', 'blacktip'].includes(f.species));
const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;

test('sharks surge and glide: strokes build speed, coasts spend it, and the beat rises with the work', () => {
  const seen = {};
  for (const seed of ['a', 'b', 'surge']) {
    const world = createWorld({ seed });
    const last = new Map(sharksOf(world).map((f) => [f, { speed: f.speed, pushing: f.pushing, since: 0 }]));
    for (let i = 0; i < 45 * 120; i++) {
      world.step();
      for (const [f, l] of last) {
        const s = (seen[f.species] ??= { surges: 0, work: [], rest: [], gain: [], loss: [] });
        if (f.pushing !== l.pushing) l.since = 0;
        if (f.pushing && !l.pushing) s.surges++;
        // Turns are their own work, and muscle takes a moment to gather and to let go: judge the straights, .4 s into each phase.
        if (!f.turn && l.since++ > 48) {
          (f.pushing ? s.work : s.rest).push(f.hz);
          (f.pushing ? s.gain : s.loss).push(((f.speed - l.speed) / f.L) * 120);
        }
        l.speed = f.speed;
        l.pushing = f.pushing;
      }
    }
  }
  for (const [species, s] of Object.entries(seen)) {
    assert.ok(s.surges > 20, `${species}: only ${s.surges} surges in 135 s`);
    assert.ok(mean(s.gain) > 0.1, `${species} speeds up by ${mean(s.gain)} lengths/s² while stroking`);
    assert.ok(mean(s.loss) < -0.1, `${species} slows by ${mean(s.loss)} lengths/s² while gliding`);
    assert.ok(mean(s.work) > 1.2 * mean(s.rest), `${species} beats ${mean(s.work)} working, ${mean(s.rest)} gliding`);
  }
});

// A stall: the tail tip works above .45 body lengths/s (rms over half a second) while the shark makes under .5.
// Without the least working speed in motor() these runs stall 3 to 22% of the time.
for (const activity of ACTIVITIES)
  test(`${activity}: 0 stalls, in turns or out of them`, () => {
    let turning = 0;
    for (const seed of ['1', '2', '3']) {
      const world = createWorld({ seed, activity });
      const tails = new Map(sharksOf(world).map((f) => [f, { at: null, sum: [] }]));
      for (let i = 0; i < 40 * 120; i++) {
        world.step();
        for (const [f, tail] of tails) {
          const p = f.points, a = Math.atan2(p[2].y - p[10].y, p[2].x - p[10].x), v = f.speed / f.L;
          const at = (-(p[32].x - p[8].x) * Math.sin(a) + (p[32].y - p[8].y) * Math.cos(a)) / f.L;
          if (tail.at !== null) tail.sum.push(((at - tail.at) * 120) ** 2);
          tail.at = at;
          if (tail.sum.length > 60) tail.sum.shift();
          if (i < 300) continue;
          if (f.turn) turning++;
          assert.ok(!(Math.sqrt(mean(tail.sum)) > 0.45 && v < 0.5), `${f.species} (seed ${seed}) stalls at ${v} lengths/s, ${i / 120} s in`);
          assert.ok(v > 0.4 && v < 2, `${f.species} at ${v} lengths/s`);
        }
      }
    }
    assert.ok(turning > 2000, 'too few turns to judge');
  });
