// Spotted eagle ray (Aetobatus narinari).
//
// The wings are a flexible sheet, not a flat card. A wave of slope starts at the leading edge, travels to the rear margin and
// grows towards the tips; each strip of wing is then laid down at its own angle, so a raised wing really gets narrower.
//
// Timing was read from overhead drone footage, none of which is included here:
//  A  https://youtu.be/aRoKEXrp0JY  banked turn: snout leads, outer wing rides high, inner wing stays long
//  B  https://youtu.be/pXiBpRoE1W4  steady flight over sand: half span closes to about .6 on each upstroke, tips drawn back
//  C  https://youtu.be/32GMl38rzf8  60 fps, low sun: phase of the wing slope along the chord
// "tracked" = measured from those clips. "by eye" = tuned until it moved like them.
import { TAU, abs, clamp, cos, dt, hypot, lerp, margin, max, min, pi, sin, smooth, wrap } from './math.js';
import { touch } from './course.js';
import { RAY } from './data/atlas.js';
import { aboveSampler } from './water.js';

/**
 * Gives a swimmer the eagle ray's motion. Adds f.advance(), f.points and f.mesh, a flexible sheet of skin
 * whose vertices are [x, y, height, flex, u, v, normal x, normal y].
 */
export function createRayMotion(f, world) {
  const B = 535 * 0.47,
    ease = smooth,
    { exp, sqrt, floor, tanh } = Math; // B: snout to pelvic fins, in lagoon units
  const roll = f.roll,
    surge = roll.drift(5),
    weave_ = roll.drift(1.6);
  const table = (v, T) => {
      let i = 1;
      while (i < T.length - 1 && T[i][0] < v) i++;
      const a = T[i - 1],
        b = T[i];
      return lerp(a[1], b[1], clamp((v - a[0]) / (b[0] - a[0]), 0, 1));
    },
    sq = (x) => x * x;
  // Tracked (C): phase of the wing slope against distance from the snout, degrees. The leading edge starts, the rear margin trails.
  const LAG = [
    [0.2, -99],
    [0.3, -95],
    [0.38, -87],
    [0.46, -72],
    [0.54, -38],
    [0.62, -10],
    [0.7, 5],
    [0.78, 30],
    [0.95, 62],
  ];
  // Tracked (C): slope amplitude against distance from the keel, body lengths.
  const FLEX = [
    [0, 0],
    [0.08, 0.1],
    [0.16, 0.34],
    [0.24, 0.6],
    [0.32, 0.86],
    [0.4, 1],
    [0.48, 1.04],
    [0.6, 1.06],
    [0.75, 1.06],
  ];
  const TIGHT = 1.15 * B,
    CG = 0.45,
    ROOT = 0.963;
  // [beats/s, fewest beats, extra beats, shortest glide s, extra glide s, stroke depth] for free, calm, lively (by eye)
  const PACE = [
    [0.62, 2, 3, 1.4, 1.3, 1],
    [0.48, 2, 2, 2.0, 1.6, 0.9],
    [0.86, 4, 4, 0.6, 0.7, 1.1],
  ];
  // ---- wing beat: one continuous phase; only its depth and pace ease up and down, so a glide is a quiet beat, never a freeze
  let phi = TAU * roll(),
    hz = 0.6,
    amp = 0.9,
    ampV = 0,
    left = 1 + floor(4 * roll()),
    until = 0,
    gliding = false,
    depthOf = 1,
    vb = f.speed / B;
  const lift = (p) => Math.sin(p) + 0.13 * Math.sin(2 * p - 0.6);
  function stroke() {
    // Energy sets the pace of the beat, and the beat makes the speed.
    const e = f.mood.energy,
      [pace_, few, extra, rest_, more_, deep] = PACE[world.mode],
      pace = pace_ * e,
      rest = rest_ / e,
      more = more_ / e,
      turnIn = abs(f.steer),
      was = floor((phi + pi / 2) / TAU);
    if (gliding && (world.clock >= until || vb < [0.32, 0.23, 0.45][world.mode] * e || turnIn > 0.75)) {
      gliding = false;
      left = max(1, Math.round(roll.span(few + (extra - 1) / 2, 5)));
      depthOf = 0.92 + 0.16 * roll();
    }
    const goal = (gliding ? 0.4 : depthOf) * deep * (1 + 0.1 * turnIn),
      w = gliding ? 2.6 : 3.6;
    ampV += (w * w * (goal - amp) - 2 * w * ampV) * dt;
    amp += ampV * dt;
    hz += ((gliding ? 0.7 : 1) * pace * (1 + 0.036 * surge()) - hz) * dt * 2.2;
    phi += TAU * hz * dt * (1 - 0.14 * sin(phi + 0.4)); // the wings hang a moment at the top, then press down
    if (floor((phi + pi / 2) / TAU) > was && !gliding) {
      // counted at the bottom of a stroke
      depthOf = 0.92 + 0.16 * roll();
      if (--left <= 0 && turnIn < 0.6) {
        gliding = true;
        until = world.clock + clamp(roll.span(rest + more / 2, 5), 0.5 * rest, 2.2 * (rest + more));
      }
    }
  }
  // ---- spine: the rear retraces the path the shoulders took, the snout looks into the turn
  const past = new Float64Array(512).fill(f.h);
  let tick = 0;
  const hWas = (s) => {
    const p = max(0, tick - min(500, s * 120)),
      i = floor(p);
    return lerp(past[i & 511], past[(i + 1) & 511], p - i);
  };
  const N = 40,
    SP = Array.from({ length: N + 1 }, () => ({ x: 0, y: 0, a: 0, z: 0 }));
  let gaze = 0,
    peer = 0; // the snout follows her look, a tenth of a second soft
  function axis(s) {
    if (s < CG) {
      const u = (CG - s) / CG;
      return f.h + 0.34 * gaze * u * (0.35 + 0.65 * u);
    }
    return f.h + 0.8 * (hWas(((s - CG) * B) / max(62, f.speed)) - f.h);
  }
  function spine() {
    const mid = CG * N;
    for (let k = 0; k <= N; k++) {
      const s = k / N,
        p = SP[k];
      p.a = axis(s);
      p.z = f.depth + 0.016 * B * amp * sin(phi + 1.1 - 3.4 * s) * (0.4 + 1.6 * abs(s - CG));
    }
    const c0 = floor(mid);
    let q = SP[c0];
    q.x = f.x + (cos(q.a) * (mid - c0) * B) / N;
    q.y = f.y + (sin(q.a) * (mid - c0) * B) / N;
    for (let k = c0 - 1; k >= 0; k--) {
      const a = (SP[k].a + SP[k + 1].a) / 2;
      SP[k].x = SP[k + 1].x + (cos(a) * B) / N;
      SP[k].y = SP[k + 1].y + (sin(a) * B) / N;
    }
    for (let k = c0 + 1; k <= N; k++) {
      const a = (SP[k].a + SP[k - 1].a) / 2;
      SP[k].x = SP[k - 1].x - (cos(a) * B) / N;
      SP[k].y = SP[k - 1].y - (sin(a) * B) / N;
    }
  }
  const at = (s) => {
    const u = clamp(s, 0, 1) * N,
      i = min(N - 1, floor(u)),
      t = u - i,
      a = SP[i],
      b = SP[i + 1];
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), a: lerp(a.a, b.a, t), z: lerp(a.z, b.z, t) };
  };
  // ---- whip tail: exact-length links with entrained-water damping
  const link = (503 * 0.47) / 20,
    tail = new Float64Array(21 * 4),
    tailZ = new Float64Array(21);
  function whip() {
    const o = at(ROOT),
      a = o.a + 0.035 * amp * sin(phi - 2.4);
    let ux = -cos(a),
      uy = -sin(a);
    tail[0] = o.x;
    tail[1] = o.y;
    tailZ[0] = o.z;
    const damping = 0.24 * exp(-dt * 16);
    for (let j = 1; j <= 20; j++) {
      const i = j * 4,
        x = tail[i],
        y = tail[i + 1],
        px = tail[i - 4],
        py = tail[i - 3];
      const vx = (x - tail[i + 2]) * damping,
        vy = (y - tail[i + 3]) * damping;
      tail[i + 2] = x;
      tail[i + 3] = y;
      const dx = x + vx - px,
        dy = y + vy - py,
        stiff = (0.075 + 0.7 * sq(clamp(1 - j / 13, 0, 1))) * min(1, dt * 60),
        l = max(0.001, hypot(dx, dy));
      let cross = clamp((ux * dy - uy * dx) / l, -1, 1) * (1 - stiff);
      const bend = 0.05 + 0.095 * ease((j - 2) / 12);
      cross = clamp(cross, -bend, bend);
      const along = sqrt(1 - cross * cross),
        tx = ux * along - uy * cross;
      uy = uy * along + ux * cross;
      ux = tx;
      const z = tailZ[j] + (tailZ[j - 1] - 0.71 - tailZ[j]) * (1 - exp(-dt * (27 - 0.62 * j))),
        dz = clamp(z - tailZ[j - 1], -2, 2);
      tailZ[j] = tailZ[j - 1] + dz;
      const flat = sqrt(link * link - dz * dz);
      tail[i] = px + ux * flat;
      tail[i + 1] = py + uy * flat;
    }
  }
  // ---- one sheet of skin. Vertex: world xy, height, flex | uv, normal xy
  const chord = (s) => (s * 535 - 12) / 470,
    spanwise = (d) => (d * 535) / 470;
  const half = 20,
    rows = 28,
    cols = 2 * half + 1,
    span = RAY.W / 2 / RAY.K,
    yh = RAY.H / RAY.K,
    cell = span / half;
  const verts = new Float32Array((cols * (rows + 1) + 42) * 8),
    index = [];
  const reach = Array.from({ length: rows }, (_, j) => {
    let m = 0;
    for (let y = floor((j / rows) * RAY.H); y <= min(RAY.H - 1, ((j + 1) / rows) * RAY.H); y++) m = max(m, RAY.cover[y]);
    return m ? min(half, Math.ceil((m + 0.006) / cell)) : 0;
  });
  const need = Array.from({ length: rows + 1 }, (_, j) => min(half, max(reach[j - 1] || 0, reach[j] || 0) + 1));
  for (let j = 0; j <= rows; j++)
    for (let i = -half; i <= half; i++) {
      const k = j * cols + i + half;
      verts[k * 8 + 4] = 0.5 + i / half / 2;
      verts[k * 8 + 5] = j / rows;
      if (j < rows && i < half && (i >= 0 ? i + 1 : -i) <= reach[j])
        index.push(k, k + 1, k + cols, k + cols, k + 1, k + cols + 1);
    }
  const disc = index.length,
    T0 = cols * (rows + 1);
  for (let j = 0; j < 20; j++) {
    const k = T0 + 2 * j;
    index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
  }
  for (let j = 0; j <= 20; j++)
    for (const s of [0, 1]) {
      verts[(T0 + 2 * j + s) * 8 + 4] = s;
      verts[(T0 + 2 * j + s) * 8 + 5] = ((j / 20) * 505) / 544;
    }
  const flex = Float32Array.from({ length: half + 1 }, (_, i) => table(spanwise((i - 0.5) * cell), FLEX));
  const late = Float32Array.from({ length: half + 1 }, (_, i) => 0.95 * ease((spanwise(i * cell) - 0.14) / 0.62)); // the outer wing answers later than the root
  const tipward = Float32Array.from({ length: half + 1 }, (_, i) => sq(spanwise(i * cell) / 0.75));
  const station = Array.from({ length: rows + 1 }, (_, j) => {
    const s = (yh * j) / rows,
      edge = max(0.05, RAY.cover[min(RAY.H - 1, floor((j / rows) * RAY.H))]);
    return {
      s,
      lag: ((table(chord(s), LAG) + 99) / 360) * TAU,
      back: 0.052 * ease((s - 0.06) / 0.25) * ease((1.02 - s) / 0.42),
      head: 0.03 * exp(-sq((s - 0.1) / 0.085)),
      // soft rear margin: the outer part of every row behind the wingtips, but not the pelvic fins
      hem: Float32Array.from(
        { length: half + 1 },
        (_, i) => ease(((i * cell) / edge - 0.45) / 0.55) * ease((s - 0.44) / 0.16) * ease((0.93 - s) / 0.08),
      ),
    };
  });
  const put = (k, x, y, z, w, nx, ny) => {
    verts[k] = x;
    verts[k + 1] = y;
    verts[k + 2] = z;
    verts[k + 3] = w;
    verts[k + 6] = nx;
    verts[k + 7] = ny;
  };
  const LIMIT = 0.98; // steepest lean of any part of a wing, radians, so foreshortening never folds one away
  function wings() {
    const r = 0.24 * f.bank,
      cr = cos(r),
      sr = sin(r); // positive bank = right turn: rolls onto the right wing
    for (let j = 0; j <= rows; j++) {
      const { s, lag, back, head, hem } = station[j],
        o = at(s),
        top = (back + head) * B;
      const q = f.h + 0.6 * (o.a - f.h),
        fx = cos(q),
        fy = sin(q),
        rx = -fy,
        ry = fx; // rows splay with the spine: outer wing opens, inner gathers
      for (let side = -1; side <= 1; side += 2) {
        // The wings answer the steering before the body has rolled, so a turn starts at the wingtips.
        const lean = 0.5 * (f.look + f.steer),
          outer = max(0, -side * lean),
          inner = max(0, side * lean);
        const depth = amp * (1 + 0.2 * outer - 0.3 * inner),
          hold = 0.17 + 0.23 * outer - 0.15 * inner,
          phase = phi - lag + 0.22 * side * lean;
        let w = 0,
          z = top,
          drive = lift(phase);
        for (let i = 0; i <= need[j]; i++) {
          if (i) {
            drive = lift(phase - late[i]);
            const lean = flex[i] * (0.86 * depth * drive + hold) - side * r,
              slope = LIMIT * tanh(lean / LIMIT) + side * r;
            w += cos(slope) * cell * B;
            z += sin(slope) * cell * B;
          }
          const x = i * cell,
            relief = top * (exp(-sq(x / 0.088)) - 1);
          // Tips trace an ellipse: drawn back while they rise, reaching forward as they press down.
          const sweep = -tipward[i] * (0.03 + 0.1 * depth * sin(phi - 0.15 - late[i]) + 0.055 * inner - 0.05 * outer);
          // Two short ripples run down the soft rear margin per beat.
          const run = 2 * phi - 8.5 * s - 0.8 * side,
            flutter = hem[i] * (0.45 + 0.55 * amp);
          const aft = B * (sweep + 0.017 * flutter * sin(run)),
            zz = z + relief + B * 0.03 * flutter * sin(run + 1.2);
          const lat = side * (w * cr) + zz * sr,
            h = o.z + zz * cr - side * w * sr;
          put(
            (j * cols + half + side * i) * 8,
            o.x + rx * lat + fx * aft,
            o.y + ry * lat + fy * aft,
            max(5, h),
            drive * flex[i],
            0,
            0,
          );
        }
      }
    }
    for (let j = 0; j <= rows; j++)
      for (let i = -need[j]; i <= need[j]; i++) {
        const k = (j * cols + half + i) * 8,
          L = i > -need[j] ? k - 8 : k,
          R = i < need[j] ? k + 8 : k;
        const n = abs(i),
          U = j && need[j - 1] >= n ? k - cols * 8 : k,
          D = j < rows && need[j + 1] >= n ? k + cols * 8 : k;
        const ax = verts[R] - verts[L],
          ay = verts[R + 1] - verts[L + 1],
          az = verts[R + 2] - verts[L + 2];
        const bx = verts[D] - verts[U],
          by = verts[D + 1] - verts[U + 1],
          bz = verts[D + 2] - verts[U + 2];
        let nx = ay * bz - az * by,
          ny = az * bx - ax * bz,
          nz = ax * by - ay * bx;
        const m = (nz < 0 ? -1 : 1) / (hypot(nx, ny, nz) || 1);
        verts[k + 6] = nx * m;
        verts[k + 7] = ny * m;
      }
    for (let j = 0; j <= 20; j++) {
      const i = j * 4,
        l = max(0, i - 4),
        n = min(80, i + 4),
        dx = tail[n] - tail[l],
        dy = tail[n + 1] - tail[l + 1],
        g = (18 * 0.47) / max(0.01, hypot(dx, dy));
      for (const s of [0, 1])
        put((T0 + 2 * j + s) * 8, tail[i] + (s ? 1 : -1) * -dy * g, tail[i + 1] + (s ? 1 : -1) * dx * g, tailZ[j], 0, 0, 0);
    }
  }
  // ---- course. No route: one flight leg after another, each drawn by lot. A long straight glide, a broad sweeping arc or a firm
  // turn, of chance length and tightness, and a coin toss for left or right. She imagines a few dozen and keeps only those that
  // stay off the walls and still leave her a way round at the end.
  let course = f.h,
    courseTime = 0,
    helm = 0,
    leg = null,
    sway_ = 0,
    pace = 130;
  const waver = roll.drift(2.1),
    brisk = () => (world.mode === 2 ? 1 : smooth((f.mood.energy - 1.05) / 0.25)), // a faster ray keeps farther off the glass
    lane = () => 275 + 30 * brisk(),
    berth = () => 264 + 44 * brisk();
  const sim = { x: 0, y: 0, h: 0, l: 0, s: 0 },
    here = () => {
      sim.x = f.x;
      sim.y = f.y;
      sim.h = f.h;
      sim.l = f.look;
      sim.s = f.steer;
    };
  // Fly on in the mind for a distance at one helm. Returns how much water was left beyond the wall margin at the closest.
  function fly(o, k, d, wall, each) {
    // The same two soft stages (helm -> look -> steer) she really steers through, solved exactly for each stretch of water.
    let least = 1e9,
      ds = 0,
      mid = 0,
      end = 0;
    const a = EASE / pace;
    for (let left = d; left > 0.5; left -= ds) {
      if (ds !== min(30, left)) {
        ds = min(30, left);
        mid = exp((-a * ds) / 2);
        end = mid * mid;
      }
      const L = o.l - k,
        S = o.s - k,
        s = k + (S + (L * a * ds) / 2) * mid,
        h = o.h + ((o.s + 3 * s) * ds) / (8 * TIGHT);
      o.l = k + L * end;
      o.s = k + (S + L * a * ds) * end;
      o.h += (s * ds) / TIGHT;
      o.x += ds * cos(h - 0.1 * s);
      o.y += ds * sin(h - 0.1 * s);
      least = min(least, margin(o.x, o.y) - wall);
      if (least < 0) break;
      each?.();
    }
    return least;
  }
  // Ways out: come round in a whole circle on one side, at once or after veering a little to the other side first to make room.
  // While at least one fits she can never be trapped, wherever she is and whichever way she faces.
  const OUT = [0, 0.45, 0.85].flatMap((veer) => [
    [1, veer],
    [-1, veer],
  ]);
  const way = (o, [k, veer], wall) => {
    const p = { ...o },
      a = veer ? fly(p, -k, (veer + 0.25) * TIGHT, wall) : 1e9;
    return min(a, fly(p, k, 6.2 * TIGHT, wall));
  };
  const ways = (o, wall) => OUT.reduce((n, w) => n + (way(o, w, wall) >= 0), 0);
  // A plan is [helm, distance] pieces, the last one a circle held for as long as it takes. The room it leaves beyond the glass margin:
  const WIDE = [0, 0.2, 0.45, 0.65, 0.85, 1.1].flatMap((veer) =>
    [1, -1].map((k) =>
      veer
        ? [
            [-k, (veer + 0.25) * TIGHT],
            [k, 6.2 * TIGHT],
          ]
        : [[k, 6.2 * TIGHT]],
    ),
  );
  const room = (plan) => {
    here();
    let m = 1e9;
    for (const [k, d] of plan) m = min(m, fly(sim, k, d, 0));
    return m;
  };
  function choose() {
    const p = roll(),
      side = f.memory.side(),
      kind = p < 0.36 ? 0 : p < 0.7 ? 1 : 2,
      most = roll.between(2.3, 4.7);
    const was = leg;
    leg = null;
    for (const wall of [berth(), berth() - 12])
      for (const [t, s] of kind
        ? [
            [kind, side],
            [3 - kind, side],
            [0, 1],
            [2, -side],
            [1, -side],
          ]
        : [
            [0, 1],
            [1, side],
            [2, side],
            [2, -side],
            [1, -side],
          ]) {
        let best = -Infinity;
        for (let i = 0; i < 24; i++) {
          const k = t === 0 ? 0.05 * roll.bell() : s * (t === 1 ? roll.between(0.2, 0.52) : roll.between(0.6, 1)),
            wound = f.memory.wound * k > 0 ? abs(f.memory.wound) : 0;
          const d =
            t === 0
              ? B * clamp(roll.span(2.6, 3) * (1 - i / 40), 0.8, 6)
              : (TIGHT / abs(k)) * (t === 1 ? roll.between(0.45, 2.5) : roll.between(0.5, 2.9)) + 0.2 * TIGHT;
          if (t && (abs(k) * d) / TIGHT + wound > most) continue; // never round and round
          let been = 0,
            clear = 0,
            n = 0;
          here();
          if (
            !fly(sim, k, d, wall, () => {
              if (n++ % 5 === 0) {
                been += f.memory.seen(sim.x, sim.y, sim.h);
                clear += min(1, (margin(sim.x, sim.y) - wall) / 330);
              }
            }) < 0
          )
            continue;
          const open = ways(sim, wall);
          if (!open) continue;
          const score =
            0.2 * open +
            (2.6 * clear) / Math.ceil(n / 5) -
            (1.1 * been) / Math.ceil(n / 5) -
            Math.log(-Math.log(1 - roll() * 0.999999));
          if (score > best) {
            best = score;
            leg = { k, left: d };
          }
        }
        if (leg) return;
      }
    // Boxed in: stay with the way out already under way, or finish the leg she was on and then come round, or come round now,
    // whichever leaves the most room. She only changes her mind for a clearly better one, and looks for a new leg as she goes.
    let plan = was?.out,
      most_ = plan ? room(plan) + 25 : -1e9;
    for (const w of WIDE)
      for (const p of was && !was.out && was.left > 0 ? [w, [[was.k, was.left], ...w]] : [w]) {
        const m = room(p);
        if (m > most_) {
          most_ = m;
          plan = p;
        }
      }
    const [[k, d], ...rest] = plan,
      left = rest.length ? min(d, 0.12 * TIGHT) : 0.12 * TIGHT;
    leg = { k, left, out: rest.length ? (d - left > 1 ? [[k, d - left], ...rest] : rest) : plan };
  }
  const EASE = 4.4; // helm -> look -> steer, two soft stages, so a turn swells in and out
  function clearance(command) {
    let x = f.x,
      y = f.y,
      h = f.h,
      l = f.look,
      s = f.steer,
      edge = Infinity;
    const ds = 18,
      sp = max(105, f.speed),
      k = 1 - exp((-EASE * ds) / sp);
    for (let i = 0; i < 15; i++) {
      l += (command - l) * k;
      s += (l - s) * k;
      h += (s * ds) / TIGHT;
      x += ds * cos(h);
      y += ds * sin(h);
      edge = min(edge, margin(x, y));
    }
    const dx = TIGHT * sin(h),
      dy = TIGHT * cos(h);
    return min(edge, max(margin(x - dx, y + dy), margin(x + dx, y - dy)) - TIGHT);
  }
  Object.assign(f, { look: 0, steer: 0, bank: 0, depth: f.z, speed: vb * B, hz });
  f.advance = () => {
    if (f.target && world.clock >= courseTime) {
      here();
      if (!OUT.some((w) => way(sim, w, berth() - 14) >= 0)) f.target = null;
    } // a tap never leads her into the glass
    if (f.target) {
      leg = null;
      course = Math.atan2(f.target.y - f.y, f.target.x - f.x);
    }
    pace += ((max(80, f.speed) - pace) * dt) / 1.5;
    if (!f.target && (!leg || leg.left <= 0)) {
      choose();
      courseTime = 0;
    }
    if (leg) leg.left -= f.speed * dt;
    f.memory.mark();
    stroke();
    const wish = clamp(leg ? leg.k + 0.07 * (sway_ = waver()) : wrap(course - f.h) * 1.3, -1, 1);
    if (world.clock >= courseTime) {
      courseTime = world.clock + 0.1;
      let best = -Infinity;
      if (leg) {
        // on a leg of her own: keep to it while there is still a way round
        here();
        const wall = berth() - 22;
        if (!leg.out && (fly(sim, leg.k, leg.left, wall) < 0 || !OUT.some((w) => way(sim, w, wall) >= 0))) choose(); // drifted: does the rest of this leg still end well?
        helm = leg.out ? leg.k : clamp(leg.k + 0.07 * sway_, -1, 1);
      } else
        for (const a of [wish, 0, -0.5, 0.5, -1, 1]) {
          const value = min(0, clearance(a) - lane()) - 34 * abs(wish - a) - 20 * abs(helm - a);
          if (value > best) {
            best = value;
            helm = a;
          }
        }
    }
    f.look += (helm - f.look) * dt * EASE;
    peer += (f.look - peer) * dt * 20;
    gaze += (peer - gaze) * dt * 20;
    f.steer += (f.look - f.steer) * dt * EASE;
    f.bank += (f.steer - f.bank) * dt * 4;
    // The deep downstroke pushes hardest, the recovery a little; water drag does the rest.
    const c = cos(phi - 1.1),
      push = (c < 0 ? (-c) ** 1.5 : 0.28 * c ** 1.5) * amp * amp * (hz / 0.6) ** 2;
    vb += dt * (0.43 * push - 0.55 * vb * vb - 0.03 * abs(f.bank) * vb);
    f.speed = vb * B;
    const h = f.h;
    f.h += (dt * f.steer * f.speed) / TIGHT;
    past[++tick & 511] = f.h;
    const go = (h + f.h) / 2 - 0.1 * f.steer; // a few degrees of slip: it carves, it isn't on rails
    f.x += cos(go) * f.speed * dt;
    f.y += sin(go) * f.speed * dt;
    // The body rises as the wings press down.
    f.depth += (f.z + 3.5 * weave_() - 8 * amp * sin(phi - 1.1) - f.depth) * dt * 5;
    f.hz = hz;
    f.wing = amp * lift(phi - 1.1);
    f.stage = gliding ? 'glide' : c > 0 ? 'up' : 'down';
    spine();
    whip();
    gather();
  };
  function gather() {
    const c = cos(f.h),
      s = sin(f.h);
    touch(f, 0, f.x, f.y, 111);
    touch(f, 1, f.x - s * 91 - c * 23, f.y + c * 91 - s * 23, 101);
    touch(f, 2, f.x + s * 91 - c * 23, f.y - c * 91 - s * 23, 101);
    touch(f, 3, f.x - c * 82, f.y - s * 82, 74);
    for (let j = 0; j <= 20; j += 2) touch(f, 4 + (j >> 1), tail[j * 4], tail[j * 4 + 1], 28);
    for (let j = 0; j <= 12; j++) {
      const o = at((j / 12) * 0.95),
        p = f.points[j] ?? (f.points[j] = {});
      p.x = o.x;
      p.y = o.y;
    }
    for (let j = 1; j <= 20; j++) {
      const p = f.points[j + 12] ?? (f.points[j + 12] = {});
      p.x = tail[j * 4];
      p.y = tail[j * 4 + 1];
    }
  }
  spine();
  {
    const { x, y, a } = at(ROOT);
    for (let j = 0; j <= 20; j++) {
      const i = j * 4;
      tail[i] = x - cos(a) * link * j;
      tail[i + 1] = y - sin(a) * link * j;
      tailZ[j] = f.depth - 0.71 * j;
      tail[i + 2] = tail[i] - cos(a) * f.speed * dt;
      tail[i + 3] = tail[i + 1] - sin(a) * f.speed * dt;
    }
  }
  f.mesh = { wings, verts, index: new Uint16Array(index), disc, B, at };
  gather();
}
/** Draws the eagle ray and its shadow from the mesh that createRayMotion() flexes. */
export function createRayRenderer({ gl, program: makeProg, textures: texMap }, ray) {
  const { verts, index, disc } = ray.mesh;
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, verts.byteLength, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  for (let i = 0; i < 2; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16);
  }
  gl.bindVertexArray(null);
  const prog = makeProg(
    `#version 300 es
 layout(location=0) in vec4 pos;   // world xy, height, flex
 layout(location=1) in vec4 tex;   // uv, surface normal xy
 uniform float shadow;
 uniform vec2 center;
 out vec2 st,world,tilt;
 out float height;
 void main(){
   float z=pos.z;
   // A raised wingtip sits nearer the eye, so it grows; a lowered one shrinks.
   vec2 p=center+(pos.xy-center)*(780./(780.+112.-z));
   world=p+vec2(.115,.19)*z;st=tex.xy;tilt=tex.zw;height=z;
   if(shadow>.5){
     // The sun does not see the eye's perspective. Height above the body counts 2.2 times here and height below it 1.2 (by eye),
     // so each wing's shadow clearly slides out from under it as it lifts and tucks back in as it presses down.
     float lift=z-112.;p=pos.xy+vec2(.115,.19)*max(10.,150.+1.7*lift+.5*abs(lift));
   }
   gl_Position=vec4((p/vec2(1200.,675.)-1.)*vec2(1.,-1.),0.,1.);
 }`,
    `#version 300 es
 precision highp float;
 uniform sampler2D skin,uCaustics;
 uniform float shadow,faint;
 uniform vec2 texel;
 in vec2 st,world,tilt;
 in float height;
 out vec4 color;
 ABOVE
 void main(){
   if(shadow>.5){
     // Penumbra widens with height above the sand, so raised wings throw a softer, farther shadow.
     float r=2.+height*.034,lod=1.2+height*.005;vec2 a=texel*r,b=a*.7;
     float m=.24*textureLod(skin,st,lod).a;
     m+=.12*(textureLod(skin,st+vec2(a.x,0.),lod).a+textureLod(skin,st-vec2(a.x,0.),lod).a+textureLod(skin,st+vec2(0.,a.y),lod).a+textureLod(skin,st-vec2(0.,a.y),lod).a);
     m+=.07*(textureLod(skin,st+b,lod).a+textureLod(skin,st-b,lod).a+textureLod(skin,st+vec2(-b.x,b.y),lod).a+textureLod(skin,st+vec2(b.x,-b.y),lod).a);
     m*=smoothstep(.468,.405,abs(st.x-.5)*step(.4,faint));          // a wingtip is too thin to cast a hard point
     color=vec4(.008,.165,.174,m*faint*exp(-.00175*height));return;
   }
   vec4 c=texture(skin,st,-.43);
   vec3 col=c.rgb/max(.004,c.a);
   // Deep water tints her towards blue-green.
   col=mix(col,vec3(.039,.56,.58),1.-exp(-.00042*max(0.,512.-height)));
   vec3 n=vec3(tilt,sqrt(max(.02,1.-dot(tilt,tilt))));
   // Sunlight on the flexed skin, relative to a level back.
   float sun=dot(n,vec3(-.44,-.52,.73))/.73;
   vec2 at=world/vec2(2400.,1350.),e=vec2(.0010,0.);
   float dim=shaded(at,height);
   float ca=.25*(textureLod(uCaustics,at+e.xy,1.).r+textureLod(uCaustics,at-e.xy,1.).r+textureLod(uCaustics,at+e.yx*1.78,1.).r+textureLod(uCaustics,at-e.yx*1.78,1.).r);
   float lit=clamp(.40+.60*sun,.50,1.48);
   // The thin turquoise margins let light through from both sides, so they glow on while the dark skin shades.
   float glow=smoothstep(.16,.42,min(col.g,col.b)-col.r);
   lit=mix(lit,max(lit,.94+.10*lit),.75*glow);
   ca=.14+(ca-.14)*(.55+.45*lit)*(1.-.8*dim);
   col*=lit*(1.+.46*(ca-.15))*(1.-.30*dim);
   // Wet sheen on the crest of the wave, sliding aft with it, and moving bands of sun.
   float crest=smoothstep(1.04,1.46,sun);
   col+=vec3(.050,.115,.135)*crest*(1.-.6*dim)*(1.-.5*col.g);
   col+=vec3(.69,.94,1.)*(ca-.130)*.28*smoothstep(.35,.95,c.a);
   // Half-transparent rim pixels never outshine the skin, so no pale line forms around her.
   col=min(col,vec3(mix(.72,1.6,smoothstep(.55,.95,c.a))));
   color=vec4(col,c.a);
 }`.replace('ABOVE', aboveSampler('texture')),
  );
  const slot = (k) => gl.getUniformLocation(prog, k),
    sh = slot('shadow'),
    center = slot('center'),
    texel = slot('texel'),
    faint = slot('faint');
  gl.useProgram(prog);
  gl.uniform1i(slot('skin'), 0);
  gl.uniform1i(slot('uCaustics'), 1);
  gl.uniform1i(slot('uAbove'), 3);
  return (f, shadow) => {
    gl.useProgram(prog);
    gl.bindVertexArray(vao);
    if (shadow) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, f.ribs);
    }
    gl.uniform1f(sh, shadow);
    gl.uniform2f(center, f.x, f.y);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(faint, 0.24);
    gl.uniform2f(texel, 1 / 36, 1 / 544);
    gl.bindTexture(gl.TEXTURE_2D, texMap.rayTail);
    gl.drawElements(gl.TRIANGLES, index.length - disc, gl.UNSIGNED_SHORT, disc * 2);
    gl.uniform1f(faint, 0.56);
    gl.uniform2f(texel, 1 / RAY.W, 1 / RAY.H);
    gl.bindTexture(gl.TEXTURE_2D, texMap.ray);
    gl.drawElements(gl.TRIANGLES, disc, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
  };
}
