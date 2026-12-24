// Run with: node examples/node-headless.mjs
// Minimal headless example: steps the 120 Hz simulation in Node (no DOM, no WebGL)
// and reads blended poses from swimmer.view.
import { createWorld } from '../src/world.js';

const world = createWorld({
  seed: 'example',
  activity: 'roam',
  koi: { headFlex: 1.05, tailWave: 1.15, speed: 1.3, curiosity: 2 },
});

// Advance 2 seconds at 120 Hz, then beckon the nearest swimmer toward the center.
for (let i = 0; i < 240; i++) world.step();
const invited = world.beckon(1200, 675);
for (let i = 0; i < 60; i++) world.step();

// Blend halfway between step 299 and step 300 for display interpolation.
world.interpolate(0.5);

console.log(`t=${world.clock.toFixed(2)}s  beckoned=${invited.species}`);
for (const f of world.swimmers) {
  const snout = f.view.points[0];
  const tail = f.view.points[32];
  let extra = '';
  if (f.species === 'ray') {
    const mid = f.mesh.at(0.5);
    // Find a wingtip vertex among the referenced disc vertices (largest |v - 0.5|).
    let tipIdx = f.mesh.index[0], best = -1;
    for (let i = 0; i < f.mesh.disc; i++) {
      const idx = f.mesh.index[i];
      const span = Math.abs(f.view.ribs[idx * 8 + 5] - 0.5);
      if (span > best) { best = span; tipIdx = idx; }
    }
    const wingTipZ = f.view.ribs[tipIdx * 8 + 2];
    extra = `  axisMidZ=${mid.z.toFixed(1)}  wingTipZ=${wingTipZ.toFixed(1)}`;
  } else if (f.species === 'blacktip') {
    extra = `  caudalFlare=${f.view.flare.toFixed(3)}`;
  } else if (f.hz !== undefined) {
    // Koi pectoral fins live at view.ribs[188..195]: [sweep, pitch, bend, open] x 2.
    extra = `  hz=${f.hz.toFixed(2)}  pecOpen=${f.view.ribs[191].toFixed(2)}`;
  }
  console.log(
    `${f.species.padEnd(8)} pos=(${f.view.x.toFixed(1)}, ${f.view.y.toFixed(1)}) ` +
      `snout=(${snout.x.toFixed(0)},${snout.y.toFixed(0)}) tail=(${tail.x.toFixed(0)},${tail.y.toFixed(0)})` +
      extra,
  );
}
