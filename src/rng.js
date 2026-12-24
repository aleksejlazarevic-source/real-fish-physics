// Chance. Every swimmer owns a separate stream of random numbers, seeded afresh by crypto.getRandomValues on each load,
// so no two visits and no two animals share a course. Passing a seed replays one run exactly, for tests.
import { TAU, cos, dt } from './math.js';

/** Reads `?seed=anything` from the page address. Returns null when it is absent, which means a fresh random run. */
export function seedFromURL() {
  return new URLSearchParams(globalThis.location?.search ?? '').get('seed');
}

/**
 * @param {string} name  Stream name. Streams with different names are independent even under one seed.
 * @param {string|number|null} seed  null: seeded by the browser's cryptographic generator.
 * @returns a function giving uniform numbers in [0, 1), with helpers attached.
 */
export function createRandom(name, seed = null) {
  let s = new Uint32Array(4);
  if (seed !== null) {
    const text = name + '/' + seed;
    let k = 2166136261;
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < text.length; j++) k = Math.imul(k ^ text.charCodeAt(j) ^ (i << 8), 16777619);
      k ^= k >>> 13;
      s[i] = k;
    }
  } else
    try {
      crypto.getRandomValues(s);
    } catch {
      s = s.map((_, i) => (Math.random() * 4294967296) ^ (Date.now() * (i + 1)));
    }
  let [a, b, c, d] = s; // sfc32 generator
  const roll = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 20; i++) roll();
  /** A fair coin: -1 or 1. */
  roll.side = () => (roll() < 0.5 ? -1 : 1);
  /** Uniform between p and q. */
  roll.between = (p, q) => p + (q - p) * roll();
  /** Normal distribution, mean 0, unit spread. */
  roll.bell = () => Math.sqrt(-2 * Math.log(1 - roll())) * cos(TAU * roll());
  /** An irregular span with this mean. n=1: pure chance, like rain drops. Higher n: less extreme. */
  roll.span = (mean, n = 2) => {
    let p = 1;
    for (let i = 0; i < n; i++) p *= 1 - roll();
    return (-Math.log(p) * mean) / n;
  };
  /** A smooth Ornstein-Uhlenbeck walk with unit spread that forgets itself after about tau seconds. Call once a step. */
  roll.drift = (tau) => {
    let x = roll.bell(),
      y = 0.5 * (x + roll.bell());
    const k = dt / tau,
      g = Math.sqrt(2 * k);
    return () => {
      x += g * roll.bell() - x * k;
      y += (x - y) * k;
      return y * 1.414;
    };
  };
  return roll;
}
