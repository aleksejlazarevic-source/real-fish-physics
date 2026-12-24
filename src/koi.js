// Koi (Cyprinus rubrofuscus): Sanke, Kohaku and Yamabuki.
//
// Built like the sharks: a real laboratory stroke runs all the time and sets the speed. There is no glide, no spring and no
// noise anywhere, so the back always moves as one smooth curve.
//
//  stroke  Three treadmill swims of brook trout at 0.81, 1.53 and 1.79 body lengths a second (Di Santo, Goerig et al. 2021, PNAS,
//          CC0; see src/data/trout-midlines.js). There are no koi in that data, so the koi here borrow a trout's stroke.
//  lock    Speed picks the place on that ladder, and the ladder gives beats, wave size and wave speed together. Between the
//          slowest and the fastest swim the fish covers .51 to .61 of a body length a beat, so the tail never slips.
//          Its mood plays the whole stroke faster or slower, beats and speed alike, so that stride holds at every energy.
//  turns   The head steers, the back follows round the same curve to the tail, and the stroke goes on riding on top of it.
//
// "by eye" = tuned until it looked right: turns, fins, temper and course. The stroke itself is measured.
import { TAU, X, Y, abs, clamp, cos, dt, hypot, lerp, margin, max, min, pi, sin, smooth, wrap } from './math.js';
import { touch } from './course.js';
import { TROUT_MIDLINES } from './data/trout-midlines.js';
import { applyTune, tuneFromURL } from './tune.js';
import { optics } from './water.js';

/**
 * What the Koi Tune sliders change, as multiples.
 *  headFlex   bend at the shoulders, times the trout's. Higher looks more like a shark
 *  tailWave   bend at the tail, times the trout's
 *  speed      cruising speed. Beats follow by themselves
 *  curiosity  how short and curved the runs are
 * Bend changes only in size: beats, stride and the speed of the wave stay the lab's.
 */
export const KOI_DEFAULT = Object.freeze({ headFlex: 1.05, tailWave: 1.15, speed: 1.3, curiosity: 2 });
export const KOI_RANGE = Object.freeze({
  headFlex: [0.75, 1.75],
  tailWave: [0.75, 1.45],
  speed: [0.6, 1.4],
  curiosity: [0.5, 2],
});

/** Copies the values it knows from `values` into `tune`, held to KOI_RANGE and rounded to steps of .05. Ignores the rest. */
export const tuneKoi = (tune, values) => applyTune(tune, KOI_RANGE, values);

/** Reads `?koi=1.05,1.15,1.3,2` or `?koi={"headFlex":1.05,...}` from the page address. Returns null when there is none. */
export const koiFromURL = () => tuneFromURL('koi', KOI_RANGE);

// ---- the ladder, made ready once. front and rear split each bend between headFlex and tailWave; they add up to the whole.
const LADDER = TROUT_MIDLINES.map(({ u, hz, com, bend }) => {
  // The second harmonic says how unlike the left and right strokes were. Each trial is one single beat, so most of that is
  // chance, and repeated for ever it would be a limp: it is kept at .55 of its size (by eye).
  const calm = (q) => [q[0], q[1], q[2] * 0.55, q[3] * 0.55];
  const share = (part) => bend.map((q, i) => calm(q).map((v) => v * part(smooth((i + 0.5) / 32 / 0.85))));
  const front = share((w) => 1 - w),
    rear = share((w) => w);
  // One stiff skull.
  for (const a of [front, rear])
    for (let k = 0; k < 4; k++) {
      const m = (a[0][k] + a[1][k] + a[2][k] + a[3][k]) / 4;
      for (let i = 0; i < 4; i++) a[i][k] = m;
      a[4][k] = (a[4][k] + m) / 2;
    }
  return { u, hz, com: calm(com), front, rear };
});

// [slowest, fastest cruise in body lengths/s before the speed slider, dash, chance of a dash, seconds in one mood, weave rad,
//  weaves/s, chance of doubling back, leg in body lengths, tightest curve 1/body lengths, seconds between changes of mind] (by eye)
const TEMPER = {
  sanke: [0.86, 1.36, 1.5, 0.3, 3.0, 0.31, 0.24, 0.26, 5.2, 1.95, 14], // the darter
  kohaku: [0.84, 1.28, 1.44, 0.2, 4.0, 0.28, 0.2, 0.22, 5.4, 1.7, 14], // the cruiser
  yamabuki: [0.84, 1.32, 1.48, 0.25, 3.0, 0.34, 0.25, 0.42, 3.6, 2.05, 9], // the pivoter
};

/**
 * Gives a swimmer the koi's motion. Adds f.advance(), f.points and f.ribs: 33 spine stations, then 7 + 7 for the two tail
 * lobes, 2 for the pectoral fins (sweep, pitch, bend, open) and 1 for the tail (spread, load, phase, depth).
 */
export function createKoiMotion(f, world) {
  const L = f.L,
    tune = world.koi,
    [low, high, quick, dash, mood_, weave, sway, back_, stretch, curl, whims] = TEMPER[f.species],
    { exp, floor, tanh, sign, sqrt } = Math,
    S = 1 / 32,
    ROOT = 26; // the tail blade hinges at joint 26
  const roll = f.roll,
    late = 1e3 * roll();
  const ribs = new Float32Array(50 * 4),
    joints = Array.from({ length: 33 }, () => ({ x: 0, y: 0 })),
    angles = new Float64Array(32);
  const soft = (q) => sqrt(q * q + 0.0225) - 0.15; // |q| without the corner at zero
  /** Three lags in a row: follows a target with no jump in speed or in acceleration. */
  const lag3 = (q, t) => {
    const s = [q, q, q];
    const go = (x, step, t_ = t) => {
      const k = 1 - exp(-step / t_);
      s[0] += (x - s[0]) * k;
      s[1] += (s[0] - s[1]) * k;
      return (s[2] += (s[1] - s[2]) * k);
    };
    go.s = s;
    return go;
  };

  // ---- the stroke. u: speed. Fills A with the back's four stroke curves at that speed and returns beats a second.
  const A = new Float64Array(128),
    Q = new Float64Array(4);
  const flexOf = lag3(tune.headFlex, 0.12),
    waveOf = lag3(tune.tailWave, 0.12); // a moved slider eases in, so the back never jumps
  function lab(u, draw) {
    let i = 1;
    while (i < LADDER.length - 1 && LADDER[i].u < u) i++;
    const a = LADDER[i - 1],
      b = LADDER[i],
      w = clamp((u - a.u) / (b.u - a.u), 0, 1);
    if (draw) {
      const p = flexOf.s[2],
        q = waveOf.s[2];
      for (let j = 0; j < 32; j++)
        for (let k = 0; k < 4; k++)
          A[4 * j + k] = p * lerp(a.front[j][k], b.front[j][k], w) + q * lerp(a.rear[j][k], b.rear[j][k], w);
      for (let k = 0; k < 4; k++) Q[k] = lerp(a.com[k], b.com[k], w);
    }
    // Slower than the slowest trial (by eye): fewer beats and a slightly shorter stride, so the tail never idles.
    return lerp(a.hz, b.hz, w) * min(1, (u / LADDER[0].u) ** 0.7);
  }

  // ---- the track: where the head has been, 120 times a second. The back lies along it.
  const N = 512,
    tx = new Float64Array(N),
    ty = new Float64Array(N),
    th = new Float64Array(N),
    td = new Float64Array(N);
  let tick = N,
    x = f.x / L,
    y = f.y / L,
    h = f.h,
    gone_ = 0; // distance swum
  for (let i = 0; i < N; i++) {
    const b = (N - 1 - i) * 0.008;
    tx[i] = x - b * cos(h);
    ty[i] = y - b * sin(h);
    th[i] = h;
    td[i] = -b;
  }
  // How far behind the nose each piece of back takes its direction: a stiff skull, a supple middle, and a tail stem a little
  // straighter than the curve.
  const lags = Float64Array.from({ length: 32 }, (_, i) => {
    const s = (i + 0.5) * S;
    return s < 0.24 ? 0.105 + 0.135 * (s / 0.24) ** 2 * 0.9 : s < 0.7 ? 0.2265 + (s - 0.24) : 0.6865 + (s - 0.7) * 0.8;
  });
  const mass = Float64Array.from({ length: 32 }, (_, i) => {
    const s = (i + 0.5) * S;
    return sin(pi * min(1, s * 0.92 + 0.09)) ** 2 * (s < 0.72 ? 1 : 0.4);
  });
  let whole = 0;
  for (const m of mass) whole += m;
  for (let i = 0; i < 32; i++) mass[i] /= whole;

  let v = low + 0.12,
    omega = 0,
    bank = 0,
    phase = roll(),
    kappa = 0; // curvature of the head's path, 1/body lengths
  const speedOf = lag3(v, 0.2),
    kappaOf = lag3(0, 0.062),
    aimOf = lag3(0, 0.045);
  let started = false,
    legEnd = 0,
    think = 0,
    aim = h,
    tight = false,
    grip = curl * 0.8,
    whim = world.clock + roll.span(whims, 1);

  // ---- mood: easy, busy, or a dash. Never a rest: the slowest mood is still a real, steady stroke.
  // u: place on the lab ladder. zeal: how much faster or slower than the lab fish the whole stroke is played.
  // Speed is u * zeal, beats are lab(u) * zeal.
  const keen = (k = 1) => lerp(1, f.mood.energy, k);
  let u = v,
    zeal = keen();
  v *= zeal;
  let want = u,
    until = world.clock + roll.span(mood_),
    dashing = false;
  function mood(e) {
    if (world.clock >= until) {
      dashing = !dashing && roll() < dash && abs(e) < 0.7;
      want = dashing ? quick * roll.between(0.95, 1.05) : lerp(low, high, roll());
      until = world.clock + (dashing ? roll.between(0.9, 1.7) : clamp(roll.span(mood_, 3), 1.2, 8));
    }
    const m = [1, 0.93, 1.12][world.mode],
      turning = smooth((abs(kappa) - 0.5) / 1.4);
    const g = max(max(want * (1 - 0.13 * turning), 0.83) * m * tune.speed, 0.58);
    return g < 1.35 ? g : 1.35 + 0.27 * tanh((g - 1.35) / 0.27); // eases off below 1.62, so it stays inside the trials
  }

  // Looks the track up at a distance behind the nose. k stays where the last answer was, so each search is only a few steps.
  const at = { x: 0, y: 0, h: 0 };
  let k = 0;
  function find(behind) {
    k = min(tick - 1, k + 24);
    const d = gone_ - behind;
    while (td[(k - 1) & (N - 1)] > d && k > tick - N + 2) k--;
    const j = k & (N - 1),
      i = (k - 1) & (N - 1),
      w = clamp((d - td[i]) / (td[j] - td[i]), 0, 1);
    at.x = lerp(tx[i], tx[j], w);
    at.y = lerp(ty[i], ty[j], w);
    at.h = lerp(th[i], th[j], w);
  }

  function body(step) {
    if (step) {
      const e = wrap(aim - h),
        top = tight ? curl * 1.18 : grip,
        goal = mood(e);
      flexOf(tune.headFlex, step);
      waveOf(tune.tailWave, step);
      u = speedOf(goal, step, goal > speedOf.s[2] ? 0.17 : 0.26);
      const g = max(u * keen(), 0.58);
      zeal = (g < 1.6 ? g : 1.6 + 0.35 * tanh((g - 1.6) / 0.35)) / u; // eases off below 1.95 body lengths/s, beats and all (by eye)
      v = u * zeal;
      // Curve asked of the head: more the farther off course, never past what a koi can fold.
      kappa = kappaOf(aimOf(top * tanh((1.75 * e) / top), step), step);
      const h0 = h;
      omega = kappa * v;
      h += omega * step;
      const a = (h0 + h) / 2;
      x += v * step * cos(a);
      y += v * step * sin(a);
      gone_ += v * step;
      const i = tick & (N - 1);
      tx[i] = x;
      ty[i] = y;
      th[i] = h;
      td[i] = gone_;
      tick++;
      phase = (phase + lab(u, false) * zeal * step) % 1;
    }
    lab(u, true);
    const c = cos(TAU * phase),
      s = sin(TAU * phase),
      c2 = c * c - s * s,
      s2 = 2 * s * c;
    let cx = 0,
      cy = 0,
      px = 0,
      py = 0,
      ox = 0,
      oy = 0,
      mid = 0;
    k = tick - 1;
    for (let i = 0; i < 32; i++) {
      find((i + 0.5) * S);
      cx += mass[i] * at.x;
      cy += mass[i] * at.y; // where the middle of the body belongs: on the track
      find(lags[i]);
      mid += mass[i] * at.h;
      const t = (angles[i] = at.h - (A[4 * i] * c + A[4 * i + 1] * s + A[4 * i + 2] * c2 + A[4 * i + 3] * s2)),
        ux = cos(t) * S,
        uy = sin(t) * S;
      ox += mass[i] * (px - ux / 2);
      oy += mass[i] * (py - uy / 2);
      px -= ux;
      py -= uy;
    }
    const recoil = Q[0] * c + Q[1] * s + Q[2] * c2 + Q[3] * s2; // the lab fish's own small sideways sway
    px = cx - ox - recoil * sin(mid);
    py = cy - oy + recoil * cos(mid);
    for (let i = 0; i <= 32; i++) {
      joints[i].x = px;
      joints[i].y = py;
      if (i < 32) {
        px -= cos(angles[i]) * S;
        py -= sin(angles[i]) * S;
      }
    }
    f.x = cx * L;
    f.y = cy * L;
    f.h = h;
  }

  // ---- pectoral fins. Sweep: 0 straight out, 1.2 folded along the flank. Pitch: 0 flat fan, 1.2 edge-on. (poses by eye)
  // They keep time with the tail, one side answering the other; the inside one opens to pivot round, the outside one tucks away.
  let wash = 0,
    spread = 0.86,
    lobe = 0,
    tailX = 0,
    tailY = 0,
    tailOn = false;
  const washOf = lag3(0, 0.02),
    lobeOf = lag3(0, 0.03),
    spreadOf = lag3(0.86, 0.05),
    bankOf = lag3(0, 0.05);
  const fins = [-1, 1].map((side) => ({
    side,
    sweep: 0.45,
    sv: 0,
    pitch: 0.4,
    open: 1,
    a: lag3(0.45, 0.04),
    b: lag3(0.4, 0.04),
    c: lag3(1, 0.05),
  }));
  function pectorals() {
    const busy = smooth((v - 1.12) / 0.45),
      turn = tanh(1.15 * kappa),
      ease = 0.5 + 0.5 * sin((world.clock + late) * 0.53);
    for (const q of fins) {
      const t = q.side * turn,
        into = smooth(t * 1.25),
        away = smooth(-t * 1.25);
      const p = TAU * phase + (q.side < 0 ? 0 : pi) + 0.6,
        stroke = (0.25 - 0.08 * busy) * (1 - 0.4 * away);
      let sweep = lerp(0.4 + 0.1 * ease, 0.82, busy),
        pitch = lerp(0.34, 0.52, busy),
        open = lerp(1.03, 0.82, busy);
      sweep = lerp(lerp(sweep, -0.04, into), 1.08, 0.85 * away) + stroke * sin(p);
      pitch = lerp(lerp(pitch, 0.24, into), 0.55, 0.7 * away) + 1.1 * stroke * cos(p);
      open = lerp(lerp(open, 1.16, into), 0.76, 0.85 * away) + 0.18 * stroke * cos(p - 0.4);
      const was = q.sweep;
      q.sweep = q.a(sweep, dt);
      q.sv = (q.sweep - was) / dt;
      q.pitch = q.b(pitch, dt);
      q.open = q.c(open, dt);
    }
  }

  // ---- course, chosen the way the sharks choose theirs: a turn, then a run of chance length. A few dozen are imagined, those
  // that end near the walls are dropped, and one is drawn by lot. Which side is a coin toss, unless it has been going round one
  // way: then the other side is due.
  let run = 0,
    settled = false,
    wheel = 0,
    course = h,
    balk = 0;
  function leg(bold) {
    const side = abs(wheel) > 2.7 ? -sign(wheel) : f.memory.side();
    let best = -1e9,
      pick = null,
      spare = -1e9,
      last = null;
    for (let i = 0; i < 44; i++) {
      const s = i < 28 ? side : -side,
        b = s * (bold || roll() < back_ || i % 14 > 10 ? roll.between(1.2, 2.9) : 0.12 + 0.62 * abs(roll.bell())),
        far = max(1.3, clamp(roll.span(stretch, 3), 1.6, 9) / (tune.curiosity * keen(0.5))),
        g = curl * roll.between(0.5, 0.9);
      let px = x,
        py = y,
        a = h,
        bow = kappa,
        left = b,
        gone = 0,
        least = 1e9,
        seen = 0,
        near = 9,
        n = 0;
      while (gone < far && n < 90) {
        n++;
        bow += (g * tanh((1.75 * left) / g) - bow) * 0.45;
        const da = bow * 0.15;
        px += 0.15 * cos(a + da / 2);
        py += 0.15 * sin(a + da / 2);
        a += da;
        left -= da;
        const m = margin(px * L, py * L);
        if (abs(left) < 0.3) {
          if (m < 150 && gone > 1.4) break;
          gone += 0.15;
        }
        least = min(least, m);
        if (n % 6 === 0) {
          seen += f.memory.seen(px * L, py * L, a);
          // Koi drift apart rather than stack up.
          for (const o of world.swimmers)
            if (o !== f && TEMPER[o.species]) near = min(near, hypot(px * L - o.x, py * L - o.y) / o.L);
        }
      }
      if (least > spare) {
        spare = least;
        last = { b, g, far: 0.8 };
      }
      if (least < 112) continue;
      const score =
        min(near, 2) * 0.45 +
        min(gone, 5) * 0.22 -
        (1.2 * seen) / max(1, floor(n / 6)) -
        Math.log(-Math.log(1 - roll() * 0.999999));
      if (score > best) {
        best = score;
        pick = { b, g, far: gone };
      }
      if (i === 27 && pick) break;
    }
    const q = pick || last;
    course = h + q.b;
    run = q.far * tune.curiosity;
    grip = q.g;
    settled = false;
    balk = world.clock + 0.8;
    legEnd = world.clock + 16;
  }
  // The weave: swings of chance size and chance length, usually but not always to the other side. Never a sine wave.
  let from = 0,
    to = 0,
    began = 0,
    ends = 0;
  function swinging() {
    if (world.clock >= ends) {
      from = to;
      const s = sign(to) || roll.side();
      to = (roll() < 0.58 ? -s : s) * clamp(roll.span(0.58, 3), 0, 1.15);
      began = world.clock;
      ends = world.clock + clamp(roll.span(0.5 / sway, 4), (0.35 / sway) * 0.6, 1.6 / sway);
    }
    return lerp(from, to, smooth((world.clock - began) / (ends - began)));
  }
  // How much water is left around the fish if it swings round by this much. The back follows the head's own track, so only the
  // head has to be looked after.
  function clearance(turn) {
    let px = x,
      py = y,
      a = h,
      bow = kappa,
      q = kappaOf.s[0],
      left = turn,
      edge = 1e9;
    const top = curl * 1.18;
    for (let i = 0; i < 30; i++) {
      const w = 1 - exp(-0.09 / v / 0.125);
      q += (top * tanh((1.75 * left) / top) - q) * w;
      bow += (q - bow) * w;
      const da = bow * 0.09;
      px += 0.09 * cos(a + da / 2);
      py += 0.09 * sin(a + da / 2);
      a += da;
      left -= da;
      edge = min(edge, margin(px * L, py * L) - 76);
    }
    return edge;
  }
  function navigate() {
    let wish;
    wheel += omega * dt - (wheel * dt) / 7;
    f.memory.mark();
    if (f.target) {
      const gx = clamp(f.target.x, 175, X - 175) - x * L,
        gy = clamp(f.target.y, 175, Y - 175) - y * L,
        d = hypot(gx, gy) / L;
      wish = wrap(Math.atan2(gy, gx) - h);
      grip = curl;
      if (d < 1.3 && abs(wish) > 1.1) wish = 0; // too close to turn on: swim past, then come round
      run = 0;
      settled = true;
      course = h;
    } else {
      const off = abs(wrap(course - h));
      if (!settled && off < 0.3) settled = true;
      if (settled) run -= v * dt * tune.curiosity;
      if (!started || (settled && run <= 0) || world.clock > legEnd) {
        started = true;
        leg(false);
      } else if (world.clock > whim && settled) {
        leg(true);
        whim = world.clock + 1.2 + roll.span(whims / (tune.curiosity * keen()), 1);
      }
      wish = wrap(course + (settled ? weave * tune.curiosity * keen(0.5) * swinging() : 0) * smooth(run / 1.2) - h);
    }
    const held = wrap(aim - h);
    if (abs(wish) > 2 && wish * held < 0 && abs(held) > 0.5) wish = 3.1 * sign(held); // whichever way it has begun, it goes on
    if (world.clock >= think) {
      think = world.clock + 0.05;
      let best = -1e9,
        free = 0;
      for (const a of [wish, wish * 0.5, 0, -0.4, 0.4, -0.9, 0.9, -1.5, 1.5, -2.2, 2.2, -2.9, 2.9]) {
        const c = clearance(a),
          value = 5 * min(0, c) - 26 * abs(wrap(wish - a)) - 9 * abs(held - a);
        if (value > best) {
          best = value;
          aim = h + a;
          free = c;
        }
      }
      tight = free < 18;
      // The wall is in the way of this run: choose another.
      if (!f.target && abs(wrap(aim - h - wish)) > 0.35 && world.clock > balk && settled) leg(false);
    }
  }

  f.advance = () => {
    navigate();
    body(dt);
    pectorals();
    // Water load on the tail blade, from how fast it is really swept sideways.
    const p = joints[31],
      w = tailOn ? (-(p.x - tailX) * sin(angles[29]) + (p.y - tailY) * cos(angles[29])) / dt : 0;
    tailX = p.x;
    tailY = p.y;
    tailOn = true;
    wash = washOf(w, dt);
    lobe = lobeOf(1.4 * tanh(-wash / 1.4), dt);
    spread = spreadOf(0.66 + 0.42 * tanh(soft(wash) * 1.25) + 0.06 * sin((world.clock + late) * 0.83), dt);
    bank = bankOf(0.4 * tanh(omega / 2) + 0.07 * tanh(wash), dt);
    f.speed = v * L;
    f.hz = lab(u, false) * zeal; // tail beats a second
    f.phase = phase * TAU;
    f.turn = abs(omega) > 1.2 ? 'C' : '';
    f.effort = 1.4 * tanh(soft(wash) / 1.2);
    f.steer = tanh(omega / 2);
    f.fins = fins;
    gather();
  };

  function gather() {
    for (let i = 0; i <= 32; i++) {
      const a = 0.5 * (angles[max(0, i - 1)] + angles[min(i, 31)]),
        o = i * 4,
        p = joints[i];
      ribs[o] = p.x *= L;
      ribs[o + 1] = p.y *= L;
      ribs[o + 2] = -cos(a);
      ribs[o + 3] = -sin(a);
    }
    // The blade's two lobes ride the lab stroke; the water pushes the softer one a little farther than the other.
    const hinge = ROOT * 4;
    for (let q = 0; q < 2; q++) {
      const first = (33 + 7 * q) * 4;
      let px = ribs[hinge],
        py = ribs[hinge + 1],
        last = angles[ROOT - 1];
      for (let j = 0; j <= 6; j++) {
        const a = j < 6 ? angles[ROOT + j] + (q ? 1 : -0.8) * lobe * (0.012 + 0.022 * j) : last,
          t = j < 6 ? 0.5 * (last + a) : a,
          o = first + j * 4;
        ribs[o] = px;
        ribs[o + 1] = py;
        ribs[o + 2] = -cos(t);
        ribs[o + 3] = -sin(t);
        px -= cos(a) * L * S;
        py -= sin(a) * L * S;
        last = a;
      }
    }
    for (let q = 0; q < 2; q++) {
      const s = fins[q],
        o = (47 + q) * 4;
      ribs[o] = s.sweep;
      ribs[o + 1] = s.pitch;
      ribs[o + 2] = 0.5 * tanh(-s.sv * 0.13);
      ribs[o + 3] = s.open;
    }
    ribs[196] = spread;
    ribs[197] = 1.5 * tanh(wash / 1.5);
    ribs[198] = (ribs[198] + TAU * dt * (1.2 + 1.1 * soft(wash))) % (TAU * 1e3);
    ribs[199] = 0.2 + 0.9 * tanh(soft(wash) * 0.8);
    f.bank = bank;
    for (let j = 0; j < 9; j++) {
      const p = joints[j * 4],
        w = j === 2 ? 0.24 : j < 5 ? 0.116 : j === 8 ? 0.067 : 0.072;
      touch(f, j, p.x, p.y, w * L + 4);
    }
  }
  f.points = joints;
  f.ribs = ribs;
  f.speed = v * L;
  f.hz = lab(u, false) * zeal;
  body(0);
  gather();
}
/** Draws any of the three koi: body with a two-lobe tail, and a separate flexible fan for each pectoral fin. */
export function createKoiRenderer({ gl, program: makeProg, textures: texMap }) {
  let animal, grid, idx, loc, indexCount, finCount;
  function makeAnimal() {
    animal = makeProg(
      `
      attribute vec2 uv;
      uniform vec4 rib[50];   // 33 spine, 7 + 7 tail lobes, 2 pectorals (sweep, pitch, bend, open), tail (spread, load, phase, depth)
      uniform float elevation;
      varying float height;
      uniform vec2 res;
      uniform float lengthPx,bank,shadow,side;
      varying vec2 st,world;
      varying float shine;
      varying vec4 hull;varying vec2 flesh;       // across the back -1..1, roll, sideways direction; bend here, how much this is body
      void main(){
        st=uv;
        float v=(uv.y*1800.-62.)/1716.,s=v*32.;
        int j=int(clamp(floor(s),0.,31.));
        vec4 a=rib[j],b=rib[j+1];
        float f=s-float(j),x=(uv.x-.5)*400./1716.;
        vec2 t=normalize(mix(a.zw,b.zw,f)),n=vec2(t.y,-t.x);
        vec2 ctr=mix(a.xy,b.xy,f)+(a.zw-b.zw)*(f*(1.-f)*lengthPx/64.);
        float radius=.09*(.65+.35*smoothstep(.0,.10,v))*(1.-.85*smoothstep(.32,.88,v));
        float r=clamp(x/radius,-1.,1.);
        float arch=sqrt(max(0.,1.-r*r));
        float load=clamp(dot(b.zw-a.zw,n)*4.,-.9,.9);
        float roll=bank*.33*(1.-smoothstep(.31,.8,v))-.08*load;
        float crown=radius*(1.-r*r)*.71;
        float lateral=x*cos(roll)-crown*sin(roll);
        vec2 p=ctr+lengthPx*n*lateral;
        // The tail blade: each lobe rides its own soft ray, the web between them stretches, and it opens and closes with the water's load.
        float blade_=smoothstep(.8125,.83,v)*(1.-abs(side)),gleam=0.;
        if(blade_>0.){
          int k=int(clamp(floor(s)-26.,0.,5.));
          vec4 la=rib[33+k],lb=rib[34+k],ra=rib[40+k],rb=rib[41+k],m=rib[49];
          float g=clamp(s-26.-float(k),0.,1.),aft=smoothstep(.83,.97,v);
          vec2 lt=normalize(mix(la.zw,lb.zw,g)),rt=normalize(mix(ra.zw,rb.zw,g)),ln=vec2(lt.y,-lt.x),rn=vec2(rt.y,-rt.x);
          vec2 lc=mix(la.xy,lb.xy,g)+(la.zw-lb.zw)*(g*(1.-g)*lengthPx/64.),rc=mix(ra.xy,rb.xy,g)+(ra.zw-rb.zw)*(g*(1.-g)*lengthPx/64.);
          float w=lateral*mix(1.,m.x,aft)+.0045*aft*(.35+m.w)*sin(m.z-19.*v+34.*x),pick=smoothstep(-.03,.03,x);
          p=mix(p,mix(lc+lengthPx*ln*w,rc+lengthPx*rn*w,pick),blade_);
          gleam=aft*clamp(dot(mix(lb.zw-la.zw,rb.zw-ra.zw,pick),n)*1.1*sign(x+.0001)+.05*sin(m.z-19.*v+34.*x),-.13,.13);
        }
        // A separate, flexible fan pivots under each operculum.
        float fin=abs(side);
        vec2 stem=rib[8].zw,wing=vec2(stem.y,-stem.x);
        float span=(.833-uv.x)*.191,chord=(uv.y-.30)*.179;
        vec4 q=side<0.?rib[47]:rib[48];
        // The rays bend: the tip answers later than the root, and the fan closes as it folds against the flank.
        float along=clamp(span/.14,0.,1.2),sweep=q.x+q.z*along*along,pitch=q.y;
        chord*=q.w*cos(pitch*.9)*mix(1.,1.10,along);
        float reach=span*cos(sweep)-chord*sin(sweep);
        vec2 blade=rib[8].xy+lengthPx*(stem*(chord*cos(sweep)+span*sin(sweep)-.002)
                  +wing*side*(.071+reach*cos(pitch*.45)));
        p=mix(p,blade,fin);
        float depth=.071+radius*.29+.006*bank+.25*mix(x*sin(roll),x*sin(pitch),fin);
        vec3 normal=normalize(vec3(n*(r*.69+roll),.58+.42*arch));
        float sun=dot(normal,vec3(-.44,-.52,.73));
        hull=vec4(x/radius,roll,n);flesh=vec2(load,(1.-fin)*(1.-smoothstep(.80,.87,v)));
        shine=mix(mix(.22*(sun-.58)-.07*r*r,0.,flesh.y),.075-.14*side*bank-.11*pitch,fin)+gleam;
        height=elevation+(depth-.071)*lengthPx;
        vec2 onSand=vec2(.115,.19)*height;
        world=p+onSand+.008*lengthPx*r*n;
        p+=min(shadow,1.)*onSand;
        gl_Position=vec4((p/res*2.-1.)*vec2(1.,-1.),-height/512.,1.);
      }`,
      `precision highp float;
      varying vec2 st,world;
      varying float shine;
      varying vec4 hull;varying vec2 flesh;
      uniform vec2 res;
      uniform sampler2D skin;
      uniform float shadow,side;
      ` +
        optics +
        `
      void main(){
        if(shadow>1.5){if(texture2D(skin,st,1.2).a<.5)discard;gl_FragColor=vec4(clamp(height/512.,0.,1.));return;}
        if(shadow>.5){
          vec2 d=vec2(.036,.008);
          float m=.32*texture2D(skin,st,2.62).a;
          m+=.17*(texture2D(skin,st+d,2.43).a+texture2D(skin,st-d,2.43).a+
                  texture2D(skin,st+vec2(-d.x,d.y),2.43).a+texture2D(skin,st+vec2(d.x,-d.y),2.43).a);
          m*=1.+.45*abs(side);          // the thin fans still print on the sand
          gl_FragColor=vec4(.008,.20,.205,m*.54*exp(-.00175*height));
          return;
        }
        vec4 col=texture2D(skin,st,-.44);
        
        col.rgb/=max(.004,col.a);
        vec2 uv=world/res;
        vec2 cs=vec2(800.,450.),cp=uv*cs-.5,cf=fract(cp);cp-=cf;
        vec2 w0=(1.-cf)*(1.-cf)*(1.-cf)/6.,w1=(4.-6.*cf*cf+3.*cf*cf*cf)/6.,w3=cf*cf*cf/6.,w2=1.-w0-w1-w3,g0=w0+w1,g1=w2+w3,h0=(cp-.5+w1/g0)/cs,h1=(cp+1.5+w3/g1)/cs;
        float fine=g0.y*(g0.x*texture2D(uCaustics,h0,-9.).r+g1.x*texture2D(uCaustics,vec2(h1.x,h0.y),-9.).r)+g1.y*(g0.x*texture2D(uCaustics,vec2(h0.x,h1.y),-9.).r+g1.x*texture2D(uCaustics,h1,-9.).r);
        float ca=mix(texture2D(uCaustics,uv,1.14).r,fine,.85*flesh.y);
        col.rgb=mix(col.rgb,vec3(.15,.64,.61),1.-exp(-.00042*max(0.,512.-height)));
        float dim=shaded(uv,height);ca=mix(ca,.14,.85*dim);
        // The back is a barrel, not a card: the flank towards the sun is lit, the far one falls away, and both change as the fish rolls and curls.
        float across=clamp(hull.x,-.97,.97),dome=sqrt(1.-across*across);
        vec3 nrm=normalize(vec3(hull.zw*(across*.86+hull.y*1.25),dome*.92+.16));
        float lit=dot(nrm,vec3(-.441,-.521,.731)),wet=pow(max(0.,dot(nrm,vec3(-.237,-.280,.930))),30.);
        float form=flesh.y*(.46*(lit-.70)-.15*across*across*across*across+.10*across*flesh.x);
        float net=flesh.y*clamp(.45+.8*lit,0.,1.2)*(1.-.8*dim);          // sun lines slide over the back, strongest where it faces the sun
        col.rgb*=(1.+shine*(1.-.6*dim)+form*(1.-.45*dim)+(.34+.78*net)*(ca-.15))*(1.-.36*dim);
        // Pale skin keeps its scale detail under a bright caustic.
        col.rgb+=vec3(.78,.97,1.)*((ca-.128)*(.345+.22*net)+max(shine,0.)*.29+flesh.y*wet*(1.-.8*dim)*(.035+.30*max(0.,ca-.08)))*(1.-.5*dot(col.rgb,vec3(.3,.59,.11)));
        col.a=min(1.,col.a*(1.+.24*abs(side)+.21*smoothstep(.82,.99,st.y)));
        gl_FragColor=col;
      }`,
    );
    loc = {};
    for (const k of ['elevation', 'res', 'uAbove', 'side', 'lengthPx', 'bank', 'shadow', 'uCaustics', 'skin', 'rib[0]'])
      loc[k] = gl.getUniformLocation(animal, k);
    loc.uv = gl.getAttribLocation(animal, 'uv');
    // Keep triangles narrow at the peduncle so transparent UVs cannot fold over the tail.
    const rows = 64,
      cols = 12,
      vert = [],
      ind = [];
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      for (let i = 0; i <= cols; i++) {
        const x = i - cols / 2;
        const u = Math.abs(x) / cols;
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
    indexCount = ind.length;
    for (let y = 0; y < rows; y += 4)
      for (let x = 0; x < cols; x++) {
        const i = y * (cols + 1) + x,
          j = i + 4 * (cols + 1);
        ind.push(i, i + 1, j, j, i + 1, j + 1);
      }
    finCount = ind.length - indexCount;
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ind), gl.STATIC_DRAW);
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
    gl.uniform1i(l.skin, 0);
    gl.uniform1i(l.uCaustics, 1);
    gl.uniform1i(l.uAbove, 3);
    const kind = sample.species;
    {
      gl.uniform1f(l.shadow, shadow);
      for (const side of [-1, 1, 0]) {
        gl.bindTexture(gl.TEXTURE_2D, texMap[side ? kind + 'Fan' : kind]);
        gl.uniform1f(l.side, side);
        gl.drawElements(gl.TRIANGLES, side ? finCount : indexCount, gl.UNSIGNED_SHORT, side ? indexCount * 2 : 0);
      }
    }
  }

  makeAnimal();
  return drawAnimal;
}
