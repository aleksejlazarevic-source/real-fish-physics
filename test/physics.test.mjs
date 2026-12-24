// node --test. The simulation needs no browser, so its promises can be checked here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.js';
import { X, Y, hypot, wrap } from '../src/math.js';

const run = (world, seconds, each) => { for (let i = 0; i < seconds * 120; i++) { world.step(); each?.(world); } return world; };
const course = (world) => world.swimmers.map((f) => [f.x, f.y, f.h]);

test('one seed always gives one run', () => {
  assert.deepEqual(course(run(createWorld({ seed: 'a' }), 10)), course(run(createWorld({ seed: 'a' }), 10)));
});

test('without a seed no two runs match', () => {
  assert.notDeepEqual(course(createWorld()), course(createWorld()));
});

for (const activity of ['calm', 'roam', 'lively'])
  test(`${activity}: nobody leaves the water, jumps or freezes`, () => {
    const world = createWorld({ seed: 'walls ' + activity, activity });
    const was = world.swimmers.map((f) => ({ x: f.x, y: f.y, h: f.h, far: 0 }));
    run(world, 40, () => world.swimmers.forEach((f, i) => {
      const p = was[i], d = hypot(f.x - p.x, f.y - p.y);
      assert.ok(f.x > 0 && f.x < X && f.y > 0 && f.y < Y, `${f.species} left the lagoon`);
      assert.ok(d < 8, `${f.species} jumped ${d} units in one step`);
      assert.ok(Math.abs(wrap(f.h - p.h)) < 0.12, `${f.species} snapped round`);
      p.far += d; p.x = f.x; p.y = f.y; p.h = f.h;
    }));
    was.forEach((p, i) => assert.ok(p.far > 5 * world.swimmers[i].L, `${world.swimmers[i].species} barely moved`));
  });

test('poses never repeat at 60, 120, 144, 165 or 240 Hz', () => {
  for (const hz of [60, 120, 144, 165, 240]) {
    const world = createWorld({ seed: 'hz' });
    let owed = 0, last = null;
    for (let i = 0; i < hz * 5; i++) {
      for (owed += 1 / hz; owed >= 1 / 120; owed -= 1 / 120) world.step();
      world.interpolate(owed * 120);
      const pose = world.swimmers.map((f) => f.view.points.map((p) => [p.x, p.y]).flat());
      // The very first pose stands still until the first step has been taken.
      if (last && world.steps > 1) pose.forEach((p, k) => assert.notDeepEqual(p, last[k], `${world.swimmers[k].species} at ${hz} Hz`));
      last = pose;
    }
  }
});

test('taps invite the nearest swimmer: koi always come, wide-turning animals when they can', () => {
  let came = 0;
  for (let n = 0; n < 24; n++) {
    const world = run(createWorld({ seed: 'tap' + n }), 2);
    const f = world.beckon(X / 2, Y / 2), { x, y } = f.target, before = hypot(f.x - x, f.y - y);
    let near = before;
    run(world, 6, () => (near = Math.min(near, hypot(f.x - x, f.y - y))));
    if (near < 0.9 * before || before < 0.38 * f.L) came++; // closer than .38 of its length counts as already there
    else assert.ok(f.L > 300, `${f.species} ignored the tap`);
  }
  assert.ok(came >= 12, `only ${came} of 24 came`);
});
