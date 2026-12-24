// Reef sharks: leopard-patterned and blacktip.
//
// The stroke is not a sine wave. It is blended from laboratory midlines recorded at nine speeds, so the body wave, its
// amplitude envelope and the beat rate all change with speed as they do in a living shark. Turns are whole-body shapes
// tracked from free-swimming animals and blended in over the stroke.
//
// Surge and glide: a shark never aims at a speed. It works its tail until it has built up enough way, then lets go and rides it
// until it wants the next strokes. Thrust is read off the sideways sweep of the tail as drawn, drag comes from the water, and
// speed is only ever the sum of the two.
import { X, Y, abs, clamp, cos, decode, dt, hypot, lerp, margin, max, min, pi, sin, smooth, wrap } from './math.js';
import { room, touch } from './course.js';
import { MIDLINES } from './data/catshark-midlines.js';
import { TURNS } from './data/reef-shark-turns.js';
import { BLACKTIP_PARTS, BLACKTIP_WIDTH } from './data/atlas.js';
import { applyTune, tuneFromURL } from './tune.js';
import { aboveSampler, optics } from './water.js';

for (const table of [...MIDLINES, ...Object.values(TURNS)]) table.frames ??= decode(table.data);

/**
 * What the Shark Tune sliders change, as multiples, for both sharks.
 *  power  push of a stroke, and the speed it is ridden up to
 *  wave   size of the body wave. 1 is the lab wave as measured
 *  glide  how long a coast lasts. It thins the water a relaxed shark feels
 */
export const SHARK_DEFAULT = Object.freeze({ power: 0.8, wave: 0.95, glide: 1.1 });
export const SHARK_RANGE = Object.freeze({ power: [0.7, 1.3], wave: [0.7, 1.3], glide: [0.5, 2] });

/** Copies the values it knows from `values` into `tune`, held to SHARK_RANGE and rounded to steps of .05. Ignores the rest. */
export const tuneSharks = (tune, values) => applyTune(tune, SHARK_RANGE, values);

/** Reads `?shark=0.8,0.95,1.1` or `?shark={"power":0.8,...}` from the page address. Returns null when there is none. */
export const sharksFromURL = () => tuneFromURL('shark', SHARK_RANGE);

// ["enough way" from, to, "time to push again" from, to (body lengths/s), effort from, to] for roam, calm, lively (by eye)
const WAY = [
  [1.16, 1.42, 0.62, 0.74, 0.9, 1],
  [1.0, 1.12, 0.55, 0.63, 0.78, 0.88],
  [1.36, 1.54, 0.86, 1.02, 0.94, 1],
];

/**
 * Gives a swimmer the reef shark's motion. Adds f.advance(), f.points (33 spine joints) and
 * f.ribs (x, y, backward tangent x, y for each joint, ready for the vertex shader).
 */
export function createSharkMotion(f, world) {
  const ribs = new Float32Array(132);
  const joints = Array.from({ length: 33 }, () => ({ x: 0, y: 0 }));
  const L = f.L,
    angles = new Float64Array(32),
    roll = f.roll;
  let x = f.x / L,
    y = f.y / L,
    heading = f.h,
    v = f.speed / L,
    phase = roll(),
    bank = 0,
    turn = null;
  let acc = 0,
    flare = 0;
  const tune = world.sharkTune,
    dial = { ...tune },
    easy = { ...tune }; // a moved slider eases in over a third of a second
  // urge and effort: how hard it works, 0 at rest, 1 flat out.  top and low: speeds at which it lets go and pushes again;
  // ride and rest are the same two as drawn by lot, before the mood.
  let effort = 0.3,
    urge = 0.3,
    vigor = 1,
    pushing = roll() < 0.5,
    since = 0,
    top = 1.2,
    low = 0.68,
    ride = 1.2,
    rest = 0.68,
    mode = -1;
  // Energy in the stroke: the beat takes .7 of it and the speed it is ridden up to takes all of it, so an eager shark covers more
  // water with every beat and a calm one never beats faster than it travels. A calm shark also lets go lower and glides longer.
  const eager = (k = 1) => lerp(1, f.mood.energy, k),
    force = () => min(1, vigor * eager(0.35));
  function cycle() {
    mode = world.mode;
    const w = WAY[mode],
      p = tune.power;
    ride = roll.between(w[0], w[1]) * p;
    rest = roll.between(w[2], w[3]) * lerp(1, p, 0.35);
    vigor = roll.between(w[4], w[5]);
  }
  // Both sharks swim on the same lab midlines, tracked turns, power and drag. The blacktip beats 6% slower (by eye).
  const tempo = f.species === 'blacktip' ? 0.94 : 1;
  const fk = new Float32Array(40),
    tmp = new Float64Array(40);
  function beat(d, p, out) {
    const u = ((((p + d.shift) % 1) + 1) % 1) * 36,
      i = Math.floor(u) % 36,
      f = u - Math.floor(u),
      keys = d.frames;
    const a = 40 * ((i + 35) % 36),
      b = 40 * i,
      c = 40 * ((i + 1) % 36),
      e = 40 * ((i + 2) % 36);
    for (let k = 0; k < 40; k++) {
      const l = keys[a + k],
        q = keys[b + k],
        r = keys[c + k],
        s = keys[e + k];
      out[k] = (q + 0.5 * f * (r - l + f * (2 * l - 5 * q + 4 * r - s + f * (3 * (q - r) + s - l)))) / 16000;
    }
  }
  function lab(speed, p, draw) {
    let i = 1;
    while (i < MIDLINES.length - 1 && MIDLINES[i].speed < speed) i++;
    const a = MIDLINES[i - 1],
      b = MIDLINES[i],
      f = clamp((speed - a.speed) / (b.speed - a.speed), 0, 1);
    if (draw) {
      beat(a, p, fk);
      beat(b, p, tmp);
      for (let j = 0; j < 40; j++) fk[j] = lerp(fk[j], tmp[j], f);
    }
    return tempo * lerp(a.hz, b.hz, f) * min(1, 0.6 + (0.4 * speed) / MIDLINES[0].speed);
  }
  // One effort sets both the size and the pace of the beat. Flat out is the lab wave at the lab's own beat; relaxed is a softer,
  // slower follow-through, two thirds the size and just over half the pace (by eye). Hard strokes take the fullest recording,
  // the catshark at 1.39 body lengths/s, from the first beat on.
  const gait = () => min(1.38, lerp(v, max(v, 1.3), effort)),
    size = () => lerp(0.68, 1, effort) * dial.wave,
    beatRate = () => lab(gait(), 0, false) * lerp(0.56, 1, effort) * lerp(1, dial.power, 0.4) * eager(0.7);
  function track(d, u, k) {
    const n = d.frames.length / 34 - 1,
      t = clamp(u, 0, 1) * n,
      i = Math.floor(t),
      f = t - i;
    const a = d.frames[34 * max(0, i - 1) + k],
      b = d.frames[34 * i + k],
      c = d.frames[34 * min(n, i + 1) + k],
      e = d.frames[34 * min(n, i + 2) + k];
    return (b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a)))) * 0.0001;
  }
  function make(k, bend) {
    const d = TURNS[k],
      len = k === 'U' ? 1.92 : k === 'S' ? 2.08 : 1.32;
    return {
      k,
      d,
      bend,
      len,
      u: 0,
      h: heading,
      gain: -Math.sign(bend) * clamp(abs(bend) / (k === 'U' ? 2.9 : k === 'S' ? 0.94 : 0.8), 0.2, 1.19),
    };
  }
  // Match the lab wave to the measured tail angle AND its travel direction, at the speed and effort it leaves the turn with.
  function match(q) {
    const du = 0.032,
      k = size(),
      s = gait(),
      hz = beatRate();
    let err = Infinity,
      best = 0;
    for (let i = 0; i < 36; i++) {
      let loss = 0;
      for (const f of [-du, 0, du]) {
        lab(s, i / 36 + ((f * q.len) / max(0.36, v)) * hz, true);
        for (let j = 10; j < 32; j += 2) loss += (k * fk[j + 2] + q.gain * track(q.d, q.u + f, j + 2)) ** 2;
      }
      if (loss < err) {
        err = loss;
        best = i / 36;
      }
    }
    return best;
  }
  // Flesh has weight: the bend follows through two 17 ms stages, so no seam in the captured data can kick the tail. A beat takes 500 ms.
  const flesh = new Float64Array(68),
    supple = 1 - Math.exp(-dt / 0.017);
  let set = false;
  const ease = (k, v) => {
    if (!set) flesh[k] = flesh[k + 34] = v;
    flesh[k] += (v - flesh[k]) * supple;
    return (flesh[k + 34] += (flesh[k] - flesh[k + 34]) * supple);
  };
  // sweep and swing: where the tail is, sideways from the shoulder, in its own beat and in a tracked turn. wash and pumped: how fast
  // it goes there. The motor turns those two speeds into thrust.
  let tailX = 0,
    tailY = 0,
    sweep = 0,
    swing = 0,
    wash = 0,
    pumped = 0;
  function pose() {
    const q = turn,
      u = q ? q.u : 0,
      w = q ? smooth(u / 0.16) * smooth((1 - u) / 0.2) : 0;
    const k = size(),
      coil = q ? q.gain * lerp(1, dial.wave, 0.4) : 0;
    let side = 0,
      far = 0;
    lab(gait(), phase, true);
    for (let i = 0; i < 40; i++) fk[i] *= k;
    let dx = fk[39],
      dy = fk[0];
    for (let i = 0; i < 32; i++) {
      const angle = -fk[i + 2],
        film = q ? coil * track(q.d, u, i + 2) : 0,
        bend = q ? lerp(angle, film, w) : angle;
      if (i < 8) {
        dx += (1 - cos(angle)) / 32;
        dy -= sin(angle) / 32;
      } else {
        side += sin(angle) / 32;
        far += sin(film) / 32;
      }
      angles[i] = heading + ease(i, bend + (1 - w) * arc * (0.25 - (i + 0.5) / 32));
    }
    wash = set ? (side - sweep) / dt : 0;
    pumped = set && u ? (far - swing) / dt : 0;
    sweep = side;
    swing = far;
    dx = ease(32, (1 - w) * dx);
    dy = ease(33, (1 - w) * dy);
    bank = lerp(fk[1], q ? clamp((angles[1] - angles[18]) * 0.55, -0.56, 0.56) : 0, w);
    let px = x + dx * cos(heading) - dy * sin(heading),
      py = y + dx * sin(heading) + dy * cos(heading);
    for (let i = 7; i >= 0; i--) {
      px += cos(angles[i]) / 32;
      py += sin(angles[i]) / 32;
    }
    for (let i = 0; i <= 32; i++) {
      const a = 0.5 * (angles[max(0, i - 1)] + angles[min(i, 31)]);
      const p = joints[i];
      p.x = px;
      p.y = py;
      ribs[i * 4 + 2] = -cos(a);
      ribs[i * 4 + 3] = -sin(a);
      if (i < 32) {
        px -= cos(angles[i]) / 32;
        py -= sin(angles[i]) / 32;
      }
    }
    if (f.species === 'blacktip') {
      // Water load on the blacktip's caudal blade. The stiff upper ridge leads each sweep, the soft web trails it.
      const p = joints[30];
      if (set) {
        const vn = ((p.x - tailX) * sin(angles[29]) - (p.y - tailY) * cos(angles[29])) / dt;
        flare += (1.25 * Math.tanh(-vn / 0.42) - flare) * (1 - Math.exp(-dt / 0.04));
      }
      tailX = p.x;
      tailY = p.y;
    }
    set = true;
  }
  // Thrust: the square of the tail's sideways speed, less as the shark catches up with its own wave (then the tail only slices along).
  // Drag: linear and quadratic, thicker while the body works and thicker again in a bend, where the fins and the flank brake.
  let push = 0,
    kappa = 0,
    was = heading,
    wheel = 0; // how far round it has gone lately
  const water = (w) =>
    v * (0.12 + 0.22 * v) * lerp(1 / lerp(dial.glide * eager(-0.6), 1, w), 1.25, effort) +
    (0.07 + 0.1 * max(0, v - 1)) * min(9, kappa * kappa) * v * v;
  function motor() {
    if (mode !== world.mode) cycle();
    top = min(2, ride * eager());
    low = rest * eager(0.45);
    for (const k in dial) {
      const e = 1 - Math.exp(-dt / 0.1);
      easy[k] += (tune[k] - easy[k]) * e;
      dial[k] += (easy[k] - dial[k]) * e;
    }
    since += dt;
    const u = turn ? turn.u : 0,
      way = turn ? 9 : room(f.x, f.y, heading, f.pad) / L;
    // The least way a working shark keeps. A tracked turn is played by the water covered, so without this a shark that came in slow
    // would also pump slowly, push with the square of that, and stall with its tail still going.
    const keep = 0.66 * lerp(1, dial.power, 0.3) * eager(0.4);
    // A turn is its own work. As it comes out of one it pushes off, unless it still has plenty of way on.
    if (turn) {
      const go = u > 0.62 && v < 0.94 * top;
      if (go !== pushing) {
        pushing = go;
        since = 0;
      }
    } else if (pushing ? v >= top || since > 4.5 || (way < 0.9 && v > 0.8) : v <= low && (way > 1.3 || v < 0.8 * low)) {
      pushing = !pushing;
      since = 0;
      if (pushing) cycle();
    }
    // Muscle takes a moment to gather and longer to let go.
    const ready = 1 - Math.exp(-dt / (pushing ? 0.1 : 0.2));
    urge += ((pushing ? force() : 0) - urge) * ready;
    effort += (urge - effort) * ready;
    const hz = beatRate(),
      w = turn ? smooth(u / 0.16) * smooth((1 - u) / 0.2) : 0;
    kappa += ((heading - was) / (v * dt) - kappa) * (1 - Math.exp(-dt / 0.08));
    wheel += heading - was - (wheel * dt) / 11;
    was = heading;
    // In a tracked turn the first swing coils the body and mostly steers; the pumps after it push. Below .75 body lengths/s the
    // muscle sets how hard, not the way that was lost.
    const pump =
      1.1 * force() ** 2 * max(0, 1.04 * top - v) * clamp(0.75 / v, 1, 3) ** 2 * lerp(0.12, 1, smooth((u - 0.16) / 0.3));
    let thrust = lerp(2.5 * max(0, 1 - v / (1.1 * hz)) * dial.power * wash * wash, pump * pumped * pumped, w);
    // Nearing that least way, the tail at least pays for the water it stirs; under it, it wins some back.
    if (turn || pushing) thrust = max(thrust, water(w) * (1 - smooth((v - keep) / 0.16)) + 1.2 * max(0, keep - v));
    push += (thrust - push) * (1 - Math.exp(-dt / 0.05));
    acc = push - water(w);
    v += acc * dt;
    phase = (phase + hz * dt) % 1;
    f.hz = hz;
    f.pushing = pushing;
  }
  /** After about half a turn more one way than the other, the other side is due. */
  const spun = () => (abs(wheel) > 3 ? -Math.sign(wheel) : 0);
  const bearing = (q, u) => q.h + q.bend * track(q.d, u, 0);
  // ---- course. No route, no timetable: each decision imagines a few dozen courses (a captured turn, or none, then a coast along
  // a slight arc of chance length), drops those that end near a wall and picks one by lot. Which side it turns to is a coin toss.
  let left = roll.span(1.6),
    plan = { arc: 0.1 * roll.bell(), far: 0 },
    arc = plan.arc,
    owed = 0;
  const waver = roll.drift(2.2);
  const safe = f.pad + 62,
    about = Array.from({ length: 9 }, (_, j) => ({ h: bearing({ ...make('U', pi), h: 0 }, (j + 1) / 9) })),
    step_ = (make('U', pi).len * L) / 9;
  // How far a full about-turn from here, to one side, would run into the wall margin. 0: it fits.
  function short(px, py, h, s) {
    let least = 1e9;
    for (const q of about) {
      const a = h + s * q.h;
      px += step_ * cos(a);
      py += step_ * sin(a);
      least = min(least, margin(px, py) - safe);
    }
    return least;
  }
  const cornered = () => {
    const x = f.x + 0.22 * L * cos(heading),
      y = f.y + 0.22 * L * sin(heading);
    return short(x, y, heading, -1) < 0 && short(x, y, heading, 1) < 0;
  };
  function explore(wall) {
    function imagine(k, b, bow, far) {
      const q = k ? make(k, b) : null;
      let px = f.x,
        py = f.y,
        h = heading,
        been = 0;
      if (q)
        for (let j = 0; j < 20; j++) {
          const ds = (L * q.len) / 20;
          h = bearing(q, (j + 0.5) / 20);
          px += cos(h) * ds;
          py += sin(h) * ds;
          if (margin(px, py) < safe + 12) return null;
          if (j % 5 === 4) been += f.memory.seen(px, py, h) / 4;
        }
      if (q) h = bearing(q, 1);
      const n = Math.ceil(far / 0.25);
      let sum = 0;
      for (let j = 0; j < n; j++) {
        h += bow * 0.25;
        px += cos(h) * L * 0.25;
        py += sin(h) * L * 0.25;
        if (margin(px, py) < safe + 12) return null;
        sum += f.memory.seen(px, py, h) / n;
      }
      // Courses that leave both sides open are worth more: no wall then dictates the next turn.
      const port = min(0, short(px, py, h, -1) - 12),
        star = min(0, short(px, py, h, 1) - 12);
      if ((port < 0 && star < 0) || room(px, py, h, safe + 12) / L < 0.62) return null;
      return {
        q,
        arc: bow,
        far,
        port,
        star,
        score:
          (port + star) / 22 +
          1.2 * min(far, 5) -
          1.0 * (q ? 0.4 * been + 0.6 * sum : sum) -
          Math.log(-Math.log(1 - roll() * 0.999999)),
      };
    }
    // Toss for a side, then for the kind of turn: slight, dodging, wide or right round. If the walls forbid that side, coast to
    // where there is room for it; only then turn the other way.
    const side = owed || spun() || f.memory.side(),
      stay = !wall && !owed && roll() < 0.2;
    owed = 0;
    const kinds = [
      ['C', 0.5, 0.95, 0.42],
      ['S', 0.72, 1.07, 0.18],
      ['U', 1.3, 2.2, 0.18],
      ['U', 2.2, pi, 0.22],
      ['U', 3, pi, 1e-6],
    ]
      .map((k) => [roll() ** (1 / k[3]), ...k])
      .sort((a, b) => b[0] - a[0]);
    const coast = () => [
      roll() < 0.35 ? roll.side() * roll.between(0.16, 0.42) : 0.09 * roll.bell(),
      clamp(roll.span(4.2), 0.3, 8),
    ];
    for (const step of stay ? [2, 1, 3] : wall ? [1, 3] : [1, 2, 3]) {
      let best = null;
      const s = step === 3 ? -side : side;
      if (step === 2)
        for (let i = 0; i < 30; i++) {
          const [bow, far] = coast(),
            c = imagine(null, 0, bow, far * (1 - i / 40));
          if (c && (stay || (s < 0 ? c.port : c.star) === 0) && (!best || c.score > best.score)) best = c;
        }
      else
        for (const [, k, small, big] of kinds) {
          for (let i = 0; i < 12; i++) {
            const [bow, far] = coast(),
              c = imagine(k, s * roll.between(small, big), bow, far * (1 - i / 16));
            if (c && (!best || c.score > best.score)) best = c;
          }
          if (best) break;
        }
      if (best) {
        if (step === 2 && !stay) owed = side;
        plan = best;
        left = best.far;
        if (best.q) turn = best.q;
        return true;
      }
    }
    return false;
  }
  // Nothing drawn will do: take whichever about-turn keeps the most water between it and the wall.
  function escape() {
    let best = -1e9,
      q = null;
    for (const s of [-1, 1])
      for (const b of [2.3, 2.6, 2.9, pi]) {
        const t = make('U', s * b);
        let px = f.x,
          py = f.y,
          least = 1e9;
        for (let j = 0; j < 16; j++) {
          const h = bearing(t, (j + 0.5) / 16);
          px += (cos(h) * L * t.len) / 16;
          py += (sin(h) * L * t.len) / 16;
          least = min(least, margin(px, py));
        }
        if (least > best) {
          best = least;
          q = t;
        }
      }
    plan = { arc: 0, far: 0.3 };
    left = 0.3;
    turn = q;
  }
  function navigate() {
    const wall = f.target ? room(f.x, f.y, heading, f.pad + 45) / L < 1.06 : cornered();
    if (f.target && cornered()) f.target = null; // a tap is an invitation, never a way into the glass
    if (!f.target) {
      if ((wall || left <= 0 || cornered()) && !explore(wall)) escape();
      return;
    }
    const goal = f.target;
    plan = { arc: 0, far: 0.6 * roll.span(2) };
    const aim = wrap(Math.atan2(goal.y - f.y, goal.x - f.x) - heading);
    if (!wall && f.target && abs(aim) < 0.2) return;
    let best = -Infinity,
      choice;
    function test(k, b, bonus) {
      const q = make(k, b);
      let px = f.x,
        py = f.y,
        edge = 1e4,
        near = 1e4;
      for (let j = 0; j < 20; j++) {
        const u = (j + 0.5) / 20,
          h = bearing(q, u),
          ds = (L * q.len) / 20;
        px += cos(h) * ds;
        py += sin(h) * ds;
        edge = min(edge, margin(px, py) - f.pad);
        if (j % 3 === 2) {
          near = min(near, hypot(goal.x - px, goal.y - py));
        }
      }
      const h = bearing(q, 1),
        r = room(px, py, h, f.pad + 30) / L;
      const err = abs(wrap(Math.atan2(goal.y - py, goal.x - px) - h));
      let score = bonus + min(4, r) * 0.58 + min(1, edge / 240) + min(0, edge - 63) * 0.16 + min(0, r - 1.08) * 11;
      score -= err * (f.target ? 4 : 1.53) + (near / L) * (f.target ? 4 : 0.32);
      if (score > best && edge >= safe - f.pad && max(short(px, py, h, -1), short(px, py, h, 1)) >= 0) {
        best = score;
        choice = q;
      }
    }
    for (const sign of [-1, 1]) {
      if (!wall) test('S', sign * (0.75 + roll() * 0.32), 1.8);
      test('C', sign * (0.37 + roll() * 0.28), 2);
      test('C', sign * 0.95, 1.3);
      if (f.target && aim * sign > 0) test(abs(aim) < 1.17 ? 'C' : 'U', aim, 2.4);
      for (const b of [1.32, 1.74, 2.11, 2.58, 2.91, pi]) test('U', b * sign, wall ? 0.5 : 0);
    }
    if (choice) turn = choice;
    else {
      f.target = null;
      if (!explore(true)) escape();
    }
  }

  f.advance = () => {
    if (!turn) navigate();
    motor();
    const prev = heading,
      bow = turn || f.target ? 0 : plan.arc + 0.05 * waver();
    // Between turns the coast bends a little; into a turn that bend lets go. Both ease over a distance, not a time, so a fast shark
    // keeps to its course as well as a slow one.
    const go = v * dt;
    arc += (bow - arc) * (1 - Math.exp(-go * (turn ? 6.8 : 1.9)));
    heading += arc * go;
    if (turn) turn.h += arc * go;
    else left -= go;
    f.memory.mark();
    if (turn) {
      const q = turn,
        last = q.u;
      q.u = min(1, q.u + go / q.len);
      heading = bearing(q, q.u);
      // Match the departing lab stroke while the captured turn has full weight.
      if (last < 0.78 && q.u >= 0.78) phase = match(q);
      if (q.u === 1) {
        turn = null;
        left = plan.far;
      }
    }
    x += go * cos((prev + heading) / 2);
    y += go * sin((prev + heading) / 2);
    f.x = x * L;
    f.y = y * L;
    f.h = heading;
    f.speed = v * L;
    f.turn = turn?.k || '';
    f.phase = phase;
    f.acc = acc;
    gather();
  };
  function gather() {
    pose();
    for (let i = 0; i < 33; i++) {
      const p = joints[i];
      ribs[4 * i] = p.x *= L;
      ribs[4 * i + 1] = p.y *= L;
    }
    f.bank = bank;
    f.flare = flare;
    for (let j = 0; j < 9; j++) {
      const p = joints[j * 4];
      const width = j === 2 ? 0.221 : j < 5 ? 0.083 : j === 8 ? 0.067 : 0.072;
      touch(f, j, p.x, p.y, width * L + 4);
    }
  }
  f.points = joints;
  f.ribs = ribs;
  f.hz = beatRate();
  f.pushing = pushing;
  gather();
}
/** Draws the leopard-patterned reef shark: one elastic sheet with banking pectorals. */
export function createLeopardRenderer({ gl, program: makeProg, textures: texMap }) {
  let animal, grid, idx, loc, indexCount;
  function makeAnimal() {
    animal = makeProg(
      `
      attribute vec2 uv;
      uniform vec4 rib[33];
      uniform float elevation;
      varying float height;
      uniform vec2 res;
      uniform float lengthPx,bank,shadow;
      varying vec2 st,world;
      varying float shine;
      void main(){
        st=uv;
        float v=(uv.y*986.-10.)/964.,s=v*32.;
        int j=int(clamp(floor(s),0.,31.));
        vec4 a=rib[j],b=rib[j+1];
        float f=s-float(j),x=(uv.x-.5)*390./964.;
        vec2 t=normalize(mix(a.zw,b.zw,f)),n=vec2(t.y,-t.x);
        vec2 ctr=mix(a.xy,b.xy,f)+(a.zw-b.zw)*(f*(1.-f)*lengthPx/64.);
        float radius=.058*(.65+.35*smoothstep(.0,.10,v))*(1.-.85*smoothstep(.24,.87,v));
        float r=clamp(x/radius,-1.,1.);
        float arch=sqrt(max(0.,1.-r*r));
        float load=clamp(dot(b.zw-a.zw,n)*4.,-.9,.9);
        float roll=bank*.33*(1.-smoothstep(.31,.8,v))-.08*load;
        float crown=radius*(1.-r*r)*.71;
        float lateral=x*cos(roll)-crown*sin(roll);
        vec2 p=ctr+lengthPx*n*lateral;
        // Transfer each blade into the shoulder frame. The root shares the
        // skin's seam, the outer span banks and sweeps as a single surface.
        float fin=smoothstep(.058,.093,abs(x))*smoothstep(.14,.20,v)*(1.-smoothstep(.337,.389,v));
        vec2 stem=rib[8].zw,wing=vec2(stem.y,-stem.x);
        float span=abs(x)-.055,side=sign(x),sweep=.09*abs(bank)+side*bank*.14;
        float chord=v-.25;
        float reach=span*cos(sweep)-chord*sin(sweep);
        float pitch=bank*.43+side*.12;
        vec2 blade=rib[8].xy+lengthPx*(stem*(chord*cos(sweep)+span*sin(sweep))
                  +wing*side*(.055*cos(roll)+reach*cos(pitch)));
        p=mix(p,blade,fin);
        float z=mix(crown*cos(roll)+x*sin(roll),x*sin(pitch),fin);
        float depth=.065+radius*.31+.009*bank+.32*mix(x*sin(roll),x*sin(pitch),fin);
        vec3 normal=normalize(vec3(n*(r*.69+roll),.58+.42*arch));
        float sun=dot(normal,vec3(-.44,-.52,.73));
        shine=mix(.22*(sun-.58)+.035*r*load-.07*r*r,.06-.14*side*bank,fin);
        height=elevation+(depth-.065)*lengthPx;
        vec2 onSand=vec2(.115,.19)*height;
        world=p+onSand+.008*lengthPx*r*n;
        p+=min(shadow,1.)*onSand;
        gl_Position=vec4((p/res*2.-1.)*vec2(1.,-1.),-height/512.,1.);
      }`,
      `precision highp float;
      varying vec2 st,world;
      varying float shine;
      uniform vec2 res;
      uniform sampler2D skin;
      uniform float shadow;
      ` +
        optics +
        `
      void main(){
        if(shadow>1.5){if(texture2D(skin,st,1.2).a<.5)discard;gl_FragColor=vec4(clamp(height/512.,0.,1.));return;}
        if(shadow>.5){
          vec2 d=vec2(.012,.005);
          float m=.32*texture2D(skin,st,2.).a;
          m+=.17*(texture2D(skin,st+d,1.8).a+texture2D(skin,st-d,1.8).a+
                  texture2D(skin,st+vec2(-d.x,d.y),1.8).a+texture2D(skin,st+vec2(d.x,-d.y),1.8).a);
          gl_FragColor=vec4(.008,.20,.205,m*.54*exp(-.00175*height));
          return;
        }
        vec4 col=texture2D(skin,st,-.44);
        vec2 uv=world/res;
        float ca=texture2D(uCaustics,uv,1.14).r;
        col.rgb=mix(col.rgb,vec3(.15,.64,.61),1.-exp(-.00042*max(0.,512.-height)));
        float dim=shaded(uv,height);ca=mix(ca,.14,.85*dim);
        col.rgb*=(1.+shine*(1.-.6*dim)+.34*(ca-.15))*(1.-.36*dim);
        col.rgb+=vec3(.78,.97,1.)*((ca-.128)*.345+max(shine,0.)*.29);
        gl_FragColor=col;
      }`,
    );
    loc = {};
    for (const k of ['elevation', 'res', 'lengthPx', 'bank', 'shadow', 'uCaustics', 'uAbove', 'skin', 'rib[0]'])
      loc[k] = gl.getUniformLocation(animal, k);
    loc.uv = gl.getAttribLocation(animal, 'uv');
    // Keep triangles narrow at the peduncle so transparent UVs cannot fold over the tail.
    const rows = 96,
      cols = 36,
      vert = [],
      ind = [];
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      const half = 0.202 + 0.298 * clamp((0.4 - v) / 0.055, 0, 1);
      for (let i = 0; i <= cols; i++) {
        const x = i - cols / 2;
        const u = Math.min(10, Math.abs(x)) * 0.018 + (Math.max(0, Math.abs(x) - 10) * (half - 0.18)) / 8;
        vert.push(0.5 + Math.sign(x) * u, v);
        const k = j * (cols + 1) + i;
        if (i < cols && j < rows) ind.push(k, k + 1, k + cols + 1, k + 1, k + cols + 2, k + cols + 1);
      }
    }
    grid = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, grid);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vert), gl.STATIC_DRAW);
    idx = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ind), gl.STATIC_DRAW);
    indexCount = ind.length;
  }
  function drawAnimal(sample, shadow) {
    const { ribs } = sample;
    const l = loc;
    gl.useProgram(animal);
    gl.bindBuffer(gl.ARRAY_BUFFER, grid);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx);
    gl.enableVertexAttribArray(l.uv);
    gl.vertexAttribPointer(l.uv, 2, gl.FLOAT, false, 0, 0);
    gl.uniform4fv(l['rib[0]'], ribs);
    gl.uniform2f(l.res, X, Y);
    gl.uniform1f(l.bank, sample.bank);
    gl.uniform1f(l.lengthPx, sample.L);
    gl.uniform1f(l.elevation, sample.z);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texMap.leopard);
    gl.uniform1i(l.skin, 0);
    gl.uniform1i(l.uCaustics, 1);
    gl.uniform1i(l.uAbove, 3);
    gl.uniform1f(l.shadow, shadow);
    gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0);
  }

  makeAnimal();
  return drawAnimal;
}
/** Draws the blacktip: body, two pectorals and the keel blades of the tail come from separate parts of one atlas. */
export function createBlacktipRenderer({ gl, program: makeProg, textures: texMap }) {
  const prog = makeProg(
    `
      attribute vec4 rest;attribute vec2 uv;
      uniform vec4 rib[33];
      uniform vec2 res;
      uniform float lengthPx,bank,flare,shadow,elevation;
      varying vec2 st,world;
      varying float shine,height,cover,hinge;
      void main(){
        // rest = lateral, distance from snout, part (0 body, 1 pectoral, 2 keel blade), half width
        st=uv;
        float fin=step(.5,rest.z)*step(rest.z,1.5),keel=step(1.5,rest.z);
        float x=rest.x,v=mix(rest.y,.273,fin),s=v*32.;
        int j=int(clamp(floor(s),0.,31.));
        vec4 a=rib[j],b=rib[j+1];
        float f=s-float(j);
        vec2 t=normalize(mix(a.zw,b.zw,f)),n=vec2(t.y,-t.x);
        vec2 ctr=mix(a.xy,b.xy,f)+(a.zw-b.zw)*(f*(1.-f)*lengthPx/64.);
        float aft=smoothstep(.79,.87,v),slim=mix(.745,.94,smoothstep(.70,.86,v));
        float radius=max(.006,rest.w*slim),flank=x*slim;
        float r=clamp(flank/radius,-1.,1.),arch=sqrt(max(0.,1.-r*r));
        float load=clamp(dot(b.zw-a.zw,n)*4.,-.9,.9);
        float roll=bank*.42*(1.-smoothstep(.31,.8,v))-.08*load;
        // The dorsal fins stand above the back, so a roll carries them sideways.
        float mast=.052*smoothstep(.30,.36,v)*(1.-smoothstep(.42,.485,v))
                  +.017*smoothstep(.635,.67,v)*(1.-smoothstep(.695,.73,v));
        float crown=radius*(1.-r*r)*.71+mast*(1.-smoothstep(.007,.028,abs(x)))*.85;
        float lateral=flank*cos(roll)-crown*sin(roll);
        // Caudal blade: dark ridge leads, web folds through edge-on with each beat.
        float ridge=.0045*smoothstep(.77,.86,v);
        // The soft shadow below keeps one mean width.
        float set=mix(1.7*flare,1.2,min(shadow,1.));
        lateral+=clamp(x,-.021,0.)*(set-1.)*aft;
        hinge=mix(1.,x<0.?-x*abs(set):x,step(set,0.)*aft*(1.-keel)*(1.-fin));
        float hung=step(.77,rest.y);
        lateral=mix(lateral,ridge+(x-ridge)*clamp(mix(.75*flare+.9*roll,1.05*flare,hung),-1.25,1.25),keel);
        vec2 p=ctr+lengthPx*n*lateral;
        // Pectorals keep their swept-back set in the shoulder frame. Banking only
        // feathers them a few degrees about the root.
        float side=sign(x),span=abs(x)-.078,chord=(rest.y-.273)*.92;
        float sweep=.035*abs(bank)+side*bank*.10,pitch=.12+side*bank*.34;
        float tip=smoothstep(.0,.15,span);
        float reach=(span*cos(sweep)-chord*sin(sweep))*.90*cos(pitch);
        float back=chord*cos(sweep)+span*sin(sweep)+tip*(.010*side*flare+.006);
        vec2 blade=ctr+lengthPx*(t*back+n*(side*(.0581*cos(roll)+reach)-.02*sin(roll)));
        p=mix(p,blade,fin);
        cover=mix(1.,smoothstep(-.010,.004,span),fin);
        vec3 normal=normalize(vec3(n*(r*.69+roll),.58+.42*arch));
        float sun=dot(normal,vec3(-.44,-.52,.73));
        shine=mix(.22*(sun-.58)+.035*r*load-.07*r*r,.035-.17*side*bank-.035*(1.-smoothstep(0.,.03,span)),fin);
        shine=mix(shine,-.06,keel);
        float rise=mix(radius*.3+flank*sin(roll),span*sin(pitch)-.015,fin);
        height=elevation+(rise-.02-.03*keel)*lengthPx;
        vec2 onSand=vec2(.115,.19)*height;
        world=p+onSand+.008*lengthPx*r*n*(1.-fin);
        p+=min(shadow,1.)*onSand;
        gl_Position=vec4((p/res*2.-1.)*vec2(1.,-1.),0.,1.);
      }`,
    `precision highp float;
      varying vec2 st,world;
      varying float shine,height,cover,hinge;
      uniform vec2 res;
      uniform sampler2D skin,uCaustics;
      uniform float shadow;
      ` +
      aboveSampler('texture2D') +
      `
      void main(){
        if(shadow>1.5){if(texture2D(skin,st,1.2).a*cover<.5)discard;gl_FragColor=vec4(clamp(height/512.,0.,1.));return;}
        if(shadow>.5){
          vec2 d=vec2(.0085,.0052);
          float m=.24*texture2D(skin,st,1.9).a;
          m+=.12*(texture2D(skin,st+vec2(d.x,0.),1.8).a+texture2D(skin,st-vec2(d.x,0.),1.8).a+
                  texture2D(skin,st+vec2(0.,d.y),1.8).a+texture2D(skin,st-vec2(0.,d.y),1.8).a);
          m+=.07*(texture2D(skin,st+d,1.8).a+texture2D(skin,st-d,1.8).a+
                  texture2D(skin,st+vec2(-d.x,d.y),1.8).a+texture2D(skin,st+vec2(d.x,-d.y),1.8).a);
          gl_FragColor=vec4(.008,.20,.205,m*cover*.54*exp(-.00175*height));
          return;
        }
        // The atlas is premultiplied on upload, so every filtered edge carries skin colour only.
        vec4 col=texture2D(skin,st,-0.7);
        col.rgb/=max(.004,col.a);
        float ca=texture2D(uCaustics,world/res,1.14).r;
        col.rgb=mix(col.rgb,vec3(.15,.64,.61),1.-exp(-.00042*max(0.,512.-height)));
        float dim=shaded(world/res,height);ca=mix(ca,.14,.85*dim);
        col.rgb*=(1.+shine*(1.-.6*dim)+.34*(ca-.15))*(1.-.36*dim);
        col.rgb+=vec3(.78,.97,1.)*((ca-.128)*.345+max(shine,0.)*.29);
        // A folded blade has no texture edge along its hinge, so feather that line.
        col.a*=smoothstep(-.0008,.0036,hinge);
        gl_FragColor=col;
      }`,
  );
  const at = {};
  for (const k of ['res', 'lengthPx', 'bank', 'flare', 'shadow', 'elevation', 'skin', 'uCaustics', 'uAbove', 'rib[0]'])
    at[k] = gl.getUniformLocation(prog, k);
  const rest = gl.getAttribLocation(prog, 'rest'),
    uv = gl.getAttribLocation(prog, 'uv');
  // Half width without the pelvic fins, sampled at 33 stations.
  const wide = (v) => {
    const t = clamp(v, 0, 1) * 32,
      i = min(31, Math.floor(t));
    return lerp(BLACKTIP_WIDTH[i], BLACKTIP_WIDTH[i + 1], t - i);
  };
  const vert = [],
    ind = [];
  // One buffer, back to front: keel blades, pectorals, body.
  function sheet(rect, part, cols, rows, v0, v1, place) {
    const [l, t, r, b, u0, w0, u1, w1] = rect,
      first = vert.length / 6;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const v = lerp(v0 ?? t, v1 ?? b, j / rows);
        const x = place ? clamp(place(v, i), l, r) : lerp(l, r, i / cols);
        vert.push(x, v, part, wide(v), lerp(u0, u1, (x - l) / (r - l)), lerp(w0, w1, (v - t) / (b - t)));
        const k = first + j * (cols + 1) + i;
        if (i < cols && j < rows) ind.push(k, k + 1, k + cols + 1, k + 1, k + cols + 2, k + cols + 1);
      }
  }
  const R = BLACKTIP_PARTS;
  sheet(R.hang, 2, 4, 3, 0.673, 0.722);
  sheet(R.hang, 2, 6, 6, 0.78, 0.868);
  sheet(R.finL, 1, 7, 6);
  sheet(R.finR, 1, 7, 6);
  // Narrow the sheet behind the pelvic fins so clear texels cannot fold over the
  // tail, and run its columns along the hinge and hem of the caudal blade.
  const hem = [-0.046, -0.034, -0.021, -0.0157, -0.0105, -0.005, 0, 0.0045, 0.009, 0.014, 0.02, 0.031, 0.046];
  sheet(R.body, 0, 12, 96, undefined, undefined, (v, i) =>
    lerp((i / 6 - 1) * 0.105, hem[i] * max(1, (wide(v) + 0.018) / 0.046), smooth((v - 0.605) / 0.06)),
  );
  const grid = gl.createBuffer(),
    idx = gl.createBuffer(),
    count = ind.length;
  gl.bindBuffer(gl.ARRAY_BUFFER, grid);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vert), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ind), gl.STATIC_DRAW);
  return (f, shadow) => {
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, grid);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx);
    gl.enableVertexAttribArray(rest);
    gl.vertexAttribPointer(rest, 4, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(uv);
    gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 24, 16);
    gl.uniform4fv(at['rib[0]'], f.ribs);
    gl.uniform2f(at.res, X, Y);
    gl.uniform1f(at.lengthPx, f.L);
    gl.uniform1f(at.elevation, f.z);
    gl.uniform1f(at.bank, f.bank);
    gl.uniform1f(at.flare, f.flare);
    gl.uniform1f(at.shadow, shadow);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texMap.blacktip);
    gl.uniform1i(at.skin, 0);
    gl.uniform1i(at.uCaustics, 1);
    gl.uniform1i(at.uAbove, 3);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
  };
}
