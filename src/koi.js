// Koi (Cyprinus rubrofuscus): Sanke, Kohaku and Yamabuki.
//
// Kicks come in short bouts with a breath of glide between (burst and coast). The muscle signal is born behind the head and runs
// down the back, turns curl the whole spine, and the tail blade is not driven at all: its two lobes are soft vanes that the
// water pushes round. That is where the ribboning comes from.
//
// Proportions were read from two overhead clips, none of which is included here:
//  K  https://youtu.be/UeZ4vI4nKTI  bursts, wall turns, up to 0.75 body lengths/s, turning 170 degrees/s
//  C  https://youtu.be/rxqZgD1saHQ  slow cruise: 0.83 tail beats/s, tail tip sweeps .24 of a body length, shoulders .006,
//     the tail blade shows between .047 and .142 of a body length to the eye, and rests a third of the time
// "tracked" = measured from those clips. "by eye" = tuned until it moved like them.
// Speed, pace and depth of the turns are deliberately livelier than clip C's sleepy cruise.
import { TAU, X, Y, abs, clamp, cos, dt, hypot, lerp, margin, max, min, pi, sin, smooth, wrap } from './math.js';
import { touch } from './course.js';
import { optics } from './water.js';

// [beats/s, stroke depth, fewest half strokes, extra, shortest glide s, extra glide s, weave rad, weaves/s, chance of doubling back, leg in body lengths, chance of a dash] (by eye)
const TEMPER = {
  sanke: [2.15, 1.04, 5, 3, 0.22, 0.34, 0.3, 0.33, 0.3, 4.2, 0.5], // Sanke, the darter: long quick runs, hard corners
  kohaku: [2.1, 1.05, 5, 3, 0.2, 0.33, 0.22, 0.22, 0.3, 4.0, 0.35], // Kohaku, the cruiser: smooth purposeful runs and round supple turns
  yamabuki: [2.05, 1.08, 4, 2, 0.18, 0.32, 0.34, 0.38, 0.62, 2.2, 0.28],
}; // Yamabuki, the pivoter: short hops, whips round on itself
/**
 * Gives a swimmer the koi's motion. Adds f.advance(), f.points and f.ribs: 33 spine stations, then 7 + 7 for the two tail
 * lobes, 2 for the pectoral fins (sweep, pitch, bend, open) and 1 for the tail (spread, load, phase, depth).
 */
export function createKoiMotion(f, world) {
  const L = f.L,
    [pace, deep, few, extra, rest, more, weave, sway, back_, stretch, dash] = TEMPER[f.species],
    { exp, floor, tanh, sign } = Math,
    S = 1 / 32;
  const roll = f.roll,
    late = 1e3 * roll(),
    whims = { sanke: 12, kohaku: 12, yamabuki: 7 }[f.species]; // whims: seconds between changes of mind
  const ribs = new Float32Array(50 * 4),
    joints = Array.from({ length: 33 }, () => ({ x: 0, y: 0 })),
    angles = new Float64Array(32); // ribs: 33 spine, 7+7 tail lobes, 2 fins, 1 tail
  const ROOT = 26,
    TIGHT = { sanke: 0.235, kohaku: 0.235, yamabuki: 0.215 }[f.species],
    SPIN = 5.9; // tail blade hinges at joint 26; tightest shoulder arc in body lengths; ceiling on spin, rad/s
  const spin = (v) => {
    const q = (v + 0.62 * (1 - smooth(v / 1.25))) / TIGHT;
    return q / (1 + (q / SPIN) ** 4) ** 0.25;
  }; // full lock turns this fast: a slow fish pivots on its spread fin
  let x = f.x / L,
    y = f.y / L,
    h = f.h,
    v = f.speed / L,
    course = f.h,
    want = 0,
    aim = 0,
    look = 0,
    steer = 0,
    bank = 0;
  // ---- muscle: strokes come in quick bouts with a breath of glide between. The signal is born behind the head and runs down the back.
  let phi = TAU * roll(),
    hz = pace,
    amp = 0.8,
    ampV = 0,
    left = 1 + floor(5 * roll()),
    until = 0,
    gliding = false,
    force = 1,
    push1 = 0,
    pulse = 0,
    curl = 0,
    curled = 0,
    drop = 0;
  const wave = new Float64Array(256),
    bends = new Float64Array(256);
  let tick = 0;
  const recall = (b, s) => {
    const p = max(0, tick - min(250, s * 120)),
      i = floor(p);
    return lerp(b[i & 255], b[(i + 1) & 255], p - i);
  };
  // Slope of the back per unit of signal, and how far behind the shoulder each station is, in beats.
  const FLEX = Float64Array.from({ length: 32 }, (_, i) => {
      const s = (i + 0.5) * S;
      return s < 0.25 ? -0.075 * (1 - s / 0.25) ** 0.8 : 0.47 * smooth((s - 0.27) / 0.62) ** 1.2;
    }),
    LAG = Float64Array.from({ length: 32 }, (_, i) => {
      const s = (i + 0.5) * S;
      return s < 0.25 ? 0.02 : 0.66 * (s - 0.25);
    });
  function muscle() {
    const m = [1, 0.82, 1.16][world.mode],
      g = [1, 1.6, 0.6][world.mode],
      hard = abs(aim),
      half = floor(phi / pi);
    // A turn is wound up and let go. Winding up, the tail stops beating and joins the curl; let go, its first stroke drives it straight back out.
    if (hard > 0.6 && !curl) {
      curl = sign(aim);
      curled = world.clock;
      gliding = false;
    }
    if (curl && (hard < 0.45 || aim * curl < 0)) {
      curl = 0;
      if (world.clock - curled > 0.16) {
        gliding = false;
        left = few;
        force = 1.7;
        drop = 1;
      }
    }
    const wound = curl && world.clock - curled < 0.34;
    if (gliding && (world.clock >= until || v < 0.62 * m)) {
      gliding = false;
      left = max(2, Math.round(roll.span(few + extra / 2, 6)));
      force = 0.95 + 0.25 * roll();
      if (roll() < dash) {
        force = 1.45;
        drop = 1;
      }
    }
    const goal = wound ? 0.22 : gliding ? 0.1 : deep * force * [1, 0.84, 1.08][world.mode] * (curl ? 0.72 : 1),
      w = wound ? 9 : gliding ? 6 : 9.5;
    ampV += (w * w * (goal - amp) - 2 * w * ampV) * dt;
    amp += ampV * dt;
    drop *= 1 - dt * 3;
    hz += ((gliding ? 0.7 * pace : pace * (1 + 0.12 * hard + 0.22 * drop)) * m - hz) * dt * (gliding ? 4 : 9);
    let rate = hz;
    if (wound) {
      const gap = ((curl > 0 ? 0 : pi) - phi) % TAU,
        ahead = (gap + TAU) % TAU;
      rate = ahead > TAU - 0.5 ? 0.15 * hz : hz * max(0.15, min(1.25, ahead * 0.9));
    } // wait at the start of the outward stroke
    beatRate += (rate - beatRate) * dt * 22;
    phi += TAU * beatRate * dt;
    if (floor(phi / pi) > half && !gliding && !curl) {
      force += (0.92 + 0.2 * roll() - force) * 0.6;
      if (--left <= 0) {
        gliding = true;
        until = world.clock + clamp(roll.span(rest + more / 2, 3), 0.07, 1.3) * g;
      }
    }
    push1 += (amp * sin(phi) - push1) * (1 - exp(-dt / 0.018));
    pulse += (push1 - pulse) * (1 - exp(-dt / 0.018));
    wave[++tick & 255] = pulse;
    bends[tick & 255] = steer;
  }
  let beatRate = pace;
  // ---- the rear of the body follows the arc the shoulders cut, remembered by distance travelled
  const trail = new Float64Array(256).fill(h);
  let run = 0,
    mark_ = 0;
  const past = (d) => {
    const p = max(0, run - d * 96),
      i = floor(p);
    return lerp(trail[i & 255], trail[(i + 1) & 255], p - i);
  };
  const lobes = [-1, 1].map(() => new Float64Array(6).fill(h)); // absolute angle of each blade segment
  const lead = [0, 0].map(() => ({ x: 0, y: 0, ok: false }));
  let wash = 0,
    spread = 0.86,
    thrust = 0;
  // Turning, the spine curls from right behind the gills to the tail root, all of it, a touch later towards the tail.
  // CURL: curvature at full lock, per body length. The skull (first 13 %) is the only stiff part.
  const CURL = Float64Array.from({ length: 32 }, (_, i) => {
      const s = i * S;
      return 4.7 * smooth((s - 0.1) / 0.13) * (1 - 0.62 * smooth((s - 0.62) / 0.26));
    }),
    LIMIT = 0.155;
  const soft = (k) => k / (1 + (k / LIMIT) ** 4) ** 0.25,
    raw = new Float64Array(32),
    kink = new Float64Array(34); // kink: bend at each joint
  function back() {
    for (let i = 0; i < 32; i++) raw[i] = FLEX[i] * recall(wave, LAG[i] / pace);
    angles[7] = h + raw[7];
    // Towards the snout the head looks into the turn before the shoulders follow.
    for (let i = 1; i < 8; i++) kink[i] = soft(-CURL[i] * S * 1.35 * look + raw[i] - raw[i - 1]);
    for (let i = 8; i < 32; i++) {
      const s = i * S,
        own_ = CURL[i] * S * recall(bends, 0.02 + 0.17 * (s - 0.25)),
        path = past(s - 0.25) - past(s - 0.25 + S); // muscle, and the arc the shoulders cut
      kink[i] = soft(-(0.72 * own_ + 0.34 * path) + raw[i] - raw[i - 1]);
    }
    // Flesh spreads a bend over its neighbours, so the back is always one smooth arc and never an elbow.
    for (let n = 0; n < 3; n++) {
      let was = kink[1];
      for (let i = 2; i < 31; i++) {
        const k = kink[i];
        kink[i] = 0.25 * was + 0.5 * k + 0.25 * kink[i + 1];
        was = k;
      }
    }
    for (let i = 6; i >= 0; i--) angles[i] = angles[i + 1] - kink[i + 1];
    for (let i = 8; i < 32; i++) angles[i] = angles[i - 1] + kink[i];
    let px = x,
      py = y;
    for (let i = 7; i >= 0; i--) {
      px += cos(angles[i]) * S;
      py += sin(angles[i]) * S;
    }
    for (let i = 0; i <= ROOT; i++) {
      joints[i].x = px;
      joints[i].y = py;
      px -= cos(angles[i]) * S;
      py -= sin(angles[i]) * S;
    }
  }
  // ---- the tail blade is not driven at all: each ray is a small vane that swings towards the water passing it, held by the ray before it.
  // One lobe is a little softer than the other, so the two never move as one piece.
  function blade() {
    const base = angles[ROOT - 1] + 0.5 * (angles[ROOT - 1] - angles[ROOT - 2]);
    let fx = 0;
    for (let q = 0; q < 2; q++) {
      const a = lobes[q],
        w = lead[q];
      let px = joints[ROOT].x,
        py = joints[ROOT].y,
        held = base;
      for (let j = 0; j < 6; j++) {
        const id = j === 0 ? joints[ROOT] : null;
        let ux, uy;
        if (j === 0) {
          ux = w.ok ? (px - w.x) / dt : v * cos(h);
          uy = w.ok ? (py - w.y) / dt : v * sin(h);
          w.x = px;
          w.y = py;
          w.ok = true;
          w.ux = ux;
          w.uy = uy;
        } else {
          ux = w.ux;
          uy = w.uy;
        }
        const soft = (q ? 1 : 0.8) * (1 + 0.1 * sin((world.clock + late) * 0.71 + q * 2.6)),
          hold = (38 - 4.4 * j) / soft,
          flow = (1.5 + 1.05 * j) * soft;
        const cross = ux * -sin(a[j]) + uy * cos(a[j]); // water pushing the vane round (its own forward end leads)
        const was = a[j];
        a[j] += (1 - exp(-dt * hold)) * wrap(held - a[j]) + dt * flow * 2.4 * tanh(cross / 2.4);
        const give = 0.115 + 0.03 * j;
        a[j] = held + give * tanh(wrap(a[j] - held) / give); // root rays are stiffest, so the hinge never creases
        const turn = (a[j] - was) / dt;
        w.ux = ux + S * turn * sin(a[j]);
        w.uy = uy - S * turn * cos(a[j]); // velocity of this segment's far end
        const vn = ((ux + w.ux) / 2) * -sin(a[j]) + ((uy + w.uy) / 2) * cos(a[j]);
        fx += -vn * abs(vn) * (-sin(a[j]) * cos(h) + cos(a[j]) * sin(h));
        held = a[j];
      }
    }
    // Tracked C: the blade opens as water loads it and closes edge-on as the stroke reverses.
    const s = lead[1],
      side = s.ux * -sin(h) + s.uy * cos(h);
    wash += (side - wash) * (1 - exp(-dt / 0.05));
    const open = 0.62 + 0.48 * tanh(abs(wash) * 1.25) + 0.07 * sin((world.clock + late) * 0.83);
    spread += (open - spread) * (1 - exp(-dt / 0.1));
    return fx;
  }
  // ---- pectoral fins. Sweep: 0 straight out, 1.2 folded along the flank. Pitch: 0 flat fan, 1.2 edge-on.
  const fins = [-1, 1].map((side) => ({ side, sweep: 0.5, sv: 0, pitch: 0.4, pv: 0, open: 1, p: TAU * roll() }));
  function pectorals() {
    const drive = smooth((amp - 0.18) / 0.62) * smooth(v / 0.3),
      still = 1 - smooth((v - 0.35) / 0.6),
      flare = gliding ? exp(-max(0, world.clock - glideAt) * 1.6) : 0;
    for (const q of fins) {
      const t = q.side * (0.6 * look + 0.4 * steer),
        into = smooth(t * 1.5),
        away = smooth(-t * 1.5);
      q.p += TAU * dt * (0.75 + 0.4 * still + 0.1 * sin((world.clock + late) * 0.37 + q.side) + 0.25 * into);
      const scull = sin(q.p),
        k = (0.1 + 0.17 * still + 0.12 * into) * (1 - 0.75 * drive) * (1 - 0.6 * away);
      let sweep = lerp(0.42 - 0.26 * flare, 1.04, drive) + k * scull,
        pitch = lerp(0.3, 0.62, drive) + (0.12 + 0.4 * still + 0.25 * into) * (1 - 0.7 * drive) * cos(q.p + 0.5),
        open = lerp(1.02 + 0.06 * flare, 0.68, drive);
      sweep = lerp(lerp(sweep, -0.1 + k * scull, into), 1.2, 0.92 * away);
      pitch = lerp(lerp(pitch, 0.16 + 0.3 * cos(q.p + 0.5), into), 0.55, 0.7 * away);
      open = lerp(lerp(open, 1.2, into), 0.68, 0.9 * away);
      q.sv += (190 * (sweep - q.sweep) - 23 * q.sv) * dt;
      q.sweep += q.sv * dt;
      q.pv += (190 * (pitch - q.pitch) - 25 * q.pv) * dt;
      q.pitch += q.pv * dt;
      q.open += (open - q.open) * dt * 12;
    }
  }
  let glideAt = 0,
    was = false;
  // ---- course: curious legs between open spots of the lagoon, drawn by lot. Side is a coin toss, length and patience are chance,
  // and now and then it simply changes its mind in mid-water.
  let goal = null,
    pause = 0.4,
    met = false,
    legEnd = 0,
    think = 0,
    helm = 0,
    whim = world.clock + roll.span(whims, 1);
  function leg(bold) {
    const side = f.memory.side(),
      busy = f.memory.still < pause,
      far = clamp(roll.span(stretch, 3), 1.5, 8);
    bold ||= roll() < back_;
    goal = null;
    met = false;
    pause = roll.between(0.2, 0.7);
    let best = -1e9;
    for (let k = 0; k < 36 && !(k === 20 && goal); k++) {
      const b = (k < 20 ? side : -side) * (busy ? 0.4 * roll() : bold ? roll.between(1.2, 2.9) : 0.15 + 0.85 * abs(roll.bell())),
        d = max(1.5, far * roll.between(0.75, 1.25) * (1 - (k % 20) / 32)) * L;
      const p = { x: f.x + d * cos(h + b), y: f.y + d * sin(h + b) };
      if (margin(p.x, p.y) < 190) continue;
      let near = 9;
      for (const g of world.swimmers) if (g !== f && TEMPER[g.species]) near = min(near, hypot(p.x - g.x, p.y - g.y) / g.L); // koi drift apart rather than stack up
      const score = min(near, 2.5) * 0.6 - 1.1 * f.memory.seen(p.x, p.y, h + b) - Math.log(-Math.log(1 - roll() * 0.999999));
      if (score > best) {
        best = score;
        goal = p;
      }
    }
    if (!goal && busy) {
      const x = clamp(f.x + 2 * L * cos(h), 216, X - 216),
        y = clamp(f.y + 2 * L * sin(h), 190, Y - 190);
      if (hypot(x - f.x, y - f.y) > 1.2 * L) goal = { x, y };
    } // finish one turn before the next
    while (!goal) {
      const x = X * roll.between(0.1, 0.9),
        y = Y * roll.between(0.15, 0.85);
      if (hypot(x - f.x, y - f.y) > 1.3 * L) goal = { x, y };
    }
    legEnd = world.clock + clamp(roll.span(6.5), 1.2, 18);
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
  function clearance(command) {
    let px = f.x,
      py = f.y,
      a = h,
      l = look,
      s = steer,
      edge = 1e9;
    const pace_ = max(0.7, v),
      ds = 0.09 * L,
      bite = (spin(pace_) * 0.09) / pace_,
      k = 1 - exp((-9 * 0.09) / pace_),
      R = TIGHT * 1.25 * L;
    for (let i = 0; i < 18; i++) {
      l += ((i < 2 ? aim : command) - l) * k;
      s += (l - s) * k;
      a += s * bite;
      px += ds * cos(a);
      py += ds * sin(a);
      edge = min(edge, margin(px, py));
    }
    const dx = R * sin(a),
      dy = R * cos(a);
    return min(edge, max(margin(px - dx, py + dy), margin(px + dx, py - dy)) - R);
  }
  function navigate() {
    if (f.target) goal = { x: clamp(f.target.x, 165, X - 165), y: clamp(f.target.y, 165, Y - 165), until: 1 };
    else {
      const off = goal ? abs(wrap(Math.atan2(goal.y - f.y, goal.x - f.x) - h)) : 0;
      met ||= off < 0.5;
      if (world.clock > whim && met && f.memory.still > pause) {
        leg(true);
        whim = world.clock + 1.2 + roll.span(whims, 1);
      } else if (!goal || goal.until || world.clock > legEnd || (met && off > 1.7) || hypot(goal.x - f.x, goal.y - f.y) < 0.8 * L)
        leg(); // passed it by: no circling back
    }
    f.memory.mark();
    const far = smooth(hypot(goal.x - f.x, goal.y - f.y) / L / 1.6),
      swing = f.target ? 0 : weave * far * swinging();
    // Steer by where the head will be pointing once this command arrives, so a quick turn stops where it should.
    const wish = clamp(1.75 * (wrap(Math.atan2(goal.y - f.y, goal.x - f.x) + swing - h) - 0.17 * steer * spin(v)), -1, 1);
    if (world.clock >= think) {
      think = world.clock + 0.05;
      let best = -1e9;
      const room_ = f.pad + 34;
      for (const a of [wish, wish * 0.5, 0, -0.5, 0.5, -1, 1]) {
        const value = 5 * min(0, clearance(a) - room_) - 30 * abs(wish - a) - 12 * abs(helm - a);
        if (value > best) {
          best = value;
          helm = a;
        }
      }
    }
  }
  f.advance = () => {
    navigate();
    want += (helm - want) * dt * 17;
    aim += (want - aim) * dt * 20;
    look += (aim - look) * dt * 16;
    steer += (look - steer) * dt * 12; // the head looks first, the shoulders follow
    muscle();
    if (gliding && !was) glideAt = world.clock;
    was = gliding;
    // Tail thrust against drag. Spread fins and a bent body cost speed.
    const flat = fins.reduce((s, q) => s + max(0, cos(q.sweep)) * cos(q.pitch), 0) / 2,
      drag = v * (0.12 + v * (0.5 + 0.18 * flat + 0.5 * steer * steer));
    v = max(0.05, v + dt * (2.6 * tanh(max(-0.1, thrust * THRUST) / 2.6) - drag));
    const was_ = h,
      arc = v + 0.3 * abs(steer) * (1 - smooth(v / 1.25));
    h += dt * steer * spin(v);
    const d = dt * (arc + 0.02);
    run += d * 96;
    while (mark_ < floor(run)) {
      mark_++;
      trail[mark_ & 255] = h;
    }
    trail[(mark_ + 1) & 255] = h;
    course += wrap((h + was_) / 2 - course) * (1 - exp((-dt * v) / 0.024 - dt * 2)); // a degree or two of slip, then the flank bites
    x += dt * v * cos(course);
    y += dt * v * sin(course);
    bank += (0.46 * steer - bank) * (1 - exp(-dt / 0.09));
    f.acc = thrust;
    back();
    const push = blade();
    thrust += (push - thrust) * (1 - exp(-dt / 0.05));
    pectorals();
    f.x = x * L;
    f.y = y * L;
    f.h = h;
    f.speed = v * L;
    f.phase = phi;
    f.turn = abs(steer) > 0.5 ? 'C' : '';
    f.stage = curl ? 'curl' : gliding ? 'glide' : 'kick';
    f.effort = amp;
    f.steer = steer;
    f.fins = fins;
    gather();
  };
  function gather() {
    for (let i = 0; i <= ROOT; i++) {
      const a = 0.5 * (angles[max(0, i - 1)] + angles[min(i, ROOT - 1)]),
        k = i * 4,
        p = joints[i];
      ribs[k] = p.x *= L;
      ribs[k + 1] = p.y *= L;
      ribs[k + 2] = -cos(a);
      ribs[k + 3] = -sin(a);
    }
    const hinge = ROOT * 4;
    for (let q = 0; q < 2; q++) {
      const a = lobes[q],
        o = (33 + 7 * q) * 4;
      let px = ribs[hinge],
        py = ribs[hinge + 1];
      for (let j = 0; j <= 6; j++) {
        const t = j === 0 ? 0.5 * (angles[ROOT - 1] + a[0]) : j < 6 ? 0.5 * (a[j - 1] + a[j]) : a[5],
          k = o + j * 4;
        ribs[k] = px;
        ribs[k + 1] = py;
        ribs[k + 2] = -cos(t);
        ribs[k + 3] = -sin(t);
        if (j < 6) {
          px -= cos(a[j]) * L * S;
          py -= sin(a[j]) * L * S;
        }
      }
    }
    for (let j = 0; j <= 6; j++) {
      const l = (33 + j) * 4,
        r = (40 + j) * 4,
        k = (ROOT + j) * 4,
        p = joints[ROOT + j],
        n = hypot(ribs[l + 2] + ribs[r + 2], ribs[l + 3] + ribs[r + 3]) || 1;
      p.x = ribs[k] = (ribs[l] + ribs[r]) / 2;
      p.y = ribs[k + 1] = (ribs[l + 1] + ribs[r + 1]) / 2;
      ribs[k + 2] = (ribs[l + 2] + ribs[r + 2]) / n;
      ribs[k + 3] = (ribs[l + 3] + ribs[r + 3]) / n;
    }
    for (let q = 0; q < 2; q++) {
      const s = fins[q],
        k = (47 + q) * 4;
      ribs[k] = s.sweep;
      ribs[k + 1] = s.pitch;
      ribs[k + 2] = 0.5 * Math.tanh(-s.sv * 0.13);
      ribs[k + 3] = s.open;
    }
    ribs[196] = spread;
    ribs[197] = clamp(wash, -1.5, 1.5);
    ribs[198] = phi % (TAU * 1e4);
    ribs[199] = amp;
    f.bank = bank;
    for (let j = 0; j < 9; j++) {
      const p = joints[j * 4],
        w = j === 2 ? 0.24 : j < 5 ? 0.116 : j === 8 ? 0.067 : 0.072;
      touch(f, j, p.x, p.y, w * L + 4);
    }
  }
  const THRUST = 0.8;
  f.points = joints;
  f.ribs = ribs;
  f.speed = v * L;
  for (let i = 0; i < 220; i++) {
    muscle();
  }
  back();
  blade();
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
        shine=mix(.22*(sun-.58)+.035*r*load-.07*r*r,.075-.14*side*bank-.11*pitch,fin)+gleam;
        height=elevation+(depth-.071)*lengthPx;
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
        float ca=texture2D(uCaustics,uv,1.14).r;
        col.rgb=mix(col.rgb,vec3(.15,.64,.61),1.-exp(-.00042*max(0.,512.-height)));
        float dim=shaded(uv,height);ca=mix(ca,.14,.85*dim);
        col.rgb*=(1.+shine*(1.-.6*dim)+.34*(ca-.15))*(1.-.36*dim);
        // Pale skin keeps its scale detail under a bright caustic.
        col.rgb+=vec3(.78,.97,1.)*((ca-.128)*.345+max(shine,0.)*.29)*(1.-.5*dot(col.rgb,vec3(.3,.59,.11)));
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
