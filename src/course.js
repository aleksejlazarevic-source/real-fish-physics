// What every swimmer needs to plan a course: a fading memory of where it has been, and how far away the walls are.
// There are no waypoints, splines or timetables anywhere. Each species draws its next leg by lot (see choose/explore/leg).
import { X, Y, abs, clamp, cos, dt, min, pi, sin, wrap } from './math.js';

// What a swimmer remembers: how often it crossed each patch of water lately, and which way. Fresh water is a little more
// inviting, so nobody wears a rut into the lagoon. The memory fades over a few minutes.
/** Adds f.memory to a swimmer. world supplies the world.clock. */
export function createMemory(f, world) {
  const roll = f.roll;
  const fade = f.L > 450 ? 200 : 90; // seconds; the slow ray needs longer
  const C = 12,
    R = 7,
    crossed = new Float64Array(C * R * 4),
    when = new Float64Array(C * R * 4);
  const cell = (x, y) => 4 * (clamp(Math.floor((x / X) * C), 0, C - 1) + C * clamp(Math.floor((y / Y) * R), 0, R - 1)),
    way = (h) => Math.floor((wrap(h) / pi) * 2 + 4.5) & 3;
  const left = (k) => crossed[k] * Math.exp((when[k] - world.clock) / fade);
  // It also feels its own turning. Walls decide some turns, and left alone they would make a swimmer lap one way or zigzag, so
  // the coin that picks a side is tipped just enough to cancel that: the next turn is as likely to repeat the last as not.
  const large = f.L < 300 ? 0.79 : 0.44,
    quick = f.L < 300 ? 0.44 : 0.12;
  let was = f.h,
    yaw = 0,
    spell = 0,
    last = 0,
    tip = 0,
    wheel = 0,
    turned = -9;
  return {
    get still() {
      return world.clock - turned;
    }, // seconds since it last swung round
    get wound() {
      return spell;
    }, // radians turned in one go so far
    // Two turns the same way are fine, round and round is not: after about a full circle the other side is due.
    side() {
      if (f.L > 300 && abs(wheel) > 4.4) return -Math.sign(wheel);
      return last ? (roll() < 0.5 + tip ? -last : last) : roll.side();
    },
    mark() {
      const k = cell(f.x, f.y) + way(f.h),
        d = wrap(f.h - was);
      was = f.h;
      crossed[k] = left(k) + (f.speed * dt) / 200;
      when[k] = world.clock;
      yaw += (d / dt - yaw) * dt * (f.L < 300 ? 5 : 4.5);
      wheel += d - (wheel * dt) / 11;
      if (abs(yaw) > quick && yaw * spell >= 0) {
        spell += d;
        if (abs(spell) > 0.9) turned = world.clock;
      } else {
        if (abs(spell) > large) {
          const s = Math.sign(spell);
          if (last) tip = clamp(tip + (s === last ? 0.09 : -0.09), -0.48, 0.48);
          last = s;
        }
        spell = 0;
      }
    },
    seen(x, y, h) {
      const k = cell(x, y),
        w = way(h);
      let sum = 0.65 * left(k + w);
      for (let i = 0; i < 4; i++) sum += 0.35 * left(k + i);
      return sum;
    },
  };
}

/** Free water ahead of a point along a heading, up to p units from the walls. */
export function room(x, y, h, p) {
  const a = cos(h),
    b = sin(h);
  return min((a < 0 ? p - x : X - p - x) / (a || 1e-8), (b < 0 ? p - y : Y - p - y) / (b || 1e-8));
}

/** Records circle j of a swimmer's outline. Clicks are tested against these. */
export function touch(f, j, x, y, r) {
  const s = f.shapes[j] ?? (f.shapes[j] = {});
  s.x = x;
  s.y = y;
  s.r = r;
}
