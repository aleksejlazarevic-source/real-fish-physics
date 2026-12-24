// Moods. Every swimmer has one number, energy: held for 7 to 18 s, then eased to the next over 2.5 to 4.5 s along a cosine.
// Each keeps its own clock and its own dice, apart from those that pick its course, so calm and lively animals share the lagoon.
// Energy multiplies pace, never the drawing alone: whatever beats faster also swims faster. Sliders and activity act underneath it.
import { cos, lerp, pi } from './math.js';
import { createRandom } from './rng.js';

const MOODS = ['calm', 'cruise', 'lively'];
// Lowest and highest energy in each mood. 1 is the pace the animal was tuned at.
const ENERGY = {
  // prettier-ignore
  shark: [[0.72, 0.84], [0.95, 1.08], [1.25, 1.42]],
  // prettier-ignore
  koi: [[0.74, 0.85], [0.95, 1.08], [1.22, 1.38]],
  // prettier-ignore
  ray: [[0.75, 0.85], [0.95, 1.07], [1.2, 1.35]],
};
const KIND = { ray: 'ray', leopard: 'shark', blacktip: 'shark', sanke: 'koi', kohaku: 'koi', yamabuki: 'koi' };

/**
 * Opening moods, so the lagoon starts with contrast: by lot, a prowling shark over quiet koi, or quiet sharks under busy koi.
 * After that nobody looks at anybody else.
 */
export function openingMoods(seed) {
  const roll = createRandom('cast', seed);
  const deal = (a) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(roll() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const prowl = roll() < 0.5;
  const [leopard, blacktip] = deal(prowl ? [2, 1] : [0, 0]),
    [sanke, kohaku, yamabuki] = deal(prowl ? [0, 0, 1] : [2, 2, 1]);
  return { ray: roll() < 0.5 ? 0 : 2, leopard, blacktip, sanke, kohaku, yamabuki };
}

/** One swimmer's mood: { name, energy, goal, shifting }, moved on by step(). first: index into MOODS. */
export function createMood(f, world, first) {
  const roll = createRandom('mood ' + f.id, world.seed),
    draw = (k) => roll.between(...ENERGY[KIND[f.species]][k]);
  let k = first,
    from = draw(k),
    to = from,
    began = 0,
    length = 1,
    until = roll.between(7, 18);
  const mood = {
    name: MOODS[k],
    energy: from,
    /** The energy it is easing to, or already holds. */
    get goal() {
      return to;
    },
    get shifting() {
      return world.clock < began + length && to !== from;
    },
    step() {
      const now = world.clock;
      if (now >= until) {
        // From cruise either way; from calm or lively more often right across.
        k = k === 1 ? (roll() < 0.5 ? 0 : 2) : roll() < 0.4 ? 1 : 2 - k;
        from = to;
        to = draw(k);
        began = now;
        length = roll.between(2.5, 4.5);
        until = now + length + roll.between(7, 18);
        mood.name = MOODS[k];
      }
      mood.energy = now < began + length ? lerp(from, to, 0.5 - 0.5 * cos((pi * (now - began)) / length)) : to;
    },
  };
  return mood;
}
