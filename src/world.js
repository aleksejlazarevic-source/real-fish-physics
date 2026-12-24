// The simulation. No DOM and no WebGL, so it also runs in Node, a worker or under another renderer.
import { TAU, X, Y, cos, dt, hypot, clamp, lerp, margin, max, pi, sin, wrap } from './math.js';
import { createRandom } from './rng.js';
import { createMemory } from './course.js';
import { createMood, openingMoods } from './mood.js';
import { SHARK_DEFAULT, createSharkMotion, tuneSharks } from './sharks.js';
import { createRayMotion } from './ray.js';
import { KOI_DEFAULT, createKoiMotion, tuneKoi } from './koi.js';

/** Values of world.mode. */
export const ACTIVITIES = ['roam', 'calm', 'lively'];

// key: which random stream the animal owns.  length: snout to tail.  arc: turning radius used to find a safe start.
// berth: clear water needed at the start.  pad: closest the animal's centre may come to a wall.  z: height above the sand.
const CAST = [
  {
    id: 0,
    species: 'ray',
    name: 'Spotted eagle ray',
    length: 479,
    speed: 126,
    arc: 290,
    berth: 278,
    pad: 180,
    z: 112,
    motion: createRayMotion,
  },
  {
    id: 1,
    species: 'leopard',
    name: 'Leopard reef shark',
    length: 402,
    speed: 271,
    arc: 252,
    berth: 160,
    pad: 92,
    z: 205,
    motion: createSharkMotion,
  },
  {
    id: 5,
    species: 'blacktip',
    name: 'Blacktip reef shark',
    length: 398,
    speed: 275,
    arc: 250,
    berth: 165,
    pad: 96,
    z: 285,
    motion: createSharkMotion,
  },
  {
    id: 2,
    species: 'sanke',
    name: 'Sanke koi',
    length: 232,
    speed: 110,
    arc: 80,
    berth: 95,
    pad: 59,
    z: 350,
    motion: createKoiMotion,
  },
  {
    id: 3,
    species: 'kohaku',
    name: 'Kohaku koi',
    length: 212,
    speed: 128,
    arc: 80,
    berth: 95,
    pad: 57,
    z: 400,
    motion: createKoiMotion,
  },
  {
    id: 4,
    species: 'yamabuki',
    name: 'Yamabuki koi',
    length: 216,
    speed: 99,
    arc: 80,
    berth: 95,
    pad: 57,
    z: 450,
    motion: createKoiMotion,
  },
];

// Scalars that are blended between two physics steps for display, besides the joints.
const CHANNELS = ['x', 'y', 'bank', 'effort', 'flare'];

function spawn({ id, species, name, length: L, speed, arc, berth, pad, z }, school, world, opening) {
  const roll = createRandom('swimmer ' + id, world.seed);
  let x,
    y,
    h,
    tries = 0;
  // Anywhere, facing any way, as long as it can turn from there, its tail is in the water and it isn't on top of someone.
  do {
    x = X * roll();
    y = Y * roll();
    h = TAU * roll() - pi;
    const dx = arc * sin(h),
      dy = arc * cos(h);
    const apart = (L / 2 + 230) * max(0, 1 - tries++ / 400);
    if (
      margin(x, y) > berth &&
      max(margin(x - dx, y + dy), margin(x + dx, y - dy)) > arc + berth &&
      margin(x - 0.8 * L * cos(h), y - 0.8 * L * sin(h)) > 0.4 * L * 0.5 &&
      margin(x + 0.9 * L * cos(h), y + 0.9 * L * sin(h)) > berth * 0.8 &&
      school.every((g) => hypot(g.x - x, g.y - y) > apart)
    )
      break;
  } while (true);
  const f = {
    id,
    species,
    name,
    L,
    x,
    y,
    h,
    z,
    pad,
    roll,
    speed: speed * roll.between(0.85, 1.15),
    target: null,
    bank: 0,
    turn: '',
    trail: [],
    shapes: [],
    points: [],
  };
  f.memory = createMemory(f, world);
  f.mood = createMood(f, world, opening[species]);
  return f;
}

/**
 * @param {object} [options]
 * @param {string|number|null} [options.seed]  Replays one run exactly. null (the default) makes every run different.
 * @param {'roam'|'calm'|'lively'} [options.activity]
 * @param {{headFlex?:number, tailWave?:number, speed?:number, curiosity?:number}|null} [options.koi]  See KOI_DEFAULT in koi.js.
 * @param {{power?:number, wave?:number, glide?:number}|null} [options.sharkTune]  See SHARK_DEFAULT in sharks.js.
 */
export function createWorld({ seed = null, activity = 'roam', koi = null, sharkTune = null } = {}) {
  const world = {
    seed,
    clock: 0,
    steps: 0,
    mode: 0,
    /** The six animals: ray, leopard, sanke, kohaku, yamabuki, blacktip. */
    swimmers: [],
    /** The same animals, deepest first: the order to draw them in. */
    layers: [],
    /** The latest beckoning ripple, { x, y, t }, or null. */
    ripple: null,
    /** How the koi swim. Read by them at every step; change it with tuneKoi(). */
    koi: tuneKoi({ ...KOI_DEFAULT }, koi),
    /** How both sharks surge and glide. Read by them at every step; change it with tuneSharks(). */
    sharkTune: tuneSharks({ ...SHARK_DEFAULT }, sharkTune),

    /** What each swimmer is up to, for a debug panel or a test. v: body lengths a second. hz: tail or wing beats a second. */
    get moods() {
      return world.swimmers.map((f) => ({
        species: f.species,
        mood: f.mood.name,
        energy: f.mood.energy,
        goal: f.mood.goal,
        shifting: f.mood.shifting,
        v: f.speed / f.L,
        hz: f.hz,
      }));
    },

    setActivity(name) {
      const mode = ACTIVITIES.indexOf(name);
      if (mode < 0) throw new RangeError(`Unknown activity "${name}". Use ${ACTIVITIES.join(', ')}.`);
      world.mode = mode;
    },

    /** Changes any of headFlex, tailWave, speed and curiosity while they swim. Returns all four as they now are. */
    tuneKoi(values) {
      return { ...tuneKoi(world.koi, values) };
    },

    /** Changes any of power, wave and glide while they swim. Returns all three as they now are. */
    tuneSharks(values) {
      return { ...tuneSharks(world.sharkTune, values) };
    },

    /** Advances everything by one fixed step of 1/120 s. */
    step() {
      world.clock = ++world.steps * dt;
      for (const f of world.swimmers) {
        f.previous.set(f.ribs || f.mesh.verts);
        for (const key of CHANNELS) f.prior[key] = f[key];
        for (let i = 0; i < f.points.length; i++) Object.assign(f.priorPoints[i], f.points[i]);
        const t = f.target;
        if (t && (world.clock > t.until || hypot(f.x - t.x, f.y - t.y) < 0.38 * f.L)) f.target = null;
        f.mood.step();
        f.advance();
        f.mesh?.wings();
      }
      // Wakes: ten recent tail positions each.
      if (world.steps % 8 === 0)
        for (const f of world.swimmers) {
          const p = f.points[f.species === 'ray' ? 12 : 32];
          f.trail.unshift({ x: p.x, y: p.y, t: world.clock, v: f.speed / f.L });
          if (f.trail.length > 10) f.trail.pop();
        }
    },

    /** Fills f.view with the pose between the last two steps. alpha 0 is the earlier one, 1 the later. */
    interpolate(alpha = 1) {
      for (const f of world.swimmers) {
        const data = f.ribs || f.mesh.verts,
          view = f.view;
        for (let i = 0; i < data.length; i++) view.ribs[i] = lerp(f.previous[i], data[i], alpha);
        for (const key of CHANNELS) if (f[key] !== undefined) view[key] = lerp(f.prior[key] ?? f[key], f[key], alpha);
        for (let i = 0; i < f.points.length; i++) {
          const a = f.priorPoints[i],
            b = f.points[i],
            p = view.points[i];
          p.x = lerp(a.x, b.x, alpha);
          p.y = lerp(a.y, b.y, alpha);
        }
      }
    },

    /**
     * Drops a ripple and invites the nearest swimmer over. It steers by its own means, so a koi arrives and the ray, which
     * needs a wide circle, often glides past. It declines when the walls are too close.
     */
    beckon(x, y) {
      world.ripple = { x, y, t: world.clock };
      let f,
        near = Infinity;
      for (const g of world.swimmers)
        for (const p of g.shapes) {
          const d = hypot(x - p.x, y - p.y) - p.r;
          if (d < near) {
            near = d;
            f = g;
          }
        }
      // Touched the animal itself: ask it to swing round towards open water.
      if (near < 8) {
        const a = f.h + (wrap(Math.atan2(Y / 2 - f.y, X / 2 - f.x) - f.h) > 0 ? 0.84 : -0.84);
        x = f.x + 0.94 * f.L * cos(a);
        y = f.y + 0.94 * f.L * sin(a);
      }
      const m = f.pad + 72;
      f.target = { x: clamp(x, m, X - m), y: clamp(y, m, Y - m), until: world.clock + (f.L < 300 ? 6 : 4) };
      return f;
    },
  };
  world.setActivity(activity);

  const school = [],
    opening = openingMoods(seed);
  for (const animal of CAST) school.push(spawn(animal, school, world, opening));
  world.swimmers = school.sort((a, b) => a.id - b.id);
  world.layers = school.slice().sort((a, b) => a.z - b.z);
  for (const f of world.swimmers) CAST.find((c) => c.id === f.id).motion(f, world);
  for (const f of world.swimmers) {
    f.mesh?.wings();
    // Keep two complete poses so that any refresh rate can be served by blending.
    const data = f.ribs || f.mesh.verts;
    f.previous = data.slice();
    f.view = Object.create(f);
    f.view.ribs = new Float32Array(data.length);
    f.view.points = f.points.map((p) => ({ ...p }));
    f.priorPoints = f.points.map((p) => ({ ...p }));
    f.prior = {};
  }
  return world;
}
