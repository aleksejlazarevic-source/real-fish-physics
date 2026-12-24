// node --test. What the moods promise: six separate energies, eased and never snapped, that change pace and beat together.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.js';

const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
const correlation = (a, b) => {
  const p = mean(a), q = mean(b);
  let ab = 0, aa = 0, bb = 0;
  a.forEach((x, i) => { ab += (x - p) * (b[i] - q); aa += (x - p) ** 2; bb += (b[i] - q) ** 2; });
  return ab / Math.sqrt(aa * bb);
};

test('world.moods lists all six, and a seed replays them', () => {
  const [a, b, c] = ['m', 'm', 'n'].map((seed) => createWorld({ seed }));
  for (const w of [a, b, c]) for (let i = 0; i < 30 * 120; i++) w.step();
  assert.deepEqual(a.moods.map((m) => m.species), ['ray', 'leopard', 'sanke', 'kohaku', 'yamabuki', 'blacktip']);
  for (const m of a.moods) {
    assert.ok(['calm', 'cruise', 'lively'].includes(m.mood));
    for (const key of ['energy', 'goal', 'v', 'hz']) assert.ok(m[key] > 0 && Number.isFinite(m[key]), `${m.species} ${key}`);
  }
  assert.deepEqual(a.moods, b.moods);
  assert.notDeepEqual(a.moods.map((m) => m.energy), c.moods.map((m) => m.energy));
});

test('every opening has contrast: the liveliest starts well above the calmest', () => {
  for (let n = 0; n < 60; n++) {
    const energies = createWorld({ seed: 'open' + n }).moods.map((m) => m.energy);
    assert.ok(Math.max(...energies) - Math.min(...energies) > 0.35, `seed open${n}: ${energies}`);
  }
});

test('moods are held 7 to 18 s, eased over 2.5 to 4.5 s, and each swimmer keeps its own clock', () => {
  const holds = [], eases = [], changes = [];
  let fastest = 0;
  for (const seed of ['1', '2']) {
    const world = createWorld({ seed });
    // Only the clock and the moods run here, so minutes take no time.
    const last = world.swimmers.map(() => null);
    for (let i = 1; i <= 240 * 120; i++) {
      world.clock = i / 120;
      world.swimmers.forEach((f, k) => {
        const was = f.mood.energy;
        f.mood.step();
        fastest = Math.max(fastest, Math.abs(f.mood.energy - was) * 120);
        const l = last[k];
        if (l?.shifting !== f.mood.shifting) {
          if (l?.since) (l.shifting ? eases : holds).push(world.clock - l.since);
          if (f.mood.shifting) changes.push(seed + ' ' + world.clock.toFixed(1));
          last[k] = { shifting: f.mood.shifting, since: l && world.clock };
        }
      });
    }
  }
  assert.ok(holds.length > 60 && eases.length > 60);
  assert.ok(Math.min(...holds) > 6.9 && Math.max(...holds) < 18.1, `held ${Math.min(...holds)} to ${Math.max(...holds)} s`);
  assert.ok(Math.min(...eases) > 2.4 && Math.max(...eases) < 4.6, `eased ${Math.min(...eases)} to ${Math.max(...eases)} s`);
  assert.ok(fastest < 0.5, `energy moved at ${fastest} a second`);
  assert.ok(new Set(changes).size > 0.9 * changes.length, 'changes come together');
});

test('energies vary independently, and a livelier swimmer goes faster and beats faster', () => {
  const E = [], V = [], H = [];
  for (const seed of ['1', '2', '3']) {
    const world = createWorld({ seed });
    for (let s = 0; s < 80; s++) {
      const sum = world.swimmers.map(() => [0, 0, 0]);
      for (let i = 0; i < 120; i++) {
        world.step();
        world.moods.forEach((m, k) => { sum[k][0] += m.energy / 120; sum[k][1] += m.v / 120; sum[k][2] += m.hz / 120; });
      }
      if (s > 4) sum.forEach(([e, v, h], k) => { (E[k] ??= []).push(e); (V[k] ??= []).push(v); (H[k] ??= []).push(h); });
    }
  }
  E.forEach((e, k) => {
    assert.ok(Math.max(...e) - Math.min(...e) > 0.35, `swimmer ${k} hardly changes`);
    assert.ok(correlation(e, V[k]) > 0.4, `swimmer ${k}: speed follows energy by only ${correlation(e, V[k])}`);
    assert.ok(correlation(e, H[k]) > 0.3, `swimmer ${k}: beat follows energy by only ${correlation(e, H[k])}`);
    for (let j = 0; j < k; j++) assert.ok(correlation(e, E[j]) < 0.8, `swimmers ${j} and ${k} share a mood`);
  });
  const gaps = E[0].map((_, i) => Math.max(...E.map((e) => e[i])) - Math.min(...E.map((e) => e[i]))).sort((a, b) => a - b);
  assert.ok(gaps[gaps.length >> 1] > 0.3, `usual gap between calmest and liveliest is ${gaps[gaps.length >> 1]}`);
});
