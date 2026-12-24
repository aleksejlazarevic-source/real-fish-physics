// Ties it together: loads the sprites, runs the 120 Hz simulation against the display clock, and draws.
import { TAU, X, Y, clamp, cos, dt, lerp, max, min, sin } from './math.js';
import { createWorld } from './world.js';
import { createGL } from './gl.js';
import { createWater, makeSand } from './water.js';
import { createBlacktipRenderer, createLeopardRenderer } from './sharks.js';
import { createRayRenderer } from './ray.js';
import { createKoiRenderer } from './koi.js';

const SPRITES = {
  leopard: 'leopard-shark.webp',
  blacktip: 'blacktip-reef-shark.webp',
  ray: 'eagle-ray.webp',
  rayTail: 'eagle-ray-tail.webp',
  sanke: 'koi-sanke.webp',
  sankeFan: 'koi-sanke-fin.webp',
  kohaku: 'koi-kohaku.webp',
  kohakuFan: 'koi-kohaku-fin.webp',
  yamabuki: 'koi-yamabuki.webp',
  yamabukiFan: 'koi-yamabuki-fin.webp',
};

async function load(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

/**
 * Fills an element with a living lagoon.
 *
 * @param {HTMLElement} stage  Positioned element with a size. Two canvases are added to it.
 * @param {object} [options]
 * @param {string|URL} [options.assets]  Folder holding the sprites. Defaults to /assets beside /src.
 * @param {(file:string)=>string} [options.resolve]  Turns a sprite's file name into a URL. Overrides assets.
 * @param {string|number|null} [options.seed]  Replays one run exactly. Leave out for a different run every time.
 * @param {'roam'|'calm'|'lively'} [options.activity]
 * @param {{headFlex?:number, tailWave?:number, speed?:number, curiosity?:number}|null} [options.koi]  How the koi swim.
 * @param {{power?:number, wave?:number, glide?:number}|null} [options.sharkTune]  How the sharks surge and glide.
 * @param {(fps:number)=>void} [options.onRate]  Called about 1.5 times a second.
 */
export async function createLagoon(stage, options = {}) {
  const { seed = null, activity = 'roam', koi = null, sharkTune = null, onRate } = options;
  const resolve =
    options.resolve ??
    ((file) =>
      new URL(file, options.assets ? new URL(options.assets, document.baseURI) : new URL('../assets/', import.meta.url)).href);

  const canvas = document.createElement('canvas'),
    hud = document.createElement('canvas');
  for (const c of [canvas, hud]) c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  hud.style.pointerEvents = 'none';
  hud.hidden = true;
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, premultipliedAlpha: false });
  if (!gl) throw new Error('This lagoon needs WebGL2.');
  const pen = hud.getContext('2d');

  const names = Object.keys(SPRITES);
  const images = await Promise.all(names.map((name) => load(resolve(SPRITES[name]))));
  const world = createWorld({ seed, activity, koi, sharkTune });

  // ---- renderers
  const kit = createGL(gl);
  // The leopard shark's sheet has opaque margins of its own colour, so it alone is filtered without premultiplying.
  kit.textures = Object.fromEntries(names.map((name, i) => [name, kit.texture(images[i], { premultiply: name !== 'leopard' })]));
  kit.sand = kit.texture({ size: 640, pixels: makeSand(640) });
  const [ray, leopard, sanke, kohaku, yamabuki, blacktip] = world.swimmers;
  const water = createWater(kit, world);
  ray.draw = createRayRenderer(kit, ray);
  leopard.draw = createLeopardRenderer(kit);
  blacktip.draw = createBlacktipRenderer(kit);
  sanke.draw = kohaku.draw = yamabuki.draw = createKoiRenderer(kit);

  // ---- state
  let W = 800,
    H = 450,
    pixelBudget = 1166400;
  let playing = true,
    slow = false,
    spines = false,
    dirty = true,
    wasNear = false;
  let interval = 1 / 60,
    frames = 0,
    last = 0,
    start = 0,
    sluggish = 0,
    owed = 0,
    request = 0,
    visible = false;

  // Close-up camera. It advances with the physics, so it is interpolated like everything else.
  const cam = { x: X / 2, y: Y / 2, z: 1, px: X / 2, py: Y / 2, pz: 1 };
  let follow = null;
  function trackCamera() {
    cam.px = cam.x;
    cam.py = cam.y;
    cam.pz = cam.z;
    const z = follow ? (follow === ray ? 2.6 : 3.7) : 1;
    if (z === 1 && cam.z === 1) return;
    cam.z += (z - cam.z) * dt * 2.4;
    if (z === 1 && cam.z < 1.002) cam.z = 1;
    const hx = X / 2 / cam.z,
      hy = Y / 2 / cam.z,
      fishy = follow && follow !== ray;
    const k = dt * (fishy ? 4.6 : 2.6),
      c = follow || { x: X / 2, y: Y / 2, h: 0 },
      back = fishy ? 0.22 * follow.L : 20;
    cam.x = clamp(cam.x + (c.x - back * cos(c.h) - cam.x) * k, hx, X - hx);
    cam.y = clamp(cam.y + (c.y - back * sin(c.h) - cam.y) * k, hy, Y - hy);
  }

  function step() {
    trackCamera();
    world.step();
  }

  // ---- drawing
  function render(t, alpha = 1) {
    world.interpolate(alpha);
    const zoom = lerp(cam.pz, cam.z, alpha),
      cx = lerp(cam.px, cam.x, alpha),
      cy = lerp(cam.py, cam.y, alpha),
      near = zoom > 1;
    if (near || wasNear) kit.look(0, 0, 0);
    water.draw(
      {
        scale: W / X,
        width: W,
        height: H,
        originX: -W * 0.56,
        originY: -H * 0.39,
        near,
        coarse: pixelBudget < 800000,
        view() {
          if (near) kit.look((1 - (2 * cx) / X) * zoom, ((2 * cy) / Y - 1) * zoom, zoom - 1);
        },
      },
      t,
    );
    wasNear = near;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    // All shadows on the sand first, then bodies and translucent fins, deepest first.
    for (const shadow of [1, 0]) for (const f of world.layers) f.draw(f.view, shadow);
    if (world.ripple && t - world.ripple.t > 1.6) world.ripple = null;
    overlay(t, zoom, cx, cy);
  }

  function overlay(t, zoom, cx, cy) {
    const mark = world.ripple;
    if (!mark && !spines) {
      if (!hud.hidden) hud.hidden = true;
      return;
    }
    hud.hidden = false;
    if (hud.width !== W * 2 || hud.height !== H * 2) {
      hud.width = W * 2;
      hud.height = H * 2;
      pen.setTransform(2, 0, 0, 2, 0, 0);
    }
    pen.clearRect(0, 0, W, H);
    const s = W / X;
    pen.save();
    pen.translate(W / 2, H / 2);
    pen.scale(zoom, zoom);
    pen.translate(-cx * s, -cy * s);
    if (mark)
      for (let j = 0; j < 3; j++) {
        const a = t - mark.t - j * 0.21;
        if (a < 0 || a > 1.2) continue;
        pen.beginPath();
        pen.arc(mark.x * s, mark.y * s, (4 + a * 183) * s, 0, TAU);
        pen.strokeStyle = `rgba(240,255,255,${0.86 * (1 - a / 1.2) ** 2})`;
        pen.lineWidth = 1.6;
        pen.stroke();
      }
    if (spines)
      for (const { view: f } of world.layers) {
        pen.beginPath();
        for (const p of f.points) pen.lineTo(p.x * s, p.y * s);
        pen.lineJoin = 'round';
        pen.lineWidth = 4;
        pen.strokeStyle = '#03282eda';
        pen.stroke();
        pen.lineWidth = 1.65;
        pen.strokeStyle = '#acfff3';
        pen.stroke();
        for (let j = 0; j <= 32; j += 4) {
          const p = f.points[j];
          pen.beginPath();
          pen.arc(p.x * s, p.y * s, j === 8 ? 3.5 : 2, 0, TAU);
          pen.fillStyle = j === 8 ? 'white' : '#ffce79';
          pen.fill();
          pen.strokeStyle = '#0a272c';
          pen.lineWidth = 1;
          pen.stroke();
        }
      }
    pen.restore();
  }

  // ---- clock
  function schedule() {
    if (!request && visible && !document.hidden && (playing || dirty)) request = requestAnimationFrame(tick);
  }
  function redraw() {
    dirty = true;
    schedule();
  }
  function restart() {
    cancelAnimationFrame(request);
    request = last = start = frames = sluggish = 0;
    interval = 1 / 60;
    schedule();
  }
  function resize() {
    W = max(1, stage.clientWidth);
    H = max(1, stage.clientHeight);
    const density = min(1.75, devicePixelRatio || 1, Math.sqrt(pixelBudget / (W * H)));
    const width = max(1, Math.round(W * density)),
      height = max(1, Math.round(H * density));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    redraw();
  }
  function tick(now) {
    request = 0;
    if (!visible || document.hidden || (!playing && !dirty)) return;
    if (!start) {
      start = now;
      frames = -1;
    }
    if (playing) {
      // Filter presentation jitter, and never replay a stalled tab's lost time as one large jump.
      if (last) {
        const elapsed = clamp((now - last) * 0.001, interval * 0.68, min(1 / 30, interval * 1.35));
        interval += 0.16 * (elapsed - interval);
        owed += interval * (slow ? 0.35 : 1);
      }
      while (owed >= dt) {
        step();
        owed -= dt;
      }
      last = now;
      frames++;
    } else last = start = frames = 0;
    // Present between two fixed poses at the display's own fractional time. This is what keeps 144 Hz from stuttering.
    render(max(0, world.clock - dt + owed), owed / dt);
    dirty = false;
    // Lower the resolution only under sustained load. Short hiccups leave it alone.
    if (playing && now - start >= 650) {
      const fps = Math.round((frames * 1000) / (now - start));
      onRate?.(fps);
      if (fps < 54 && pixelBudget > 320000) {
        if (++sluggish >= 2) {
          pixelBudget = pixelBudget > 800000 ? 799999 : max(320000, min(pixelBudget, canvas.width * canvas.height) * 0.72);
          resize();
          sluggish = 0;
        }
      } else sluggish = 0;
      start = now;
      frames = 0;
    }
    schedule();
  }

  stage.append(canvas, hud);
  const onScreen = new IntersectionObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.0001;
      restart();
    },
    { threshold: [0, 0.0001] },
  );
  const onSize = new ResizeObserver(resize);
  resize();
  onScreen.observe(stage);
  onSize.observe(stage);
  document.addEventListener('visibilitychange', restart);

  return {
    /** The running simulation. Read swimmers' x, y, h, points and speed from here. */
    world,
    canvas,
    get playing() {
      return playing;
    },
    get visible() {
      return visible;
    },
    get resolution() {
      return [canvas.width, canvas.height];
    },
    play() {
      playing = true;
      redraw();
    },
    pause() {
      playing = false;
      redraw();
    },
    setActivity(name) {
      world.setActivity(name);
    },
    /** Changes any of headFlex, tailWave, speed and curiosity. Returns all four; call it with nothing to read them. */
    tuneKoi(values) {
      return world.tuneKoi(values);
    },
    /** Changes any of power, wave and glide. Returns all three; call it with nothing to read them. */
    tuneSharks(values) {
      return world.tuneSharks(values);
    },
    get sharkTune() {
      return { ...world.sharkTune };
    },
    /** Each swimmer's mood, energy, speed and beat right now. */
    get moods() {
      return world.moods;
    },
    setSlowMotion(on) {
      slow = !!on;
    },
    showSpines(on) {
      spines = !!on;
      redraw();
    },
    /** Follow one species in close-up, or pass null to see the whole lagoon. */
    follow(species) {
      follow = species ? world.swimmers.find((f) => f.species === species) : null;
      if (follow === undefined) {
        follow = null;
        throw new RangeError(`No swimmer called "${species}".`);
      }
      redraw();
    },
    /** Ripple at a point in world units (2400 x 1350). The nearest swimmer turns towards it if it can. */
    beckon(x, y) {
      const f = world.beckon(x, y);
      redraw();
      return f;
    },
    /** World position under a mouse or touch event. */
    locate(event) {
      const r = stage.getBoundingClientRect();
      return [
        cam.x + (((event.clientX - r.left) / r.width - 0.5) * X) / cam.z,
        cam.y + (((event.clientY - r.top) / r.height - 0.5) * Y) / cam.z,
      ];
    },
    /** Pauses, runs the simulation on to time t (seconds) and draws that exact moment. For tests and video capture. */
    frame(t) {
      playing = false;
      while (world.steps < Math.round(t / dt)) step();
      render(world.clock);
      dirty = false;
    },
    destroy() {
      cancelAnimationFrame(request);
      playing = visible = dirty = false;
      onScreen.disconnect();
      onSize.disconnect();
      document.removeEventListener('visibilitychange', restart);
      canvas.remove();
      hud.remove();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
